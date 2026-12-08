import { addProtocol } from 'maplibre-gl';
import { getSubsolarPoint } from './solarTerminator';

const TILE_SIZE = 128;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MAX_CACHED_TILES = 512;

let isDayNightProtocolRegistered = false;
let cachedMinuteBucket = -1;
const tilePngCache = new Map();

function smoothstep(edge0, edge1, x) {
  const denom = edge0 - edge1;
  if (Math.abs(denom) < 1e-9) return 0;
  const u = Math.max(0, Math.min(1, (edge0 - x) / denom));
  return u * u * (3 - 2 * u);
}

/**
 * Registers MapLibre custom raster protocol `daynight://{z}/{x}/{y}` once.
 * Renders cached 128x128 photorealistic tiles with solar specular ocean glint,
 * narrow amber-orange sunset terminator, and deep near-black night hemisphere (`alpha = 242`).
 */
export function registerDayNightProtocol() {
  if (isDayNightProtocolRegistered) return;
  isDayNightProtocolRegistered = true;

  try {
    addProtocol('daynight', async (params) => {
      try {
        const match = String(params?.url || '').match(/daynight:\/\/(\d+)\/(\d+)\/(\d+)/);
        const z = match ? parseInt(match[1], 10) : 0;
        const x = match ? parseInt(match[2], 10) : 0;
        const y = match ? parseInt(match[3], 10) : 0;

        const nowMs = Date.now();
        const minuteBucket = Math.floor(nowMs / 60000);
        if (minuteBucket !== cachedMinuteBucket) {
          tilePngCache.clear();
          cachedMinuteBucket = minuteBucket;
        }

        const cacheKey = `${minuteBucket}-${z}-${x}-${y}`;
        const cachedBuf = tilePngCache.get(cacheKey);
        if (cachedBuf) {
          return { data: cachedBuf.slice(0) };
        }

        const { sunLat, sunLon } = getSubsolarPoint(new Date(nowMs));
        const decRad = sunLat * DEG2RAD;
        const sinDec = Math.sin(decRad);
        const cosDec = Math.cos(decRad);

        const canvas = document.createElement('canvas');
        canvas.width = TILE_SIZE;
        canvas.height = TILE_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return { data: new ArrayBuffer(0) };
        const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
        const data = img.data;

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
            const sinAlt = Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * cosHByCol[px]));
            const altDeg = Math.asin(sinAlt) * RAD2DEG;
            const sunAngleDeg = 90 - altDeg;

            const idx = rowOffset + px * 4;

            // 1. Subtle neutral solar specular reflection sheen near subsolar point (sunAngleDeg < 26°)
            const glintAlpha =
              sunAngleDeg < 26
                ? Math.pow(smoothstep(26, 0, sunAngleDeg), 2.8) * 0.14
                : 0;

            // 2. Narrow, natural Rayleigh dusk/dawn terminator bell curve
            let twiAlpha = 0;
            let twiR = 232;
            let twiG = 146;
            let twiB = 92;
            if (altDeg > -9.5 && altDeg < 9.5) {
              const twilightBand = Math.exp(-Math.pow((altDeg - 0.2) / 2.2, 2));
              twiAlpha = twilightBand * 0.18;
              if (altDeg < 0.6) {
                const emberT = smoothstep(0.6, -2.6, altDeg);
                twiR = 232 + (156 - 232) * emberT;
                twiG = 146 + (74 - 146) * emberT;
                twiB = 92 + (46 - 92) * emberT;
              }
            }

            // 3. Sharp smoothstep deep space-night shadow rgb(2, 3, 7) up to alpha 242 (~0.95)
            const nightT = smoothstep(1.2, -7.5, altDeg);
            const nightAlpha = nightT * (242 / 255);

            if (glintAlpha <= 0.002 && twiAlpha <= 0.002 && nightAlpha <= 0.002) {
              data[idx + 3] = 0;
              continue;
            }

            // Composite cleanly in premultiplied RGB space: Glint -> Night Shadow -> Twilight Fringe
            let pr = 0;
            let pg = 0;
            let pb = 0;
            let outA = 0;

            if (glintAlpha > 0.002) {
              pr = 252 * glintAlpha;
              pg = 250 * glintAlpha;
              pb = 244 * glintAlpha;
              outA = glintAlpha;
            }

            if (nightAlpha > 0.002) {
              const invN = 1 - nightAlpha;
              pr = 2 * nightAlpha + pr * invN;
              pg = 3 * nightAlpha + pg * invN;
              pb = 7 * nightAlpha + pb * invN;
              outA = nightAlpha + outA * invN;
            }

            if (twiAlpha > 0.002) {
              const invT = 1 - twiAlpha;
              pr = twiR * twiAlpha + pr * invT;
              pg = twiG * twiAlpha + pg * invT;
              pb = twiB * twiAlpha + pb * invT;
              outA = twiAlpha + outA * invT;
            }

            if (outA <= 0.002) {
              data[idx + 3] = 0;
              continue;
            }

            data[idx] = Math.min(255, Math.max(0, Math.round(pr / outA)));
            data[idx + 1] = Math.min(255, Math.max(0, Math.round(pg / outA)));
            data[idx + 2] = Math.min(255, Math.max(0, Math.round(pb / outA)));
            data[idx + 3] = Math.min(255, Math.max(0, Math.round(outA * 255)));
          }
        }

        ctx.putImageData(img, 0, 0);

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        const buffer = blob ? await blob.arrayBuffer() : new ArrayBuffer(0);
        if (buffer.byteLength > 0) {
          if (tilePngCache.size >= MAX_CACHED_TILES) {
            const oldestKey = tilePngCache.keys().next().value;
            if (oldestKey !== undefined) tilePngCache.delete(oldestKey);
          }
          tilePngCache.set(cacheKey, buffer);
        }
        return { data: buffer.slice(0) };
      } catch {
        return { data: new ArrayBuffer(0) };
      }
    });
  } catch {
    // Protocol already registered during HMR/StrictMode
  }
}
