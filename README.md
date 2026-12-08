# Atmos — 3D Global Weather & Air Quality Platform

**Atmos** is a full-stack spatial weather and air-quality intelligence platform pairing a photorealistic 3D WebGL Earth (`MapLibre GL`) with a resilient meteorological consensus backend and a translucent frosted-glass telemetry dashboard.

---

## Key Features

- **Photorealistic 3D Globe & Space Environment (`EarthEngine.jsx`, `StarfieldCanvas.jsx`):**
  - Real-time astronomical **Day / Night Terminator** driven by true solar declination and hour angle (`solarTerminator.js`, `dayNightProtocol.js`).
  - **NASA Black Marble Nightlights** streamed over nightside landmasses via a cached `/api/nightlights/:z/:x/:y` proxy (`nightlightsProtocol.js`).
  - **Satellite-to-Street Zoom:** Smoothly transitions from global orbital imagery down to crisp vector streets, labels, and translucent height-shaded **3D buildings** (`vectorCartography.js`), complete with `Satellite`, `3D`, `Rain Radar`, and `Labels` controls and a double-click map inspect marker (`View weather here`).
  - **ASMR Deep-Space Starfield:** Three depth tiers of pinpoint and glowing astronomical stars with critically-damped spring physics, cursor-local `0.45px` constellation filaments (`>= 26px` gap, max 2 neighbors), click ripples, and shooting stars.
- **Single-Source-of-Truth Consensus Backend (`weatherService.js`, `favoritesService.js`):**
  - Blends **WeatherAPI** ground-station observations, **WAQI** air-quality stations, and **Open-Meteo** `best_match` forecast + historical archive data under one shared cache (`${lat.toFixed(3)},${lon.toFixed(3)}`) used identically by Home Favorites, Top Pills, and the full city dashboard.
  - **Dry-Ground & Consensus Gate:** Distinguishes uncertain nearby/patchy codes from confirmed active precipitation so trace model noise never displays false rain warnings, while ensuring weather cards, hourly timelines, and ambient canvas effects remain consistent.
  - **Resilient `Promise.allSettled` Orchestration (`upstreamFetch.js`, `weatherService.js`):** Isolates Open-Meteo core forecast, Open-Meteo historical past-10-days, Open-Meteo AQI, WeatherAPI, and WAQI with `10–11s` timeouts, jittered retries, in-flight request deduplication, stale-while-revalidate caching, and automatic graceful fallbacks.
- **Spatial Weather Dashboard (`LocationDashboard.jsx`):**
  - **Hero Telemetry Card & Live Ambient Canvas (`WeatherElementsCanvas.jsx`):** Local ticking clock in the queried coordinates' IANA timezone, `°C` / `°F` switching, deduplicated region subtitles, viewport-clamped `(i)` info popovers, and condition-reactive precipitation/wind canvas particles.
  - **12 Telemetry & Forecast Modules:** Activity comfort recommendations, 24-Hour interactive multi-metric curve (`Temp`, `Feels`, `Rain`, `Wind`, `Humidity`, `UV`), upgraded 10-Day cards with precipitation volume, wind, UV/RH & inline day breakdown panel, Past 10 Days historical explorer, Wind & Gusts compass, Humidity/Dew-Point/Wet-Bulb, Barometric Pressure & Trend gauge, UV & Solar Energy, Sun/Moon/Daylight arc, Rain/Snow/Storm breakdown, Visibility & Cloud ceiling, and Air Quality (`PM2.5`, `PM10`, `O3`, `NO2`, `SO2`, `CO`).
  - **Pinpoint Landmark Search & Quick Jump (`LocationSearch.jsx`):** Multi-provider geocoding (ArcGIS, Photon, Open-Meteo, Nominatim) resolving exact neighborhoods, universities, landmarks, and cities alongside persisted favorites.

---

## System Architecture

```text
+---------------------------------------------------------------+
|                Frontend (React 18 + Vite + Tailwind)          |
|  StarfieldCanvas · EarthEngine (MapLibre GL) · Weather UI     |
|  Dev: Vite /api proxy -> :5001 | Prod: VITE_API_URL + Vercel  |
+-------------------------------+-------------------------------+
                                | HTTPS / JSON & PNG tiles
                                v
+---------------------------------------------------------------+
|               Backend API (Node.js + Express 5)               |
|  server.js · CORS Allowlist · 64KB Limit · Health/Error Traps |
+-------+---------------+---------------+---------------+-------+
        |               |               |               |
        v               v               v               v
  Weather & AQI      Geocoding      Live Radar     Nightlights
  - WeatherAPI      - ArcGIS       - RainViewer   - NASA GIBS
  - WAQI            - Photon         Metadata       VIIRS Black
  - Open-Meteo      - Open-Meteo                    Marble PNG
    Forecast &      - Nominatim                     (24h cache)
    Historical        Reverse
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, Framer Motion 11, MapLibre GL 6 (`globe` projection), Lucide React |
| **Backend** | Node.js (>= 18), Express 5, Axios, CORS, dotenv |
| **Weather & AQI Data** | Open-Meteo (Forecast, Historical, Air Quality), WeatherAPI (optional live station), WAQI (optional ground AQI) |
| **Cartography & Radar** | ESRI World Imagery, OpenFreeMap vector tiles, RainViewer radar frames, NASA GIBS Black Marble |
| **Geocoding** | ArcGIS World Geocoder, Photon, Open-Meteo Geocoding, OpenStreetMap Nominatim |

---

## Project Structure

```text
.
├── .gitignore
├── package.json                  # Root monorepo runner (concurrently)
├── README.md
├── backend
│   ├── .env.example              # Backend environment template
│   ├── .gitignore
│   ├── favorites.json            # Persisted Quick-Jump pinned locations
│   ├── jsconfig.json             # Node CommonJS checkJs configuration
│   ├── package.json              # Express server start script & Node engine
│   ├── server.js                 # Express entrypoint, CORS, routes, error middleware
│   └── services
│       ├── favoritesService.js   # Pinned locations & live summary aggregation
│       ├── nightlightsService.js # NASA GIBS VIIRS Black Marble tile proxy & cache
│       ├── radarService.js       # RainViewer radar frame metadata (5m cache)
│       ├── searchService.js      # Multi-provider place & landmark geocoding
│       ├── upstreamFetch.js      # Shared timeout/retry HTTP client & request coalescing
│       └── weatherService.js     # Hybrid meteorological consensus & reverse geocoding
└── frontend
    ├── .env.example              # Production API URL template
    ├── .gitignore
    ├── index.html                # App shell, metadata, SVG favicon
    ├── jsconfig.json             # Vite/React checkJs configuration
    ├── package.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── vercel.json               # Vercel SPA fallback rewrite rules
    ├── vite.config.js            # Local dev server & /api proxy to 127.0.0.1:5001
    ├── public
    │   └── favicon.svg
    └── src
        ├── App.jsx               # Main application state, routing, & API orchestration
        ├── main.jsx
        ├── vite-env.d.ts         # Vite client & asset import type declarations
        ├── index.css             # .atmos-glass frosted glass surface & global styles
        ├── utils
        │   ├── api.js            # Centralized VITE_API_URL & apiUrl() helper
        │   ├── dayNightProtocol.js
        │   ├── flightProfile.js
        │   ├── formatLocation.js
        │   ├── motion.js
        │   ├── nightlightsProtocol.js
        │   ├── solarTerminator.js
        │   ├── timeFormat.js
        │   ├── units.js
        │   ├── vectorCartography.js
        │   └── weatherTheme.js
        └── components
            ├── ActivityComfortStrip.jsx
            ├── AirQualityWidget.jsx
            ├── AtmosLogo.jsx
            ├── BarometricPressureWidget.jsx
            ├── CloudVisibilityWidget.jsx
            ├── DailyForecastStrip.jsx
            ├── EarthEngine.jsx
            ├── ErrorBoundary.jsx
            ├── HeroCard.jsx
            ├── HomeView.jsx
            ├── HourlyTimelineCard.jsx
            ├── HumidityDewPointWidget.jsx
            ├── InfoButton.jsx
            ├── LiveClock.jsx
            ├── LocationDashboard.jsx
            ├── LocationSearch.jsx
            ├── MetricExplainerModal.jsx
            ├── MinimalSkeleton.jsx
            ├── MinimalWeatherIcon.jsx
            ├── Past10DaysExplorer.jsx
            ├── SmoothPrimitives.jsx
            ├── SolarCycleWidget.jsx
            ├── StarfieldCanvas.jsx
            ├── StormPrecipitationWidget.jsx
            ├── UvSolarRiskWidget.jsx
            ├── WeatherElementsCanvas.jsx
            └── WindVectorWidget.jsx
```

---

## Local Development Setup

### Prerequisites
- **Node.js `>= 18.0.0`** and **npm**

### 1. Install Dependencies
From the repository root:
```bash
npm run install:all
```

### 2. Configure Environment Variables (Optional)
Create `backend/.env` from the template if you have WeatherAPI or WAQI tokens:
```bash
cp backend/.env.example backend/.env
```
> **Note:** `WEATHERAPI_KEY` and `WAQI_TOKEN` are optional. If omitted, Atmos automatically falls back to Open-Meteo model forecasts and pollutant estimates with full functionality.

Leave `frontend/.env` unset locally so Vite proxies `/api/*` directly to `http://127.0.0.1:5001`.

### 3. Run & Build
```bash
npm run dev     # Starts backend (5001) + Vite frontend (5173)
npm run build   # Builds frontend production bundle (frontend/dist)
npm start       # Starts production Express backend
```
- **Frontend:** `http://127.0.0.1:5173`
- **Backend API:** `http://127.0.0.1:5001`

Or run them independently:
```bash
cd backend && npm start
cd frontend && npm run dev
```

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `5001` | Port the Express server listens on (`0.0.0.0`). Automatically set by Render/Railway. |
| `WEATHERAPI_KEY` | No | — | WeatherAPI key for live ground-station temperature, condition, pressure, and local station verification. |
| `WAQI_TOKEN` | No | — | World Air Quality Index (WAQI) token for live nearby AQI station readings (`<= 50 km`). |
| `CORS_ORIGINS` | Recommended in Prod | Localhost + `*.vercel.app` | Comma-separated allowed frontend URLs (e.g. `https://atmos-app.vercel.app,https://custom.domain`). |

### Frontend (`frontend/.env`)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Yes in Prod | `""` (relative `/api`) | Deployed backend origin (e.g. `https://atmos-api.onrender.com`). Leave unset locally for Vite dev proxy. |

---

## Backend API Reference

| Method & Path | Query / Body | Description |
| :--- | :--- | :--- |
| `GET /api/health` | — | Returns `{ status: "ok", uptime, services: { weatherApi, waqi, openMeteo } }`. |
| `GET /api/weather` | `lat`, `lon`, `timezone?`, `force?` | Returns current consensus weather, hourly 24h series, `forecast10Days`, `past10Days`, air quality, comfort tags, and `verification` metadata. |
| `GET /api/search` | `q` | Multi-provider place, city, campus, and landmark geocoding returning coordinates, hierarchy, and timezone. |
| `GET /api/reverse` | `lat`, `lon` | Reverse-geocodes coordinates into readable city/district/country metadata. |
| `GET /api/radar` | — | Returns cached RainViewer radar timestamp frames (`radar.past`, 5-minute TTL, Live-first default with manual past stepping). |
| `GET /api/nightlights/:z/:x/:y` | Path params `z`, `x`, `y` | Proxies NASA GIBS VIIRS Black Marble PNG tiles (`Cache-Control: public, max-age=86400`). |
| `GET /api/favorites` | — | Lists persisted Quick-Jump pinned locations (`backend/favorites.json`). |
| `GET /api/favorites/summary` | — | Returns pinned locations enriched with live weather summaries. |
| `POST /api/favorites` | JSON location payload | Pins a location to Quick Jump. |
| `DELETE /api/favorites/:id` | Path param `id` | Unpins a saved Quick-Jump location. |

---

## Deploying to Production

Atmos deploys cleanly with the backend on **Render** or **Railway** and the frontend on **Vercel**.

### 1. Deploy Backend (Render / Railway)
1. Push this repository to GitHub (`.gitignore` excludes `.env`, `node_modules`, `dist`, `.vercel`, and `.DS_Store`).
2. Create a new **Web Service** targeting this repository:
   - **Root Directory:** `backend`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
3. Add environment variables in your host dashboard:
   - `WEATHERAPI_KEY` *(optional)*
   - `WAQI_TOKEN` *(optional)*
   - `CORS_ORIGINS` = `https://your-vercel-app.vercel.app`
4. Verify deployment by visiting `https://your-backend.onrender.com/api/health`.

### 2. Deploy Frontend (Vercel)
1. Import the same GitHub repository into **Vercel**:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
2. Add the environment variable:
   - `VITE_API_URL` = `https://your-backend.onrender.com` *(no trailing slash)*
3. Deploy — [`frontend/vercel.json`](frontend/vercel.json) handles SPA fallback routing automatically.
4. Copy your final Vercel URL into your backend's `CORS_ORIGINS` environment variable and redeploy/restart the backend if you set an explicit allowlist.
