import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'framer-motion';
import { EASE_OUT } from './utils/motion';
import {
  ArrowLeft,
  Plus,
  Minus,
  RotateCcw,
  Satellite,
  Star,
  CloudRain,
  Tag,
  Box,
  X,
  MapPin,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import StarfieldCanvas from './components/StarfieldCanvas';
import EarthEngine from './components/EarthEngine';
import WeatherElementsCanvas from './components/WeatherElementsCanvas';
import AtmosLogo from './components/AtmosLogo';
import LocationSearch from './components/LocationSearch';
import HomeView from './components/HomeView';
import LocationDashboard from './components/LocationDashboard';
import MetricExplainerModal from './components/MetricExplainerModal';
import { formatTemp } from './utils/units';
import { formatTimezoneTimestamp } from './utils/timeFormat';
import { formatRegionSubtitle, getWeatherStoreKey } from './utils/formatLocation';
import {
  computeFlightProfile,
  resolveLandingCamera,
  normalizeTargetLocation,
} from './utils/flightProfile';
import { apiUrl, fetchJsonWithResilience } from './utils/api';

const DEFAULT_GLOBE_CENTER = {
  lat: 18,
  lon: 55.2708,
  name: 'Dubai',
  country: 'United Arab Emirates',
  subtitle: 'United Arab Emirates',
  timezone: 'Asia/Dubai',
};

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const STALE_FOCUS_MS = 3 * 60 * 1000;
const RADAR_META_REFRESH_MS = 5 * 60 * 1000;
const DEFAULT_DIVE_MS = 2800;
const WEATHER_FETCH_TIMEOUT_MS = 18000;
const WEATHER_RETRY_DELAYS_MS = [700, 1200];

const SAT_GLASS_PILL = 'atmos-pill';

function parseLocationFromURL() {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const city = params.get('city');
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    const region = params.get('region') || '';
    const type = params.get('type') || 'City';
    const placeType = params.get('placeType') || null;
    const rawZoom = params.get('zoom');
    const rawPitch = params.get('pitch');
    const targetZoom = rawZoom !== null && Number.isFinite(Number(rawZoom)) ? Number(rawZoom) : undefined;
    const targetPitch = rawPitch !== null && Number.isFinite(Number(rawPitch)) ? Number(rawPitch) : undefined;

    if (
      city &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return normalizeTargetLocation({
        id: `url-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${lat.toFixed(6)}-${lon.toFixed(6)}`,
        name: city,
        type,
        placeType,
        targetZoom,
        targetPitch,
        subtitle: region,
        country: region,
        lat,
        lon,
        timezone: 'auto',
      });
    }
  } catch {
    // Ignore malformed query params
  }
  return null;
}

function syncUrlToLocation(loc) {
  if (typeof window === 'undefined' || !loc) return;
  const lat = Number(loc.lat);
  const lon = Number(loc.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  try {
    const region = loc.subtitle || loc.country || '';
    const params = new URLSearchParams({
      city: loc.name || 'Location',
      lat: lat.toFixed(6),
      lon: lon.toFixed(6),
    });
    if (region) params.set('region', region);
    if (loc.type) params.set('type', loc.type);
    if (loc.placeType) params.set('placeType', loc.placeType);
    if (Number.isFinite(Number(loc.targetZoom))) params.set('zoom', String(Number(loc.targetZoom)));
    if (Number.isFinite(Number(loc.targetPitch))) params.set('pitch', String(Number(loc.targetPitch)));
    window.history.replaceState(null, '', `?${params.toString()}`);
  } catch {
    // Ignore history state restrictions
  }
}

export default function App() {
  const [initialUrlLoc] = useState(() => parseLocationFromURL());

  const [appMode, setAppMode] = useState(
    /** @type {() => 'home' | 'dashboard' | 'satellite'} */ (() => (initialUrlLoc ? 'dashboard' : 'home'))
  );
  const [homeRevealDelaySec, setHomeRevealDelaySec] = useState(0);
  const [isCameraDiving, setIsCameraDiving] = useState(false);
  const [satelliteOrigin, setSatelliteOrigin] = useState(null); // 'home' | 'dashboard' | null
  const [flightNonce, setFlightNonce] = useState(0);
  const [flightDuration, setFlightDuration] = useState(DEFAULT_DIVE_MS);
  const [flightCurve, setFlightCurve] = useState(1.35);
  const [flightDistKm, setFlightDistKm] = useState(null);

  const [radarVisible, setRadarVisible] = useState(false);
  const [radarMeta, setRadarMeta] = useState(null);
  const [radarFrameIndex, setRadarFrameIndex] = useState(0);

  const [labelsVisible, setLabelsVisible] = useState(true);
  const [buildingsVisible, setBuildingsVisible] = useState(true);
  const [activeLocation, setActiveLocation] = useState(() => initialUrlLoc || null);

  // Shared Single-Source-of-Truth Frontend Weather Store keyed by lat.toFixed(3),lon.toFixed(3)
  const [weatherByKey, setWeatherByKey] = useState({});
  const [weather, setWeather] = useState(null);
  const [isFetchingWeather, setIsFetchingWeather] = useState(() => Boolean(initialUrlLoc));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [unit, setUnit] = useState('C');
  const [explainerState, setExplainerState] = useState(null); // { key, anchorEl } | null
  const [inspectPopup, setInspectPopup] = useState(null);
  const [tilesMounted, setTilesMounted] = useState(false);
  const [tilesVisible, setTilesVisible] = useState(false);
  const [isExitingTiles, setIsExitingTiles] = useState(false);

  const [favorites, setFavorites] = useState([]);
  const [isLoadingFavorites, setIsLoadingFavorites] = useState(true);

  const [lastDashboardLoc, setLastDashboardLoc] = useState(
    () => initialUrlLoc || DEFAULT_GLOBE_CENTER
  );

  const earthRef = useRef(null);
  const weatherAbortRef = useRef(null);
  const weatherRequestIdRef = useRef(0);
  const favoritesAbortRef = useRef(null);
  const reverseAbortRef = useRef(null);
  const radarAbortRef = useRef(null);
  const radarTokenRef = useRef(0);
  const lastFetchedMsRef = useRef(0);
  const diveTimerRef = useRef(null);
  const exitTilesTimerRef = useRef(null);
  const enterRaf1Ref = useRef(null);
  const enterRaf2Ref = useRef(null);
  const tilesMountedRef = useRef(false);
  const tilesVisibleRef = useRef(false);
  const globeZoomRef = useRef(initialUrlLoc ? resolveLandingCamera(initialUrlLoc).zoom : 2.05);
  const starfieldSyncRef = useRef(null);
  const hasWeatherRef = useRef(false);
  const weatherByKeyRef = useRef({});
  const radarMetaRef = useRef(null);
  const radarVisibleRef = useRef(false);
  const appModeRef = useRef(appMode);

  const isSatelliteMode = appMode === 'satellite';
  const activeLocationKey = getWeatherStoreKey(activeLocation?.lat, activeLocation?.lon);

  useEffect(() => {
    appModeRef.current = appMode;
  }, [appMode]);

  useEffect(() => {
    hasWeatherRef.current = Boolean(weather);
    tilesMountedRef.current = tilesMounted;
    tilesVisibleRef.current = tilesVisible;
  }, [weather, tilesMounted, tilesVisible]);

  useEffect(() => {
    weatherByKeyRef.current = weatherByKey;
  }, [weatherByKey]);

  useEffect(() => {
    radarMetaRef.current = radarMeta;
  }, [radarMeta]);

  useEffect(() => {
    radarVisibleRef.current = radarVisible;
  }, [radarVisible]);

  const handleRegisterStarfieldSync = useCallback((fn) => {
    starfieldSyncRef.current = fn;
  }, []);

  const handleGlobeZoom = useCallback((z) => {
    globeZoomRef.current = z;
    starfieldSyncRef.current?.(z);
  }, []);

  const handleOpenExplainer = useCallback((key, anchorEl = null) => {
    if (!key) {
      setExplainerState(null);
      return;
    }
    setExplainerState((prev) =>
      prev?.key === key
        ? null
        : {
            key,
            anchorEl: anchorEl || null,
          }
    );
  }, []);

  const mergeSummariesIntoStore = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    setWeatherByKey((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const fav of items) {
        const key = getWeatherStoreKey(fav?.lat, fav?.lon);
        const s = fav?.summary;
        if (!key || !s || s.temp === null || s.temp === undefined) continue;
        const existing = next[key];
        const prevCur = existing?.current || {};
        if (
          prevCur.temp === s.temp &&
          prevCur.condition_slug === s.condition_slug &&
          (prevCur.condition || prevCur.weather_label) === (s.condition || s.weather_label) &&
          prevCur.timezone === s.timezone
        ) {
          continue;
        }
        next[key] = {
          ...(existing || {}),
          fetched_at: s.fetched_at || existing?.fetched_at || null,
          current: {
            ...prevCur,
            temp: s.temp,
            feels_like: s.feels_like ?? prevCur.feels_like,
            weather_code: s.weather_code ?? prevCur.weather_code,
            condition: s.condition || s.weather_label || prevCur.condition,
            weather_label: s.weather_label || s.condition || prevCur.weather_label,
            condition_slug: s.condition_slug || prevCur.condition_slug,
            is_day: s.is_day ?? prevCur.is_day,
            timezone: s.timezone || prevCur.timezone,
            source: s.source || prevCur.source,
          },
        };
        changed = true;
      }
      return changed ? next : prev;
    });
  }, []);

  const fetchFavoritesSummary = useCallback(async () => {
    if (favoritesAbortRef.current) {
      favoritesAbortRef.current.abort();
    }
    const controller = new AbortController();
    favoritesAbortRef.current = controller;

    try {
      const data = await fetchJsonWithResilience(apiUrl('/api/favorites/summary'), {
        signal: controller.signal,
        timeoutMs: WEATHER_FETCH_TIMEOUT_MS,
        retryDelays: [700],
      });
      if (!controller.signal.aborted) {
        const normalized = Array.isArray(data) ? data.map(normalizeTargetLocation).filter(Boolean) : [];
        setFavorites(normalized);
        mergeSummariesIntoStore(normalized);
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted) {
        console.warn('Favorites summary failed:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingFavorites(false);
      }
    }
  }, [mergeSummariesIntoStore]);

  useEffect(() => {
    fetchFavoritesSummary();
    return () => {
      if (favoritesAbortRef.current) {
        favoritesAbortRef.current.abort();
      }
    };
  }, [fetchFavoritesSummary]);

  const stopRadarRequests = useCallback(() => {
    radarTokenRef.current += 1;
    if (radarAbortRef.current) {
      radarAbortRef.current.abort();
      radarAbortRef.current = null;
    }
  }, []);

  const disableRadarCleanly = useCallback(() => {
    stopRadarRequests();
    setRadarVisible(false);
    earthRef.current?.clearRadarLayers?.();
  }, [stopRadarRequests]);

  const loadRadarMeta = useCallback(
    async ({ snapToLive = false } = {}) => {
      stopRadarRequests();
      const token = radarTokenRef.current;
      const controller = new AbortController();
      radarAbortRef.current = controller;

      try {
        const res = await fetch(apiUrl('/api/radar'), { signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (
          !controller.signal.aborted &&
          radarTokenRef.current === token &&
          appModeRef.current === 'satellite' &&
          data?.host &&
          Array.isArray(data.frames) &&
          data.frames.length > 0
        ) {
          setRadarMeta(data);
          if (snapToLive) {
            setRadarFrameIndex(data.frames.length - 1);
          } else {
            setRadarFrameIndex((prev) => Math.min(prev, data.frames.length - 1));
          }
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          console.warn('Radar metadata unavailable:', err.message);
        }
      } finally {
        if (radarAbortRef.current === controller) {
          radarAbortRef.current = null;
        }
      }
    },
    [stopRadarRequests]
  );

  // Guaranteed cleanup whenever leaving Satellite mode (or switching cities): clears View Weather Here + abort + Marker/Popup DOM
  useEffect(() => {
    if (!isSatelliteMode) {
      if (reverseAbortRef.current) {
        reverseAbortRef.current.abort();
        reverseAbortRef.current = null;
      }
      setInspectPopup(null);
      earthRef.current?.clearInspectOverlay?.();
    }
  }, [isSatelliteMode, activeLocationKey]);

  // Guaranteed cleanup whenever leaving Satellite mode: turns Radar OFF, aborts RainViewer requests, removes MapLibre radar layer & source
  useEffect(() => {
    if (!isSatelliteMode) {
      radarTokenRef.current += 1;
      if (radarAbortRef.current) {
        radarAbortRef.current.abort();
        radarAbortRef.current = null;
      }
      setRadarVisible(false);
      earthRef.current?.clearRadarLayers?.();
    }
  }, [isSatelliteMode]);

  // Refresh RainViewer metadata every 5m ONLY while actively in Satellite mode
  useEffect(() => {
    if (!isSatelliteMode) return undefined;
    loadRadarMeta({ snapToLive: !radarVisibleRef.current });
    const timer = setInterval(() => {
      loadRadarMeta({ snapToLive: !radarVisibleRef.current });
    }, RADAR_META_REFRESH_MS);
    return () => {
      clearInterval(timer);
      stopRadarRequests();
    };
  }, [isSatelliteMode, loadRadarMeta, stopRadarRequests]);

  const handleToggleRadar = useCallback(
    (forceState = undefined) => {
      if (appModeRef.current !== 'satellite') {
        disableRadarCleanly();
        return;
      }
      const next = typeof forceState === 'boolean' ? forceState : !radarVisibleRef.current;
      if (!next) {
        disableRadarCleanly();
        return;
      }
      setRadarVisible(true);
      const frames = radarMetaRef.current?.frames;
      if (Array.isArray(frames) && frames.length > 0) {
        setRadarFrameIndex(frames.length - 1);
      }
      loadRadarMeta({ snapToLive: true });
    },
    [disableRadarCleanly, loadRadarMeta]
  );

  const syncActiveFavoriteSummary = useCallback((loc, data) => {
    if (!loc || !data?.current) return;
    const liveTemp = data.current.temp;
    if (liveTemp === undefined || liveTemp === null || !Number.isFinite(Number(liveTemp))) return;
    const liveKey = getWeatherStoreKey(loc.lat, loc.lon);

    setWeatherByKey((prev) => ({
      ...prev,
      [liveKey]: data,
    }));

    setFavorites((prev) => {
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      let changed = false;
      const liveCond = data.current.condition ?? data.current.weather_label;
      const next = prev.map((fav) => {
        const favKey = getWeatherStoreKey(fav.lat, fav.lon);
        const isMatch =
          (loc.id && fav.id && fav.id === loc.id) ||
          (liveKey && favKey === liveKey) ||
          ((fav.name || '').trim().toLowerCase() === (loc.name || '').trim().toLowerCase() &&
            Math.abs(Number(fav.lat) - Number(loc.lat)) < 0.002 &&
            Math.abs(Number(fav.lon) - Number(loc.lon)) < 0.002);
        if (!isMatch) return fav;
        if (
          fav.summary?.temp === liveTemp &&
          (!liveCond || fav.summary?.weather_label === liveCond) &&
          fav.summary?.condition_slug === (data.current.condition_slug ?? fav.summary?.condition_slug)
        ) {
          return fav;
        }
        changed = true;
        return {
          ...fav,
          summary: {
            ...(fav.summary || {}),
            temp: liveTemp,
            feels_like: data.current.feels_like ?? fav.summary?.feels_like,
            condition_slug: data.current.condition_slug ?? fav.summary?.condition_slug,
            condition: liveCond ?? fav.summary?.condition,
            weather_label: liveCond ?? fav.summary?.weather_label,
            is_day: data.current.is_day ?? fav.summary?.is_day,
            timezone: data.current.timezone ?? fav.summary?.timezone,
            fetched_at: data.fetched_at ?? fav.summary?.fetched_at,
          },
        };
      });
      return changed ? next : prev;
    });
  }, []);

  const fetchLocationWeather = useCallback(
    async (loc, { force = false, silent = false } = {}) => {
      if (!loc) return;
      if (weatherAbortRef.current) {
        weatherAbortRef.current.abort();
      }
      const controller = new AbortController();
      weatherAbortRef.current = controller;
      const reqId = ++weatherRequestIdRef.current;
      const isCancelled = () => controller.signal.aborted || reqId !== weatherRequestIdRef.current;

      const preserveExistingWeather = Boolean(silent && hasWeatherRef.current);
      if (preserveExistingWeather) {
        setIsRefreshing(true);
      } else {
        setIsFetchingWeather(true);
        setErrorMsg(null);
      }

      try {
        const tzParam =
          loc.timezone && loc.timezone !== 'auto'
            ? `&timezone=${encodeURIComponent(loc.timezone)}`
            : '';
        const forceParam = force ? '&force=true' : '';
        const data = await fetchJsonWithResilience(
          apiUrl(`/api/weather?lat=${loc.lat}&lon=${loc.lon}${tzParam}${forceParam}`),
          {
            signal: controller.signal,
            timeoutMs: WEATHER_FETCH_TIMEOUT_MS,
            retryDelays: WEATHER_RETRY_DELAYS_MS,
          }
        );
        if (!isCancelled()) {
          setWeather(data);
          syncActiveFavoriteSummary(loc, data);
          setErrorMsg(null);
          lastFetchedMsRef.current = Date.now();
        }
      } catch (err) {
        if (isCancelled() || err?.name === 'AbortError') {
          return;
        }
        if (preserveExistingWeather) {
          console.warn('Background weather refresh failed, keeping existing weather data:', err);
        } else {
          console.error('Weather fetch error:', err);
          setErrorMsg('Unable to load live weather right now.');
        }
      } finally {
        if (!isCancelled()) {
          setIsFetchingWeather(false);
          setIsRefreshing(false);
        }
      }
    },
    [syncActiveFavoriteSummary]
  );

  const clearTileTransitionTimers = useCallback(() => {
    if (exitTilesTimerRef.current) {
      clearTimeout(exitTilesTimerRef.current);
      exitTilesTimerRef.current = null;
    }
    if (enterRaf1Ref.current !== null) {
      cancelAnimationFrame(enterRaf1Ref.current);
      enterRaf1Ref.current = null;
    }
    if (enterRaf2Ref.current !== null) {
      cancelAnimationFrame(enterRaf2Ref.current);
      enterRaf2Ref.current = null;
    }
  }, []);

  const exitTilesThen = useCallback(
    (callback) => {
      clearTileTransitionTimers();

      if (!tilesMountedRef.current || !tilesVisibleRef.current) {
        setIsExitingTiles(false);
        setTilesVisible(false);
        setTilesMounted(false);
        callback();
        return;
      }

      setIsExitingTiles(true);
      setTilesVisible(false);
      exitTilesTimerRef.current = setTimeout(() => {
        exitTilesTimerRef.current = null;
        setIsExitingTiles(false);
        setTilesMounted(false);
        callback();
      }, 280);
    },
    [clearTileTransitionTimers]
  );

  const hasWeatherOrSettledError = Boolean(weather) || (Boolean(errorMsg) && !isFetchingWeather);

  useEffect(() => {
    if (appMode === 'dashboard' && !isCameraDiving && hasWeatherOrSettledError) {
      if (exitTilesTimerRef.current) return;
      setIsExitingTiles(false);
      setTilesMounted(true);
      if (!tilesVisibleRef.current) {
        if (enterRaf1Ref.current !== null) cancelAnimationFrame(enterRaf1Ref.current);
        if (enterRaf2Ref.current !== null) cancelAnimationFrame(enterRaf2Ref.current);
        enterRaf1Ref.current = requestAnimationFrame(() => {
          enterRaf1Ref.current = null;
          enterRaf2Ref.current = requestAnimationFrame(() => {
            enterRaf2Ref.current = null;
            setTilesVisible(true);
          });
        });
      }
    } else if (appMode !== 'dashboard' || isCameraDiving) {
      if (enterRaf1Ref.current !== null) {
        cancelAnimationFrame(enterRaf1Ref.current);
        enterRaf1Ref.current = null;
      }
      if (enterRaf2Ref.current !== null) {
        cancelAnimationFrame(enterRaf2Ref.current);
        enterRaf2Ref.current = null;
      }
      if (!exitTilesTimerRef.current) {
        setIsExitingTiles(false);
        setTilesVisible(false);
        setTilesMounted(false);
      }
    }
  }, [appMode, isCameraDiving, hasWeatherOrSettledError]);

  useEffect(() => {
    if (initialUrlLoc) {
      fetchLocationWeather(initialUrlLoc);
    }
    return () => {
      clearTileTransitionTimers();
      if (diveTimerRef.current) clearTimeout(diveTimerRef.current);
      if (weatherAbortRef.current) weatherAbortRef.current.abort();
      if (favoritesAbortRef.current) favoritesAbortRef.current.abort();
      if (reverseAbortRef.current) reverseAbortRef.current.abort();
      if (radarAbortRef.current) radarAbortRef.current.abort();
    };
  }, [initialUrlLoc, fetchLocationWeather, clearTileTransitionTimers]);

  // Auto-refresh active location weather every 5 minutes + on tab refocus if >3m stale
  useEffect(() => {
    if (appMode === 'home' || !activeLocation || (appMode === 'satellite' && satelliteOrigin === 'home')) {
      return;
    }

    const timer = setInterval(() => {
      if (!document.hidden) {
        fetchLocationWeather(activeLocation, { force: true, silent: true });
      }
    }, AUTO_REFRESH_MS);

    const handleFocusOrVisible = () => {
      if (document.hidden) return;
      if (Date.now() - lastFetchedMsRef.current > STALE_FOCUS_MS) {
        fetchLocationWeather(activeLocation, { force: true, silent: true });
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [appMode, satelliteOrigin, activeLocation, fetchLocationWeather]);

  const dismissInspectPopup = useCallback(() => {
    if (reverseAbortRef.current) {
      reverseAbortRef.current.abort();
      reverseAbortRef.current = null;
    }
    setInspectPopup(null);
    earthRef.current?.clearInspectOverlay?.();
  }, []);

  const handleFlightComplete = useCallback((flightType) => {
    if (flightType === 'city') {
      if (diveTimerRef.current) {
        clearTimeout(diveTimerRef.current);
        diveTimerRef.current = null;
      }
      setIsCameraDiving(false);
    }
  }, []);

  // Distance-adaptive cinematic parabolic dive + pinpoint exact coordinates
  const handleSelectLocation = useCallback(
    (loc) => {
      const pinpointLoc = normalizeTargetLocation(loc);
      if (!pinpointLoc) return;
      const exactLat = pinpointLoc.lat;
      const exactLon = pinpointLoc.lon;
      const locStoreKey = getWeatherStoreKey(exactLat, exactLon);

      // Immediately close any floating UI overlays, popovers, inspect markers, or radar layers
      dismissInspectPopup();
      disableRadarCleanly();
      setExplainerState(null);

      const sameLocation =
        appMode === 'dashboard' &&
        activeLocation &&
        satelliteOrigin !== 'home' &&
        Math.abs(Number(activeLocation.lat) - exactLat) < 0.00001 &&
        Math.abs(Number(activeLocation.lon) - exactLon) < 0.00001;

      if (sameLocation) {
        if (diveTimerRef.current) {
          clearTimeout(diveTimerRef.current);
          diveTimerRef.current = null;
        }
        setIsCameraDiving(false);
        setAppMode('dashboard');
        fetchLocationWeather(pinpointLoc, { silent: hasWeatherRef.current });
        return;
      }

      weatherRequestIdRef.current += 1;
      if (weatherAbortRef.current) {
        weatherAbortRef.current.abort();
        weatherAbortRef.current = null;
      }

      const isFromHome = appMode === 'home';
      const currentCamCenter = !isFromHome ? earthRef.current?.getCenter?.() : null;
      const fromCenter = isFromHome
        ? null
        : currentCamCenter
        ? { lat: currentCamCenter.lat, lon: currentCamCenter.lng }
        : lastDashboardLoc;

      const profile = computeFlightProfile(
        fromCenter,
        { lat: exactLat, lon: exactLon },
        isFromHome
      );

      const cachedFullPayload = weatherByKeyRef.current[locStoreKey];
      const hasFullCachedPayload = Boolean(cachedFullPayload?.hourly?.length);

      exitTilesThen(() => {
        if (diveTimerRef.current) {
          clearTimeout(diveTimerRef.current);
          diveTimerRef.current = null;
        }
        dismissInspectPopup();
        disableRadarCleanly();
        setActiveLocation(pinpointLoc);
        setLastDashboardLoc(pinpointLoc);
        setSatelliteOrigin(null);
        setLabelsVisible(true);
        syncUrlToLocation(pinpointLoc);

        if (hasFullCachedPayload) {
          setWeather(cachedFullPayload);
          setIsFetchingWeather(false);
          setIsRefreshing(true);
        } else {
          // Only clear old city's numbers when target has zero full cached data so wrong temp isn't shown
          setWeather(null);
          setIsFetchingWeather(true);
          setIsRefreshing(false);
        }

        setErrorMsg(null);
        setFlightDuration(profile.duration);
        setFlightCurve(profile.curve);
        setFlightDistKm(profile.distKm ?? null);
        setAppMode('dashboard');
        setIsCameraDiving(true);
        setFlightNonce((n) => n + 1);
        fetchLocationWeather(pinpointLoc, { silent: hasFullCachedPayload });

        // Generous safety fallback beyond flight duration so EarthEngine onFlightComplete drives settle cleanly
        diveTimerRef.current = setTimeout(() => {
          diveTimerRef.current = null;
          setIsCameraDiving(false);
        }, profile.duration + 260);
      });
    },
    [
      appMode,
      satelliteOrigin,
      activeLocation,
      lastDashboardLoc,
      dismissInspectPopup,
      disableRadarCleanly,
      fetchLocationWeather,
      exitTilesThen,
    ]
  );

  // Returning Home cleanly resets overlays, aborts radar/reverse requests, and glides globe smoothly back
  const handleGoHome = useCallback(
    (fromSatellite = false) => {
      dismissInspectPopup();
      disableRadarCleanly();
      setExplainerState(null);
      weatherRequestIdRef.current += 1;
      if (weatherAbortRef.current) {
        weatherAbortRef.current.abort();
        weatherAbortRef.current = null;
      }

      setHomeRevealDelaySec(fromSatellite ? 0.28 : 0.05);

      exitTilesThen(() => {
        if (diveTimerRef.current) {
          clearTimeout(diveTimerRef.current);
          diveTimerRef.current = null;
        }
        if (weatherAbortRef.current) {
          weatherAbortRef.current.abort();
        }
        dismissInspectPopup();
        disableRadarCleanly();
        if (typeof window !== 'undefined') {
          try {
            window.history.replaceState(null, '', '/');
          } catch {
            // Ignore history state restrictions
          }
        }
        setActiveLocation(null);
        setWeather(null);
        setErrorMsg(null);
        setIsFetchingWeather(false);
        setIsRefreshing(false);
        setSatelliteOrigin(null);
        setLabelsVisible(true);
        setIsCameraDiving(false);
        setAppMode('home');
        fetchFavoritesSummary();
      });
    },
    [exitTilesThen, dismissInspectPopup, disableRadarCleanly, fetchFavoritesSummary]
  );

  const handleEnterHomeSatellite = useCallback(() => {
    clearTileTransitionTimers();
    if (diveTimerRef.current) {
      clearTimeout(diveTimerRef.current);
      diveTimerRef.current = null;
    }
    dismissInspectPopup();
    disableRadarCleanly();
    setExplainerState(null);
    setIsCameraDiving(false);
    setSatelliteOrigin('home');
    setLabelsVisible(true);
    setAppMode('satellite');
  }, [clearTileTransitionTimers, dismissInspectPopup, disableRadarCleanly]);

  const handleEnterDashboardSatellite = useCallback(() => {
    dismissInspectPopup();
    disableRadarCleanly();
    setExplainerState(null);
    exitTilesThen(() => {
      if (diveTimerRef.current) {
        clearTimeout(diveTimerRef.current);
        diveTimerRef.current = null;
      }
      dismissInspectPopup();
      setIsCameraDiving(false);
      setSatelliteOrigin('dashboard');
      setAppMode('satellite');
    });
  }, [exitTilesThen, dismissInspectPopup, disableRadarCleanly]);

  const handleExitSatellite = useCallback(() => {
    clearTileTransitionTimers();
    if (diveTimerRef.current) {
      clearTimeout(diveTimerRef.current);
      diveTimerRef.current = null;
    }
    dismissInspectPopup();
    disableRadarCleanly();
    setExplainerState(null);
    setIsCameraDiving(false);
    const target = satelliteOrigin === 'home' ? 'home' : 'dashboard';
    if (target === 'home') {
      handleGoHome(true);
    } else {
      setSatelliteOrigin(null);
      setAppMode('dashboard');
    }
  }, [clearTileTransitionTimers, satelliteOrigin, dismissInspectPopup, disableRadarCleanly, handleGoHome]);

  const handleInspectPoint = useCallback(async ({ lat, lon, x, y }) => {
    if (appModeRef.current !== 'satellite') return;
    if (reverseAbortRef.current) {
      reverseAbortRef.current.abort();
    }
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    const cardW = 276;
    const cardH = 152;
    const clampedX =
      typeof window !== 'undefined'
        ? Math.min(Math.max(x - cardW / 2, 16), window.innerWidth - cardW - 16)
        : x;
    const clampedY =
      typeof window !== 'undefined'
        ? Math.min(Math.max(y - cardH - 18, 76), window.innerHeight - cardH - 96)
        : y;

    setInspectPopup({
      lat,
      lon,
      left: clampedX,
      top: clampedY,
      loading: true,
      place: null,
    });

    try {
      const res = await fetch(apiUrl(`/api/reverse?lat=${lat}&lon=${lon}`), {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('Reverse lookup failed');
      const place = await res.json();
      if (!controller.signal.aborted && appModeRef.current === 'satellite') {
        setInspectPopup((prev) => (prev ? { ...prev, loading: false, place } : null));
      }
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted || appModeRef.current !== 'satellite') return;
      setInspectPopup((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              place: {
                id: `spot-${lat.toFixed(3)}-${lon.toFixed(3)}`,
                name: 'Ocean / Remote Area',
                subtitle: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`,
                country: '',
                lat,
                lon,
                timezone: 'auto',
              },
            }
          : null
      );
    } finally {
      if (reverseAbortRef.current === controller) {
        reverseAbortRef.current = null;
      }
    }
  }, []);

  const handleInspectConfirm = useCallback(() => {
    if (!inspectPopup || appModeRef.current !== 'satellite') return;
    const exactLat = Number(inspectPopup.lat);
    const exactLon = Number(inspectPopup.lon);
    const basePlace = inspectPopup.place;
    const pinpointPlace = {
      id: basePlace?.id || `spot-${exactLat.toFixed(6)}-${exactLon.toFixed(6)}`,
      name: basePlace?.name || 'Ocean / Remote Area',
      type: basePlace?.type && basePlace.type !== 'City' ? basePlace.type : 'Coordinates',
      placeType: basePlace?.placeType || 'coordinate',
      categoryLabel: basePlace?.categoryLabel || 'Coordinates',
      targetZoom: Number.isFinite(Number(basePlace?.targetZoom)) ? Number(basePlace.targetZoom) : 16.0,
      targetPitch: Number.isFinite(Number(basePlace?.targetPitch)) ? Number(basePlace.targetPitch) : 52,
      subtitle: basePlace?.subtitle || `${exactLat.toFixed(5)}°, ${exactLon.toFixed(5)}°`,
      district: basePlace?.district || null,
      state: basePlace?.state || null,
      country: basePlace?.country || '',
      country_code: basePlace?.country_code || '',
      lat: exactLat,
      lon: exactLon,
      timezone: basePlace?.timezone || 'auto',
    };
    // Clear inspect overlay, remove MapLibre marker/popup & radar layers, and exit Satellite mode first
    dismissInspectPopup();
    disableRadarCleanly();
    setSatelliteOrigin(null);
    setAppMode('dashboard');
    handleSelectLocation(pinpointPlace);
  }, [inspectPopup, dismissInspectPopup, disableRadarCleanly, handleSelectLocation]);

  const handleLocateMe = useCallback(() => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        try {
          const res = await fetch(apiUrl(`/api/reverse?lat=${lat}&lon=${lon}`), {
            signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(5000) : undefined,
          });
          if (res.ok) {
            const rev = await res.json();
            handleSelectLocation({
              ...rev,
              lat,
              lon,
              type: 'Coordinates',
              timezone: 'auto',
            });
            return;
          }
        } catch (err) {
          console.warn('Reverse geocode failed:', err);
        }
        handleSelectLocation({
          id: `gps-${lat.toFixed(5)}-${lon.toFixed(5)}`,
          name: 'My Location',
          type: 'Coordinates',
          subtitle: `${lat.toFixed(5)}°, ${lon.toFixed(5)}°`,
          lat,
          lon,
          timezone: 'auto',
        });
      },
      (err) => {
        console.warn('GPS error:', err.message);
        alert('Could not access your location.');
      },
      { timeout: 7000 }
    );
  }, [handleSelectLocation]);

  const savedFavoriteMatch = useMemo(() => {
    if (!activeLocation) return null;
    return favorites.find(
      (f) =>
        (activeLocation.id && f.id === activeLocation.id) ||
        ((f.name || '').trim().toLowerCase() === (activeLocation.name || '').trim().toLowerCase() &&
          Math.abs(Number(f.lat) - Number(activeLocation.lat)) < 0.002 &&
          Math.abs(Number(f.lon) - Number(activeLocation.lon)) < 0.002)
    );
  }, [favorites, activeLocation]);

  const handleToggleFavorite = useCallback(async () => {
    if (!activeLocation) return;
    if (savedFavoriteMatch) {
      try {
        const res = await fetch(
          apiUrl(`/api/favorites/${encodeURIComponent(savedFavoriteMatch.id)}`),
          {
            method: 'DELETE',
          }
        );
        if (res.ok) {
          setFavorites((prev) => prev.filter((item) => item.id !== savedFavoriteMatch.id));
        }
      } catch (err) {
        console.error('Failed removing favorite:', err);
      }
      return;
    }

    try {
      const payload = {
        id: activeLocation.id,
        name: activeLocation.name,
        type: activeLocation.type || 'City',
        placeType: activeLocation.placeType || null,
        categoryLabel: activeLocation.categoryLabel || activeLocation.type || null,
        targetZoom: activeLocation.targetZoom ?? null,
        targetPitch: activeLocation.targetPitch ?? null,
        extent: activeLocation.extent ?? null,
        source: activeLocation.source ?? null,
        fullAddress: activeLocation.fullAddress ?? null,
        subtitle: activeLocation.subtitle || activeLocation.country || '',
        district: activeLocation.district || null,
        state: activeLocation.state || null,
        country: activeLocation.country || '',
        country_code: activeLocation.country_code || '',
        lat: activeLocation.lat,
        lon: activeLocation.lon,
        timezone: weather?.current?.timezone || activeLocation.timezone || 'auto',
      };
      const res = await fetch(apiUrl('/api/favorites'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        await fetchFavoritesSummary();
      }
    } catch (err) {
      console.error('Failed saving favorite:', err);
    }
  }, [savedFavoriteMatch, activeLocation, weather, fetchFavoritesSummary]);

  const handleRemoveFavorite = useCallback(async (id) => {
    setFavorites((prev) => prev.filter((item) => item.id !== id));
    try {
      await fetch(apiUrl(`/api/favorites/${encodeURIComponent(id)}`), {
        method: 'DELETE',
      });
    } catch (err) {
      console.error('Remove favorite failed:', err);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (explainerState) return;

      if (e.key === 'Escape') {
        if (inspectPopup) {
          dismissInspectPopup();
        } else if (radarVisible && appMode === 'satellite') {
          disableRadarCleanly();
        } else if (appMode === 'satellite') {
          handleExitSatellite();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appMode, radarVisible, explainerState, inspectPopup, dismissInspectPopup, disableRadarCleanly, handleExitSatellite]);

  const effectiveLoc = activeLocation || lastDashboardLoc;
  const effectiveLocKey = getWeatherStoreKey(effectiveLoc?.lat, effectiveLoc?.lon);
  const storeWeatherForActive = effectiveLocKey ? weatherByKey[effectiveLocKey] : null;
  const syncedTempRaw =
    weather?.current?.temp ?? storeWeatherForActive?.current?.temp;

  const handleRefreshWeather = useCallback(() => {
    fetchLocationWeather(effectiveLoc, { force: true, silent: true });
  }, [effectiveLoc, fetchLocationWeather]);

  const handleRetryWeather = useCallback(() => {
    fetchLocationWeather(effectiveLoc, { force: true, silent: hasWeatherRef.current });
  }, [effectiveLoc, fetchLocationWeather]);

  const currentTempDisplay = syncedTempRaw !== undefined && syncedTempRaw !== null ? formatTemp(syncedTempRaw, unit) : '--';
  const showDashboardVeil = appMode === 'dashboard' && !isCameraDiving && tilesVisible && !isExitingTiles;
  const headerTileClassName = isExitingTiles
    ? 'weather-tile weather-tile--exiting'
    : tilesVisible
    ? 'weather-tile weather-tile--visible'
    : 'weather-tile';
  const headerTileStyle = /** @type {import('react').CSSProperties} */ ({ '--tile-delay': '0ms' });

  const radarFrames = useMemo(
    () => (Array.isArray(radarMeta?.frames) ? radarMeta.frames : []),
    [radarMeta]
  );
  const safeRadarIdx =
    radarFrames.length > 0 ? Math.min(Math.max(radarFrameIndex, 0), radarFrames.length - 1) : 0;
  const activeRadarFrame = radarFrames[safeRadarIdx] || null;
  const activeRadarTileUrl =
    radarMeta?.host && activeRadarFrame?.path
      ? `${radarMeta.host}${activeRadarFrame.path}/512/{z}/{x}/{y}/2/1_1.png`
      : null;
  const isLiveRadarFrame = radarFrames.length > 0 && safeRadarIdx === radarFrames.length - 1;
  const stepsBack = radarFrames.length > 0 ? radarFrames.length - 1 - safeRadarIdx : 0;

  const radarDisplayTz =
    satelliteOrigin === 'dashboard' || activeLocation
      ? weather?.current?.timezone || effectiveLoc?.timezone
      : undefined;
  const radarActiveLabel = activeRadarFrame?.time
    ? formatTimezoneTimestamp(new Date(activeRadarFrame.time * 1000), radarDisplayTz)
    : '--:--';

  const inspectSubLabel = inspectPopup
    ? inspectPopup.place
      ? formatRegionSubtitle(inspectPopup.place, 3)
      : Number.isFinite(Number(inspectPopup.lat)) && Number.isFinite(Number(inspectPopup.lon))
      ? `${Number(inspectPopup.lat).toFixed(4)}°, ${Number(inspectPopup.lon).toFixed(4)}°`
      : ''
    : '';

  const renderUnitToggle = (tileClass = '', tileStyleObj = undefined) => (
    <div style={tileStyleObj} className={`p-0.5 rounded-full flex items-center h-11 md:h-10 ${SAT_GLASS_PILL} ${tileClass}`}>
      {['C', 'F'].map((u) => {
        const active = unit === u;
        return (
          <button
            key={u}
            type="button"
            onClick={() => setUnit(u)}
            className={`relative px-3 h-10 md:h-9 text-xs font-medium rounded-full transition-colors ${
              active ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            {active && (
              <motion.span
                layoutId="atmos-unit-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 rounded-full bg-white/[0.18]"
              />
            )}
            <span className="relative z-[1]">°{u}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="relative min-h-[100dvh] overflow-x-clip bg-[#000000] text-white selection:bg-white/15 selection:text-white">
      <LayoutGroup>
        {/* 1. z-0: ASMR Real-Physics Deep Space Starfield */}
        <StarfieldCanvas
          zoomRef={globeZoomRef}
          onRegisterZoomSync={handleRegisterStarfieldSync}
        />

        {/* 2. z-[1]: Permanent Background 4K Day/Night Earth */}
        <EarthEngine
          ref={earthRef}
          initialLocation={initialUrlLoc}
          mode={appMode}
          isDiving={isCameraDiving}
          lat={effectiveLoc.lat}
          lon={effectiveLoc.lon}
          locationType={effectiveLoc.type || 'City'}
          placeType={effectiveLoc.placeType || null}
          targetZoom={effectiveLoc.targetZoom ?? null}
          targetPitch={effectiveLoc.targetPitch ?? null}
          isDay={weather?.current?.is_day ?? null}
          flightNonce={flightNonce}
          flightDuration={flightDuration}
          flightCurve={flightCurve}
          flightDistKm={flightDistKm}
          radarVisible={isSatelliteMode && radarVisible}
          radarTileUrl={isSatelliteMode && radarVisible ? activeRadarTileUrl : null}
          labelsVisible={labelsVisible}
          buildingsVisible={buildingsVisible}
          orbitActive={appMode === 'dashboard' && !isCameraDiving && tilesVisible && !isExitingTiles}
          inspectPoint={isSatelliteMode && inspectPopup ? { lat: inspectPopup.lat, lon: inspectPopup.lon } : null}
          onZoomChange={handleGlobeZoom}
          onInspectPoint={handleInspectPoint}
          onSatelliteInteract={dismissInspectPopup}
          onFlightComplete={handleFlightComplete}
        />

        {/* 3. z-[5]: Live Full-Spectrum Weather Canvas */}
        <WeatherElementsCanvas
          weather={weather}
          isDiving={isCameraDiving}
          active={appMode === 'dashboard' && !isCameraDiving && tilesVisible && !isExitingTiles && Boolean(weather)}
        />

        {/* 4. z-10: Whisper-Light Top/Bottom Vignette */}
        <div
          className={`fixed inset-0 z-10 pointer-events-none transition-opacity duration-500 bg-gradient-to-b from-black/[0.18] via-transparent to-black/[0.18] ${
            showDashboardVeil ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* 4.5. z-40: Unified Adaptive Header */}
        {appMode !== 'satellite' && (
          <header
            key="weather-header"
            className="relative z-40 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 md:px-10 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-5 pointer-events-none"
          >
            {appMode === 'home' ? (
              <div className="min-h-11 flex items-center justify-between gap-3">
                <AtmosLogo showBack={false} />
                <div className="pointer-events-auto">
                  {renderUnitToggle()}
                </div>
              </div>
            ) : (
              <div className="min-h-11 grid grid-cols-[auto_1fr] md:grid-cols-[1fr_minmax(320px,500px)_1fr] items-center gap-2.5 sm:gap-3">
                <div className="col-start-1 row-start-1 justify-self-start">
                  <AtmosLogo showBack onClick={() => handleGoHome(false)} />
                </div>

                {!isCameraDiving && tilesMounted && (
                  <div className="col-span-2 row-start-2 md:col-span-1 md:col-start-2 md:row-start-1 justify-self-center w-full pointer-events-auto">
                    <LocationSearch
                      variant="compact"
                      className="w-full max-w-none"
                      onSelectLocation={handleSelectLocation}
                      onLocateMe={handleLocateMe}
                      placeholder="Search another city or landmark..."
                      tileClassName={headerTileClassName}
                      tileStyle={headerTileStyle}
                    />
                  </div>
                )}

                {!isCameraDiving && tilesMounted && (
                  <div className="col-start-2 row-start-1 md:col-start-3 md:row-start-1 justify-self-end flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
                    <button
                      type="button"
                      onClick={handleToggleFavorite}
                      title={savedFavoriteMatch ? 'Saved to Favorites' : 'Save Location'}
                      aria-label={savedFavoriteMatch ? 'Remove from Favorites' : 'Save to Favorites'}
                      style={headerTileStyle}
                      className={`h-11 w-11 md:h-10 md:w-10 rounded-full flex items-center justify-center active:scale-[0.9] ${SAT_GLASS_PILL} ${
                        savedFavoriteMatch
                          ? 'border-amber-300/45 text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                          : 'text-white/75 hover:text-white'
                      } ${headerTileClassName}`}
                    >
                      <motion.span
                        whileTap={{ scale: 0.84 }}
                        transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                        className="inline-flex items-center justify-center"
                      >
                        <Star
                          className={`w-4 h-4 transition-[color,transform] duration-200 ${
                            savedFavoriteMatch
                              ? 'fill-amber-300 text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.65)]'
                              : ''
                          }`}
                        />
                      </motion.span>
                    </button>

                    <button
                      type="button"
                      onClick={handleEnterDashboardSatellite}
                      title="Satellite View"
                      aria-label="Enter Satellite View"
                      style={headerTileStyle}
                      className={`h-11 md:h-10 min-w-[44px] flex items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-full text-xs font-medium text-white/90 hover:text-white ${SAT_GLASS_PILL} ${headerTileClassName}`}
                    >
                      <Satellite className="w-3.5 h-3.5 text-sky-300" />
                      <span className="hidden sm:inline">Satellite View</span>
                    </button>

                    {renderUnitToggle(headerTileClassName, headerTileStyle)}
                  </div>
                )}
              </div>
            )}
          </header>
        )}

        {/* 5. z-30: Coordinated Smooth Home Crossfade */}
        <AnimatePresence mode="wait">
          {appMode === 'home' && (
            <motion.div
              key="home-view"
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.99 }}
              transition={{ duration: 0.42, delay: homeRevealDelaySec, ease: EASE_OUT }}
              className="relative z-30"
            >
              <HomeView
                favorites={favorites}
                weatherByKey={weatherByKey}
                isLoadingFavorites={isLoadingFavorites}
                unit={unit}
                onSelectLocation={handleSelectLocation}
                onLocateMe={handleLocateMe}
                onRemoveFavorite={handleRemoveFavorite}
                onEnterSatelliteView={handleEnterHomeSatellite}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {appMode === 'dashboard' && isCameraDiving && (
            <motion.div
              key="diving-pill"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
              className="fixed inset-x-0 bottom-8 z-30 flex justify-center pointer-events-none"
            >
              <div
                className={`flex items-center gap-2.5 px-4 py-2 rounded-full text-xs font-medium text-white ${SAT_GLASS_PILL}`}
              >
                <span className="w-2 h-2 rounded-full bg-white/90 shadow-[0_0_8px_rgba(255,255,255,0.85)]" />
                <span className="max-w-[260px] truncate">{effectiveLoc.name}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {appMode === 'dashboard' && !isCameraDiving && tilesMounted && (
          <div key="weather-dashboard" className="relative z-30">
            <LocationDashboard
              key="weather-dashboard"
              location={effectiveLoc}
              favorites={favorites}
              weatherByKey={weatherByKey}
              weather={weather}
              isFetchingWeather={isFetchingWeather}
              isRefreshing={isRefreshing}
              errorMsg={errorMsg}
              unit={unit}
              tilesVisible={tilesVisible}
              isExitingTiles={isExitingTiles}
              onSelectLocation={handleSelectLocation}
              onOpenExplainer={handleOpenExplainer}
              onRefresh={handleRefreshWeather}
              onRetry={handleRetryWeather}
            />
          </div>
        )}

        {/* Satellite Mode Only Overlay Gate (zero nested AnimatePresence traps; instant unmount on exit) */}
        {isSatelliteMode && (
          <div key="satellite-hud" className="fixed inset-0 z-30 pointer-events-none">
            {/* Top-Left Always-Clickable Exit Pill */}
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className={`pointer-events-auto fixed top-[max(1rem,env(safe-area-inset-top))] sm:top-5 left-3.5 sm:left-5 flex items-center gap-2 px-1.5 sm:px-2 py-1 sm:py-1.5 rounded-full max-w-[calc(100vw-138px)] lg:max-w-[calc(100vw-40px)] ${SAT_GLASS_PILL}`}
            >
              <button
                type="button"
                onClick={handleExitSatellite}
                className="flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-3 py-1.5 sm:py-1 rounded-full bg-white/[0.12] hover:bg-white/[0.22] active:scale-[0.97] text-xs font-medium text-white transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{satelliteOrigin === 'home' ? 'Home' : 'Weather'}</span>
              </button>
              <div className="flex items-baseline gap-2 pr-2 text-xs min-w-0">
                {satelliteOrigin === 'home' ? (
                  <span className="font-medium text-white truncate">Satellite Earth</span>
                ) : (
                  <>
                    <span title={effectiveLoc.name} className="font-medium text-white truncate max-w-[140px] sm:max-w-[180px]">
                      {effectiveLoc.name}
                    </span>
                    <span className="text-white/60 tabular-nums shrink-0">
                      {currentTempDisplay}°{unit}
                    </span>
                  </>
                )}
              </div>
            </motion.div>

            {/* Satellite Hint Quote Glass Pill */}
            <div className="fixed inset-x-0 top-[calc(max(1rem,env(safe-area-inset-top))+56px)] lg:top-5 flex justify-center pointer-events-none px-4">
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-medium text-white/80 whitespace-nowrap ${SAT_GLASS_PILL}`}
              >
                <span className="hidden lg:inline">Double-click anywhere on the Earth to inspect</span>
                <span className="lg:hidden">Double-tap Earth to inspect weather</span>
              </motion.div>
            </div>

            {/* Bottom-Center Live-First Minimal Radar HUD + Layer Switcher */}
            <div className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-6 flex justify-center pointer-events-none px-3 sm:px-4">
              <div className="flex flex-col items-center gap-2.5 w-[calc(100vw-24px)] sm:w-full max-w-[460px]">
                <AnimatePresence>
                  {isSatelliteMode && radarVisible && (
                    <motion.div
                      key="radar-live-bar"
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.98 }}
                      transition={{ duration: 0.22, ease: EASE_OUT }}
                      className={`pointer-events-auto w-full rounded-2xl px-3.5 py-2.5 flex flex-col gap-2 ${SAT_GLASS_PILL}`}
                    >
                      {/* Top Row: LIVE/Past Status + Timezone-Aware Timestamp + Manual Past Stepping */}
                      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <div className="flex items-center gap-2 min-w-0">
                          {isLiveRadarFrame ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-300/25 text-emerald-300 text-[10px] font-semibold tracking-wide uppercase shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 atmos-live-pulse" />
                              Live
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setRadarFrameIndex(Math.max(0, radarFrames.length - 1))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/30 text-sky-200 text-[10px] font-semibold tracking-wide uppercase shrink-0 transition-colors"
                              title="Jump back to latest Live radar frame"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-sky-300" />
                              Live ↺
                            </button>
                          )}
                          <span className="text-[11px] font-medium text-white truncate">
                            {isLiveRadarFrame
                              ? radarActiveLabel
                              : `${radarActiveLabel} (−${stepsBack * 10}m)`}
                          </span>
                        </div>

                        {/* Optional Manual Past Stepper */}
                        {radarFrames.length > 1 && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={safeRadarIdx <= 0}
                              onClick={() => setRadarFrameIndex((i) => Math.max(0, i - 1))}
                              title="Step 10 min earlier"
                              aria-label="Step radar frame 10 minutes earlier"
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-30 disabled:pointer-events-none text-[10px] font-medium text-white/85 transition-colors"
                            >
                              <ChevronLeft className="w-3 h-3" />
                              <span>10m</span>
                            </button>
                            <button
                              type="button"
                              disabled={safeRadarIdx >= radarFrames.length - 1}
                              onClick={() => setRadarFrameIndex((i) => Math.min(radarFrames.length - 1, i + 1))}
                              title="Step 10 min forward"
                              aria-label="Step radar frame 10 minutes forward"
                              className="p-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] disabled:opacity-30 disabled:pointer-events-none text-white/85 transition-colors"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Discrete Optional Past Frame Dots (Live at rightmost dot) */}
                      {radarFrames.length > 1 && (
                        <div className="flex items-center gap-1.5 px-0.5">
                          {radarFrames.map((f, idx) => {
                            const active = idx === safeRadarIdx;
                            const isLatest = idx === radarFrames.length - 1;
                            return (
                              <button
                                key={f.time || idx}
                                type="button"
                                onClick={() => setRadarFrameIndex(idx)}
                                aria-label={isLatest ? 'Live frame' : `Past frame ${radarFrames.length - 1 - idx}`}
                                title={
                                  isLatest
                                    ? `Live · ${radarActiveLabel}`
                                    : formatTimezoneTimestamp(new Date(f.time * 1000), radarDisplayTz)
                                }
                                className={`h-1.5 flex-1 rounded-full transition-all duration-200 ${
                                  active
                                    ? isLatest
                                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                                      : 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.75)]'
                                    : 'bg-white/[0.14] hover:bg-white/[0.32]'
                                }`}
                              />
                            );
                          })}
                        </div>
                      )}

                      {/* Compact Legend + Attribution */}
                      <div className="flex items-center justify-between gap-2 text-[10px] text-white/60 border-t border-white/[0.08] pt-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[#88D0F5]" />
                            <span>Light</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[#2B98F0]" />
                            <span>Moderate</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[#FACC15]" />
                            <span>Heavy</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[#EF4444]" />
                            <span>Storm</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[#E2E8F0]" />
                            <span>Snow</span>
                          </div>
                        </div>
                        <span className="text-white/40 shrink-0">RainViewer · Live</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.22, ease: EASE_OUT }}
                  className={`pointer-events-auto flex items-center gap-1 p-1 rounded-full max-w-full overflow-x-auto scrollbar-none ${SAT_GLASS_PILL}`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleRadar(false)}
                    className={`relative shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-full text-xs font-medium transition-colors ${
                      !radarVisible ? 'text-white' : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    {!radarVisible && (
                      <motion.span
                        layoutId="satellite-mode-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-white/[0.18]"
                      />
                    )}
                    <Satellite className="relative z-[1] w-3.5 h-3.5" />
                    <span className="relative z-[1]">Satellite</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBuildingsVisible((prev) => !prev)}
                    title={buildingsVisible ? 'Hide 3D buildings' : 'Show 3D buildings'}
                    aria-label={buildingsVisible ? 'Hide 3D buildings' : 'Show 3D buildings'}
                    aria-pressed={buildingsVisible}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-full text-xs font-medium transition-colors ${
                      buildingsVisible
                        ? 'bg-white/[0.14] text-white'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>3D</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleRadar()}
                    className={`relative shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-full text-xs font-medium transition-colors ${
                      radarVisible
                        ? 'text-sky-200 border border-sky-300/30'
                        : 'text-white/65 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    {radarVisible && (
                      <motion.span
                        layoutId="satellite-mode-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-sky-400/25"
                      />
                    )}
                    <CloudRain className="relative z-[1] w-3.5 h-3.5" />
                    <span className="relative z-[1]">Rain Radar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLabelsVisible((prev) => !prev)}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-full text-xs font-medium transition-colors ${
                      labelsVisible
                        ? 'bg-white/[0.14] text-white'
                        : 'text-white/55 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>Labels</span>
                  </button>
                </motion.div>
              </div>
            </div>

            {/* 3D Map Zoom Controls: Top-right compact bar below lg to avoid bottom HUD overlap, bottom-right on desktop */}
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className={`pointer-events-auto fixed top-[max(1rem,env(safe-area-inset-top))] sm:top-5 right-3.5 sm:right-5 lg:top-auto lg:bottom-6 lg:right-5 flex items-center gap-0.5 sm:gap-1 p-1 rounded-full ${SAT_GLASS_PILL}`}
            >
              <button
                type="button"
                onClick={() => earthRef.current?.zoomIn()}
                title="Zoom in"
                aria-label="Zoom in"
                className="min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 p-2 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => earthRef.current?.zoomOut()}
                title="Zoom out"
                aria-label="Zoom out"
                className="min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 p-2 flex items-center justify-center rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => earthRef.current?.reset3D()}
                title="Reset 3D view"
                aria-label="Reset 3D view"
                className="flex items-center justify-center gap-1 min-w-[36px] min-h-[36px] lg:min-w-0 lg:min-h-0 px-2 lg:px-2.5 py-1.5 rounded-full text-[11px] font-medium text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden lg:inline">Reset 3D</span>
              </button>
            </motion.div>

            {/* Double-Click / Double-Tap Anywhere on Earth -> Strictly Satellite-Gated "View weather here" Card */}
            <AnimatePresence>
              {isSatelliteMode && inspectPopup && (
                <motion.div
                  key={`inspect-${inspectPopup.lat}-${inspectPopup.lon}`}
                  initial={{ opacity: 0, y: 8, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: EASE_OUT }}
                  style={{
                    '--inspect-left': `${inspectPopup.left}px`,
                    '--inspect-top': `${inspectPopup.top}px`,
                  }}
                  className={`pointer-events-auto z-40 fixed max-sm:inset-x-3 max-sm:mx-auto max-sm:max-w-[440px] ${
                    radarVisible
                      ? 'max-sm:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+184px)]'
                      : 'max-sm:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+64px)]'
                  } sm:left-[var(--inspect-left)] sm:top-[var(--inspect-top)] sm:w-[276px] rounded-2xl atmos-glass p-4`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <MapPin className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                      {inspectPopup.loading ? (
                        <div className="space-y-1.5 flex-1">
                          <div className="w-32 h-3.5 bg-white/[0.12] rounded animate-pulse" />
                          <div className="w-24 h-2.5 bg-white/[0.08] rounded animate-pulse" />
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div
                            title={inspectPopup.place?.name || 'Ocean / Remote Area'}
                            className="text-sm font-medium text-white leading-snug line-clamp-2 break-words"
                          >
                            {inspectPopup.place?.name || 'Ocean / Remote Area'}
                          </div>
                          {inspectSubLabel && (
                            <div
                              title={inspectSubLabel}
                              className="text-[11px] text-white/55 leading-snug mt-0.5 line-clamp-2"
                            >
                              {inspectSubLabel}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={dismissInspectPopup}
                      aria-label="Dismiss"
                      className="min-w-[44px] min-h-[44px] -my-2 -mr-2 sm:min-w-0 sm:min-h-0 sm:my-0 sm:mr-0 sm:p-1 flex items-center justify-center rounded-full text-white/45 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleInspectConfirm}
                    className="mt-3.5 w-full min-h-[44px] sm:min-h-0 py-2.5 sm:py-2 px-3 rounded-full bg-white text-[#0B0C0F] hover:bg-white/90 text-xs font-semibold transition-colors flex items-center justify-center gap-1 shadow-md"
                  >
                    <span>View weather here →</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <MetricExplainerModal
          isOpen={Boolean(explainerState)}
          anchorEl={explainerState?.anchorEl || null}
          onClose={() => setExplainerState(null)}
          metricKey={explainerState?.key || null}
          weather={weather}
          unit={unit}
        />
      </LayoutGroup>
    </div>
  );
}
