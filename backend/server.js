require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { fetchWeather, reverseGeocode } = require('./services/weatherService');
const { searchPlaces } = require('./services/searchService');
const { fetchRadarMaps } = require('./services/radarService');
const { parseTileCoords, fetchNightlightsTile } = require('./services/nightlightsService');
const {
  getFavorites,
  addFavorite,
  removeFavorite,
  getFavoritesSummary,
} = require('./services/favoritesService');

const app = express();
const PORT = Number(process.env.PORT) || 5001;

app.disable('x-powered-by');

const LOCAL_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const envOrigins = String(process.env.CORS_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (LOCAL_DEV_ORIGINS.includes(cleanOrigin)) return callback(null, true);
      if (envOrigins.length > 0) {
        return callback(null, envOrigins.includes(cleanOrigin));
      }
      if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(cleanOrigin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '64kb' }));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    services: {
      weatherApi: Boolean(process.env.WEATHERAPI_KEY && process.env.WEATHERAPI_KEY.trim()),
      waqi: Boolean(process.env.WAQI_TOKEN && process.env.WAQI_TOKEN.trim()),
      openMeteo: true,
    },
  });
});

// A. Google Maps-Style Place & Landmark Search
app.get('/api/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    if (!q.trim()) {
      return res.json([]);
    }
    const results = await searchPlaces(q.trim());
    res.json(results);
  } catch (err) {
    console.error('Error in /api/search:', err);
    res.status(500).json({ error: 'Failed to search places' });
  }
});

// B. Reverse GPS Lookup
app.get('/api/reverse', async (req, res) => {
  try {
    const lat = typeof req.query.lat === 'string' ? req.query.lat : undefined;
    const lon = typeof req.query.lon === 'string' ? req.query.lon : undefined;
    if (lat === undefined || lon === undefined) {
      return res.status(400).json({ error: 'lat and lon are required' });
    }
    const pLat = parseFloat(lat);
    const pLon = parseFloat(lon);
    if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || pLat < -90 || pLat > 90 || pLon < -180 || pLon > 180) {
      return res.status(400).json({ error: 'lat must be [-90, 90] and lon must be [-180, 180]' });
    }
    const result = await reverseGeocode(pLat, pLon);
    res.json(result);
  } catch (err) {
    console.error('Error in /api/reverse:', err.message);
    res.status(500).json({ error: 'Failed to reverse geocode coordinates' });
  }
});

// C. Persistent Favorites
app.get('/api/favorites', (req, res) => {
  try {
    res.json(getFavorites());
  } catch (err) {
    console.error('Error in GET /api/favorites:', err);
    res.status(500).json({ error: 'Failed to load favorites' });
  }
});

app.get('/api/favorites/summary', async (req, res) => {
  try {
    const summary = await getFavoritesSummary();
    res.json(summary);
  } catch (err) {
    console.error('Error in GET /api/favorites/summary:', err);
    res.status(500).json({ error: 'Failed to load favorites weather summary' });
  }
});

app.post('/api/favorites', (req, res) => {
  try {
    const result = addFavorite(req.body);
    res.status(result.created ? 201 : 200).json(result);
  } catch (err) {
    console.error('Error in POST /api/favorites:', err);
    res.status(400).json({ error: err.message || 'Failed to save favorite' });
  }
});

app.delete('/api/favorites/:id', (req, res) => {
  try {
    const favorites = removeFavorite(req.params.id);
    res.json({ ok: true, favorites });
  } catch (err) {
    console.error('Error in DELETE /api/favorites/:id:', err);
    res.status(500).json({ error: 'Failed to delete favorite' });
  }
});

// D. Complete Human Weather & Air Quality Payload
app.get('/api/weather', async (req, res) => {
  try {
    const lat = typeof req.query.lat === 'string' ? req.query.lat : undefined;
    const lon = typeof req.query.lon === 'string' ? req.query.lon : undefined;
    const timezone = typeof req.query.timezone === 'string' ? req.query.timezone : undefined;
    const force = typeof req.query.force === 'string' ? req.query.force : undefined;
    if (lat === undefined || lon === undefined) {
      return res.status(400).json({ error: 'lat and lon are required' });
    }
    const pLat = parseFloat(lat);
    const pLon = parseFloat(lon);
    if (!Number.isFinite(pLat) || !Number.isFinite(pLon) || pLat < -90 || pLat > 90 || pLon < -180 || pLon > 180) {
      return res.status(400).json({ error: 'lat must be [-90, 90] and lon must be [-180, 180]' });
    }

    const forceRefresh = force === 'true' || force === '1';
    const data = await fetchWeather(pLat, pLon, timezone, forceRefresh);
    res.json(data);
  } catch (err) {
    const status = err?.status || err?.response?.status || 502;
    console.error(`[API /api/weather] lat=${req.query.lat} lon=${req.query.lon} status=${status} error=${err.message}`);
    res.status(status >= 400 && status < 600 ? status : 502).json({ error: 'Failed to fetch weather data' });
  }
});

// E. Cached RainViewer 2026 Radar Metadata (5-minute cache, past 2 hours)
app.get('/api/radar', async (req, res) => {
  try {
    const radar = await fetchRadarMaps();
    res.json(radar);
  } catch (err) {
    console.error('Error in /api/radar:', err);
    res.status(502).json({ error: 'Failed to load live radar metadata' });
  }
});

// F. NASA GIBS VIIRS Black Marble Nightlights Tile Proxy (z/x/y -> z/y/x, 24h in-memory cache)
app.get('/api/nightlights/:z/:x/:y', async (req, res) => {
  const coords = parseTileCoords(req.params.z, req.params.x, req.params.y);
  if (!coords) {
    return res.status(400).json({ error: 'Invalid tile coordinates' });
  }

  try {
    const pngBuffer = await fetchNightlightsTile(coords.z, coords.x, coords.y);
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(pngBuffer);
  } catch (err) {
    console.warn(`Nightlights tile fetch failed (${coords.z}/${coords.x}/${coords.y}):`, err.message);
    return res.status(502).json({ error: 'Failed to fetch nightlights tile' });
  }
});

// 404 fallback for unknown API routes & global error middleware
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.use((err, req, res, _next) => {
  console.error('Unhandled API error:', err?.message || err);
  if (res.headersSent) return;
  res.status(err?.status || 500).json({ error: 'Internal server error' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason instanceof Error ? reason.message : reason);
});

const server = app.listen(PORT, '0.0.0.0', () => {
  const hasWeatherApi = Boolean(process.env.WEATHERAPI_KEY && process.env.WEATHERAPI_KEY.trim());
  const hasWaqi = Boolean(process.env.WAQI_TOKEN && process.env.WAQI_TOKEN.trim());
  console.log(`Atmos Weather backend running on http://0.0.0.0:${PORT}`);
  console.log(
    `[Sources] Open-Meteo: active (best_match) | WeatherAPI: ${
      hasWeatherApi ? 'active (Live Weather Station)' : 'not set (Model fallback)'
    } | WAQI: ${hasWaqi ? 'active (Ground Station)' : 'not set (Model Estimate)'}`
  );
});

server.on('error', (err) => {
  console.error('Server error:', err);
});
