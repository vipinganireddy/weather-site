const { fetchUpstream, formatUpstreamError } = require('./upstreamFetch');

const RAINVIEWER_MAPS_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const RADAR_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_PAST_FRAMES = 12;

let cachedPayload = null;
let cacheExpiresAt = 0;
let inFlightPromise = null;

/**
 * Fetches and normalizes RainViewer 2026 radar metadata with a 5-minute memory cache.
 * Strictly returns hash-based past frames (`radar.past`) to protect rate limits and avoid 410 errors.
 */
async function fetchRadarMaps() {
  const now = Date.now();
  if (cachedPayload && now < cacheExpiresAt) {
    return cachedPayload;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const response = await fetchUpstream(RAINVIEWER_MAPS_URL, {
        provider: 'RainViewer',
        timeoutMs: 10000,
        retries: 2,
        headers: {
          Accept: 'application/json',
        },
      });

      const data = response?.data || {};
      const host = String(data.host || 'https://tilecache.rainviewer.com').replace(/\/+$/, '');
      const generated = Number(data.generated || Math.floor(Date.now() / 1000));
      const rawPast = Array.isArray(data?.radar?.past) ? data.radar.past : [];

      const frames = rawPast
        .filter((f) => f && Number.isFinite(Number(f.time)) && typeof f.path === 'string' && f.path.trim().length > 0)
        .slice(-MAX_PAST_FRAMES)
        .map((f) => ({
          time: Number(f.time),
          path: f.path.trim(),
        }));

      const payload = {
        host,
        generated,
        frames,
      };

      cachedPayload = payload;
      cacheExpiresAt = Date.now() + RADAR_CACHE_TTL_MS;
      return payload;
    } catch (err) {
      if (cachedPayload) {
        console.warn(`${formatUpstreamError('RainViewer', err)} — serving stale cache`);
        return cachedPayload;
      }
      throw err;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

module.exports = {
  fetchRadarMaps,
};
