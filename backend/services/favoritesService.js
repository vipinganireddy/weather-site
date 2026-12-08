const fs = require('fs');
const path = require('path');
const { fetchWeather } = require('./weatherService');

const FAVORITES_PATH = path.join(__dirname, '..', 'favorites.json');
let inFlightSummaryBatch = null;

const SEED_FAVORITES = [
  {
    id: 'dubai-ae',
    name: 'Dubai',
    type: 'City',
    subtitle: 'United Arab Emirates',
    country: 'United Arab Emirates',
    country_code: 'AE',
    lat: 25.2048,
    lon: 55.2708,
    timezone: 'Asia/Dubai',
  },
  {
    id: 'tokyo-jp',
    name: 'Tokyo',
    type: 'City',
    subtitle: 'Japan',
    country: 'Japan',
    country_code: 'JP',
    lat: 35.6762,
    lon: 139.6503,
    timezone: 'Asia/Tokyo',
  },
  {
    id: 'london-gb',
    name: 'London',
    type: 'City',
    subtitle: 'England, United Kingdom',
    country: 'United Kingdom',
    country_code: 'GB',
    lat: 51.5074,
    lon: -0.1278,
    timezone: 'Europe/London',
  },
  {
    id: 'new-york-us',
    name: 'New York',
    type: 'City',
    subtitle: 'New York, United States',
    country: 'United States',
    country_code: 'US',
    lat: 40.7128,
    lon: -74.006,
    timezone: 'America/New_York',
  },
];

function ensureFavoritesFile() {
  if (!fs.existsSync(FAVORITES_PATH)) {
    fs.writeFileSync(FAVORITES_PATH, JSON.stringify(SEED_FAVORITES, null, 2), 'utf8');
    return [...SEED_FAVORITES];
  }
  try {
    const raw = fs.readFileSync(FAVORITES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    if (Array.isArray(parsed)) return parsed;
  } catch (err) {
    console.warn('Failed reading favorites.json, reseeding:', err.message);
  }
  fs.writeFileSync(FAVORITES_PATH, JSON.stringify(SEED_FAVORITES, null, 2), 'utf8');
  return [...SEED_FAVORITES];
}

function getFavorites() {
  return ensureFavoritesFile();
}

function saveFavorites(list) {
  fs.writeFileSync(FAVORITES_PATH, JSON.stringify(list, null, 2), 'utf8');
}

function addFavorite(payload) {
  const { name, lat, lon } = payload || {};
  const pLat = Number(lat);
  const pLon = Number(lon);
  if (!name || isNaN(pLat) || isNaN(pLon)) {
    throw new Error('name, lat, and lon are required');
  }

  const list = ensureFavoritesFile();
  const existing = list.find(
    (item) =>
      (payload.id && item.id === payload.id) ||
      ((item.name || '').trim().toLowerCase() === name.trim().toLowerCase() &&
        Math.abs(Number(item.lat) - pLat) < 0.002 &&
        Math.abs(Number(item.lon) - pLon) < 0.002)
  );

  if (existing) {
    return { item: existing, favorites: list, created: false };
  }

  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const id = payload.id || `${slug || 'place'}-${pLat.toFixed(6)}-${pLon.toFixed(6)}`;

  const newFav = {
    id,
    name: name.trim(),
    type: payload.type || payload.categoryLabel || 'City',
    placeType: payload.placeType || null,
    categoryLabel: payload.categoryLabel || payload.type || null,
    targetZoom: Number.isFinite(Number(payload.targetZoom)) ? Number(payload.targetZoom) : null,
    targetPitch: Number.isFinite(Number(payload.targetPitch)) ? Number(payload.targetPitch) : null,
    extent: Array.isArray(payload.extent) ? payload.extent : null,
    source: payload.source || null,
    fullAddress: payload.fullAddress || null,
    subtitle: payload.subtitle || payload.country || '',
    district: payload.district || null,
    state: payload.state || null,
    country: payload.country || '',
    country_code: payload.country_code || '',
    lat: pLat,
    lon: pLon,
    timezone: payload.timezone || 'auto',
  };

  const updated = [...list, newFav];
  saveFavorites(updated);
  return { item: newFav, favorites: updated, created: true };
}

function removeFavorite(id) {
  const list = ensureFavoritesFile();
  const updated = list.filter((item) => item.id !== id);
  saveFavorites(updated);
  return updated;
}

function buildSummaryFromWeather(weather, fallbackTz) {
  const cur = weather?.current || {};
  const label = cur.condition || cur.weather_label || 'Partly Cloudy';
  return {
    temp: cur.temp !== undefined && cur.temp !== null ? cur.temp : null,
    feels_like: cur.feels_like !== undefined && cur.feels_like !== null ? cur.feels_like : null,
    weather_code: Number(cur.weather_code ?? 0),
    weather_label: label,
    condition: label,
    condition_slug: cur.condition_slug || 'cloudy',
    is_day: Number(cur.is_day ?? 1),
    timezone: cur.timezone || (fallbackTz && fallbackTz !== 'auto' ? fallbackTz : 'UTC'),
    fetched_at: weather?.fetched_at || null,
    source: cur.source || 'Model Estimate',
  };
}

async function fetchFavoriteSummaryItem(fav) {
  const tz = fav.timezone && fav.timezone !== 'auto' ? fav.timezone : 'auto';
  try {
    // Strictly reuse the exact same consensus function and weatherCache as /api/weather
    const weather = await fetchWeather(Number(fav.lat), Number(fav.lon), tz, false);
    return {
      ...fav,
      summary: buildSummaryFromWeather(weather, fav.timezone),
    };
  } catch (err) {
    console.warn(`Favorite consensus summary failed (${fav.name || fav.id}): ${err.message}`);
    return {
      ...fav,
      summary: {
        temp: null,
        feels_like: null,
        weather_code: 0,
        weather_label: 'Unavailable',
        condition: 'Unavailable',
        condition_slug: 'cloudy',
        is_day: 1,
        timezone: fav.timezone && fav.timezone !== 'auto' ? fav.timezone : 'UTC',
        fetched_at: null,
        source: null,
      },
    };
  }
}

async function getFavoritesSummary() {
  if (inFlightSummaryBatch) {
    return inFlightSummaryBatch;
  }
  inFlightSummaryBatch = (async () => {
    const favorites = ensureFavoritesFile();
    const settled = await Promise.allSettled(favorites.map(fetchFavoriteSummaryItem));
    return settled.map((res, idx) =>
      res.status === 'fulfilled'
        ? res.value
        : {
            ...favorites[idx],
            summary: {
              temp: null,
              feels_like: null,
              weather_code: 0,
              weather_label: 'Unavailable',
              condition: 'Unavailable',
              condition_slug: 'cloudy',
              is_day: 1,
              timezone:
                favorites[idx].timezone && favorites[idx].timezone !== 'auto'
                  ? favorites[idx].timezone
                  : 'UTC',
              fetched_at: null,
              source: null,
            },
          }
    );
  })().finally(() => {
    inFlightSummaryBatch = null;
  });
  return inFlightSummaryBatch;
}

module.exports = {
  getFavorites,
  addFavorite,
  removeFavorite,
  getFavoritesSummary,
};
