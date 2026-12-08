const axios = require('axios');

const NIGHTLIGHTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1500;
const MAX_GIBS_ZOOM = 8;

const tileCache = new Map();
const inFlightRequests = new Map();

function buildGibsUrls(z, x, y) {
  return [
    `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`,
    `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`,
  ];
}

function isValidPngBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

/**
 * Parses and validates standard MapLibre tile indices (z/x/y).
 */
function parseTileCoords(rawZ, rawX, rawY) {
  if (!/^\d+$/.test(String(rawZ)) || !/^\d+$/.test(String(rawX)) || !/^\d+$/.test(String(rawY))) {
    return null;
  }
  const z = Number(rawZ);
  const x = Number(rawX);
  const y = Number(rawY);
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return null;
  }
  if (z < 0 || z > MAX_GIBS_ZOOM) {
    return null;
  }
  const limit = Math.pow(2, z);
  if (x < 0 || x >= limit || y < 0 || y >= limit) {
    return null;
  }
  return { z, x, y };
}

/**
 * Fetches NASA GIBS VIIRS Black Marble tile converting MapLibre (z/x/y) to GIBS WMTS (z/y/x).
 * Caches valid PNG buffers in memory for 24 hours.
 */
async function fetchNightlightsTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  const now = Date.now();
  const cached = tileCache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.buffer;
  }

  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }

  const promise = (async () => {
    const urls = buildGibsUrls(z, x, y);
    let lastError = null;

    for (const url of urls) {
      try {
        const res = await axios.get(url, {
          responseType: 'arraybuffer',
          timeout: 10000,
          signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(10000) : undefined,
          validateStatus: (status) => status >= 200 && status < 500,
          headers: {
            Accept: 'image/png',
          },
        });

        if (res.status === 200 && res.data) {
          const buf = Buffer.from(res.data);
          if (isValidPngBuffer(buf)) {
            if (tileCache.size >= MAX_CACHE_ENTRIES) {
              const oldestKey = tileCache.keys().next().value;
              if (oldestKey !== undefined) tileCache.delete(oldestKey);
            }
            tileCache.set(key, {
              buffer: buf,
              expiresAt: Date.now() + NIGHTLIGHTS_CACHE_TTL_MS,
            });
            return buf;
          }
        }
        lastError = new Error(`GIBS upstream status ${res.status}`);
      } catch (err) {
        lastError = err;
      }
    }

    if (cached) {
      return cached.buffer;
    }
    throw lastError || new Error('Failed to fetch NASA GIBS nightlights tile');
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}

module.exports = {
  parseTileCoords,
  fetchNightlightsTile,
};
