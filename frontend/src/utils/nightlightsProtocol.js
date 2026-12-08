import { addProtocol } from 'maplibre-gl';
import { getSubsolarPoint } from './solarTerminator';
import { apiUrl } from './api';

const TILE_SIZE = 256;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_RAW_TILES = 384;
const MAX_PROCESSED_TILES = 512;

let isNightlightsProtocolRegistered = false;
let cachedMinuteBucket = -1;
const rawPixelsCache = new Map();
const inFlightRawFetches = new Map();
const processedPngCache = new Map();
let transparentPngCache = null;

function smoothstep(edge0, edge1, x) {
  const denom = edge0 - edge1;
  if (Math.abs(denom) < 1e-9) return 0;
  const u = Math.max(0, Math.min(1, (edge0 - x) / denom));
  return u * u * (3 - 2 * u);
}

async function getTransparentTileBuffer() {
  if (transparentPngCache) return transparentPngCache.slice(0);
  if (typeof document === 'undefined') return new ArrayBuffer(0);
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  const buf = blob ? await blob.arrayBuffer() : new ArrayBuffer(0);
  if (buf.byteLength > 0) transparentPngCache = buf;
  return buf.slice(0);
}

async function decodeBlobToPixels(blob) {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    try {
      ctx.drawImage(bmp, 0, 0, TILE_SIZE, TILE_SIZE);
    } finally {
      bmp.close?.();
    }
  } else {
    const objUrl = URL.createObjectURL(blob);
    try {
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
          resolve();
        };
        img.onerror = reject;
        img.src = objUrl;
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
}

async function fetchRawGibsPixels(z, x, y) {
  const rawKey = `${z}/${x}/${y}`;
  const cached = rawPixelsCache.get(rawKey);
  if (cached) return cached;

  if (inFlightRawFetches.has(rawKey)) {
    return inFlightRawFetches.get(rawKey);
  }

  const promise = (async () => {
    try {
      const res = await fetch(apiUrl(`/api/nightlights/${z}/${x}/${y}`));
      if (!res.ok) return null;
      const blob = await res.blob();
      const pixels = await decodeBlobToPixels(blob);
      if (!pixels) return null;

      if (rawPixelsCache.size >= MAX_RAW_TILES) {
        const oldestKey = rawPixelsCache.keys().next().value;
        if (oldestKey !== undefined) rawPixelsCache.delete(oldestKey);
      }
      rawPixelsCache.set(rawKey, pixels);
      return pixels;
    } catch {
      return null;
    } finally {
      inFlightRawFetches.delete(rawKey);
    }
  })();

  inFlightRawFetches.set(rawKey, promise);
  return promise;
}

/**
 * Registers MapLibre custom raster protocol `nightlights://{z}/{x}/{y}` once.
 * Masks NASA GIBS Black Marble strictly to Earth's live night hemisphere (`altDeg < -0.2°`),
 * removes ocean/dark-ground noise (`lum < 16`), and enhances urban corridors in luminous gold.
 */
export function registerNightlightsProtocol() {
  if (isNightlightsProtocolRegistered) return;
  isNightlightsProtocolRegistered = true;

  try {
    addProtocol('nightlights', async (params) => {
      try {
        const match = String(params?.url || '').match(/nightlights:\/\/(\d+)\/(\d+)\/(\d+)/);
        const z = match ? parseInt(match[1], 10) : 0;
        const x = match ? parseInt(match[2], 10) : 0;
        const y = match ? parseInt(match[3], 10) : 0;

        const nowMs = Date.now();
        const minuteBucket = Math.floor(nowMs / 60000);
        if (minuteBucket !== cachedMinuteBucket) {
          processedPngCache.clear();
          cachedMinuteBucket = minuteBucket;
        }

        const cacheKey = `${minuteBucket}-${z}-${x}-${y}`;
        const cachedBuf = processedPngCache.get(cacheKey);
        if (cachedBuf) {
          return { data: cachedBuf.slice(0) };
        }

        const srcPixels = await fetchRawGibsPixels(z, x, y);
        if (!srcPixels) {
          return { data: await getTransparentTileBuffer() };
        }

        const { sunLat, sunLon } = getSubsolarPoint(new Date(nowMs));
        const decRad = sunLat * DEG2RAD;
        const sinDec = Math.sin(decRad);
        const cosDec = Math.cos(decRad);

        const canvas = document.createElement('canvas');
        canvas.width = TILE_SIZE;
        canvas.height = TILE_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return { data: await getTransparentTileBuffer() };

        const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
        const out = img.data;

        const worldSize = TILE_SIZE * Math.pow(2, z);
        const cosHByCol = new Float64Array(TILE_SIZE);

        for (let px = 0; px < TILE_SIZE; px++) {
          const lonDeg = ((x * TILE_SIZE + px + 0.5) / worldSize) * 360 - 180;
          cosHByCol[px] = Math.cos((lonDeg - sunLon) * DEG2RAD);
        }

        for (let py = 0; py < TILE_SIZE; py++) {
          const mercY = Math.PI - (2 * Math.PI * (y * TILE_SIZE + py + 0.5)) / worldSize;
          const latRad = Math.atan(Math.sinh(mercY));
          const sinLat = Math.sin(latRad);
          const cosLat = Math.cos(latRad);
          const rowOffset = py * TILE_SIZE * 4;

          for (let px = 0; px < TILE_SIZE; px++) {
            const idx = rowOffset + px * 4;
            const r = srcPixels[idx];
            const g = srcPixels[idx + 1];
            const b = srcPixels[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum < 16) {
              out[idx + 3] = 0;
              continue;
            }

            const sinAlt = Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * cosHByCol[px]));
            const altDeg = Math.asin(sinAlt) * RAD2DEG;
            const nightMask = smoothstep(-0.2, -5.0, altDeg);
            if (nightMask <= 0.005) {
              out[idx + 3] = 0;
              continue;
            }

            const boost = Math.min(1, Math.pow((lum - 16) / 145, 0.72));
            out[idx] = 255;
            out[idx + 1] = Math.round(198 + boost * 44);
            out[idx + 2] = Math.round(96 + boost * 82);
            out[idx + 3] = Math.round(Math.min(1, boost * 1.35) * nightMask * 255);
          }
        }

        ctx.putImageData(img, 0, 0);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const buffer = blob ? await blob.arrayBuffer() : new ArrayBuffer(0);

        if (buffer.byteLength > 0) {
          if (processedPngCache.size >= MAX_PROCESSED_TILES) {
            const oldestKey = processedPngCache.keys().next().value;
            if (oldestKey !== undefined) processedPngCache.delete(oldestKey);
          }
          processedPngCache.set(cacheKey, buffer);
          return { data: buffer.slice(0) };
        }

        return { data: await getTransparentTileBuffer() };
      } catch {
        return { data: await getTransparentTileBuffer() };
      }
    });
  } catch {
    // Protocol already registered during HMR/StrictMode
  }
}
