const {
  fetchUpstream,
  coalesceInFlight,
  setBoundedCache,
  formatUpstreamError,
} = require('./upstreamFetch');

// In-Memory Cache: 60s fresh TTL, 10m SWR window, 15m past-10-days TTL, 2m reverse geocoding
const weatherCache = new Map();
const past10Cache = new Map();
const reverseCache = new Map();
const inFlightWeather = new Map();
const inFlightPast10 = new Map();
const inFlightReverse = new Map();

const WEATHER_CACHE_TTL_MS = 60 * 1000;
const WEATHER_SWR_TTL_MS = 10 * 60 * 1000;
const PAST10_CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_WEATHER_CACHE_ENTRIES = 200;

function getWeatherCacheKey(lat, lon) {
  return `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
}

function deriveDrySkyWmo(cloudCover = 0) {
  const c = Math.max(0, Math.min(100, Number(cloudCover) || 0));
  if (c < 15) return 0;
  if (c <= 45) return 1;
  if (c <= 75) return 2;
  return 3;
}

/**
 * Canonical Apple-style condition label table locked in sync across hero, hourly, daily & favorites
 * @param {number | string} code
 * @param {number} [isDay=1]
 * @param {number | null} [cloudCover=null]
 * @param {boolean} [isMist=false]
 */
function mapWmoCode(code, isDay = 1, cloudCover = null, isMist = false) {
  const c = Number(code);
  const day = Number(isDay) === 1;
  if (c === 0) {
    return {
      description: day ? 'Sunny' : 'Clear',
      slug: day ? 'clear-day' : 'clear-night',
    };
  }
  if (c === 1) {
    return {
      description: day ? 'Mostly Sunny' : 'Mostly Clear',
      slug: day ? 'clear-day' : 'clear-night',
    };
  }
  if (c === 2) {
    return { description: 'Partly Cloudy', slug: 'cloudy' };
  }
  if (c === 3) {
    const isOvercast = cloudCover === null || cloudCover === undefined || Number(cloudCover) > 92;
    return { description: isOvercast ? 'Overcast' : 'Mostly Cloudy', slug: 'cloudy' };
  }
  if (c === 45 || c === 48) {
    return { description: isMist ? 'Mist' : 'Fog', slug: 'cloudy' };
  }
  if (c === 51 || c === 56) {
    return { description: 'Light Drizzle', slug: 'rain' };
  }
  if (c === 53 || c === 55 || c === 57) {
    return { description: 'Rain', slug: 'rain' };
  }
  if (c === 61 || c === 66) {
    return { description: 'Light Rain', slug: 'rain' };
  }
  if (c === 63) {
    return { description: 'Rain', slug: 'rain' };
  }
  if (c === 65 || c === 67) {
    return { description: 'Heavy Rain', slug: 'rain' };
  }
  if (c === 80 || c === 81) {
    return { description: 'Rain Showers', slug: 'rain' };
  }
  if (c === 82) {
    return { description: 'Heavy Rain', slug: 'rain' };
  }
  if (c === 71 || c === 77 || c === 85) {
    return { description: 'Light Snow', slug: 'snow' };
  }
  if (c === 73 || c === 75 || c === 86) {
    return { description: 'Snow', slug: 'snow' };
  }
  if (c === 95 || c === 96 || c === 99) {
    return { description: 'Thunderstorm', slug: 'thunderstorm' };
  }
  return { description: 'Partly Cloudy', slug: 'cloudy' };
}

function getAqiCategory(aqi) {
  const val = Number(aqi) || 0;
  if (val <= 50) return { category: 'Good', color: '#34d399' };
  if (val <= 100) return { category: 'Fair', color: '#fbbf24' };
  if (val <= 150) return { category: 'Moderate', color: '#fb923c' };
  if (val <= 200) return { category: 'Poor', color: '#f87171' };
  if (val <= 300) return { category: 'Very Poor', color: '#c084fc' };
  return { category: 'Hazardous', color: '#a855f7' };
}

function getWindCardinal(degree) {
  if (degree === undefined || degree === null || isNaN(degree)) return 'N';
  const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const index = Math.round((degree % 360) / 22.5) % 16;
  return directions[index];
}

function getBeaufortScale(kmh) {
  const speed = Number(kmh) || 0;
  if (speed < 1) return { number: 0, label: 'Calm' };
  if (speed <= 5) return { number: 1, label: 'Light Air' };
  if (speed <= 11) return { number: 2, label: 'Light Breeze' };
  if (speed <= 19) return { number: 3, label: 'Gentle Breeze' };
  if (speed <= 28) return { number: 4, label: 'Moderate Breeze' };
  if (speed <= 38) return { number: 5, label: 'Fresh Breeze' };
  if (speed <= 49) return { number: 6, label: 'Strong Breeze' };
  if (speed <= 61) return { number: 7, label: 'High Wind' };
  if (speed <= 74) return { number: 8, label: 'Gale' };
  if (speed <= 88) return { number: 9, label: 'Strong Gale' };
  if (speed <= 102) return { number: 10, label: 'Storm' };
  return { number: 11, label: 'Violent Storm' };
}

function calculateMoonPhase(date = new Date()) {
  const refNewMoon = new Date(Date.UTC(2024, 0, 11, 11, 57)).getTime();
  const synodicMonth = 29.53058867 * 86400 * 1000;
  const diff = date.getTime() - refNewMoon;
  let phaseFraction = (diff % synodicMonth) / synodicMonth;
  if (phaseFraction < 0) phaseFraction += 1.0;

  const illumination = Math.round((1 - Math.cos(phaseFraction * Math.PI * 2)) * 50);

  let name = 'New Moon';
  if (phaseFraction >= 0.03 && phaseFraction < 0.22) name = 'Waxing Crescent';
  else if (phaseFraction >= 0.22 && phaseFraction < 0.28) name = 'First Quarter';
  else if (phaseFraction >= 0.28 && phaseFraction < 0.47) name = 'Waxing Gibbous';
  else if (phaseFraction >= 0.47 && phaseFraction < 0.53) name = 'Full Moon';
  else if (phaseFraction >= 0.53 && phaseFraction < 0.72) name = 'Waning Gibbous';
  else if (phaseFraction >= 0.72 && phaseFraction < 0.78) name = 'Last Quarter';
  else if (phaseFraction >= 0.78 && phaseFraction < 0.97) name = 'Waning Crescent';

  return {
    fraction: Math.round(phaseFraction * 1000) / 1000,
    illumination,
    name,
  };
}

function parseToMinutes(str) {
  if (!str) return 720;
  const timePart = str.includes('T') ? str.split('T')[1].slice(0, 5) : str.slice(0, 5);
  const [h, m] = timePart.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToHHMM(totalMinutes) {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(norm / 60)).padStart(2, '0');
  const m = String(norm % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function calculateDiurnalPhase(localTimeStr, sunriseStr, sunsetStr) {
  const curMins = parseToMinutes(localTimeStr);
  const srMins = parseToMinutes(sunriseStr);
  const ssMins = parseToMinutes(sunsetStr);

  if (curMins >= srMins - 45 && curMins < srMins + 30) {
    return {
      phase: 'DAWN',
      label: 'Dawn',
      solar_progress: Math.max(0, Math.min(1, ((curMins - (srMins - 45)) / 75) * 0.1)),
    };
  }
  if (curMins >= srMins + 30 && curMins < 11 * 60 + 30) {
    return {
      phase: 'MORNING',
      label: 'Morning',
      solar_progress: Math.max(0.1, Math.min(0.45, (curMins - srMins) / Math.max(1, ssMins - srMins))),
    };
  }
  if (curMins >= 11 * 60 + 30 && curMins < ssMins - 90) {
    return {
      phase: 'AFTERNOON',
      label: 'Afternoon',
      solar_progress: Math.max(0.45, Math.min(0.8, (curMins - srMins) / Math.max(1, ssMins - srMins))),
    };
  }
  if (curMins >= ssMins - 90 && curMins <= ssMins) {
    return {
      phase: 'EVENING',
      label: 'Golden Hour',
      solar_progress: Math.max(0.8, Math.min(1.0, (curMins - srMins) / Math.max(1, ssMins - srMins))),
    };
  }
  if (curMins > ssMins && curMins <= ssMins + 60) {
    return {
      phase: 'DUSK',
      label: 'Dusk',
      solar_progress: 1.0,
    };
  }
  return {
    phase: 'NIGHT',
    label: 'Night',
    solar_progress: 0.0,
  };
}

function buildHumanComfortAndTags({ temp, wetBulb, humidity, uvIndex, precipProb, precipitation, windSpeed, usAqi, conditionSlug, isDay }) {
  const tags = [];

  if (precipProb >= 40 || precipitation > 0.2 || conditionSlug === 'rain' || conditionSlug === 'thunderstorm') {
    tags.push('Umbrella');
  }
  if (isDay && uvIndex >= 3) {
    tags.push('Sunscreen');
  }
  if (usAqi > 120) {
    tags.push('Air Mask');
  }
  if (temp >= 29 || wetBulb >= 24) {
    tags.push('Hydrate');
  }
  if (temp >= 24 && tags.length < 3) {
    tags.push('Breathable Clothes');
  } else if (temp < 15 && tags.length < 3) {
    tags.push('Light Jacket');
  }
  if (windSpeed >= 26 && tags.length < 3) {
    tags.push('Windy');
  }

  if (tags.length === 0) {
    tags.push(windSpeed >= 10 ? 'Light Breeze' : 'Calm Air');
    tags.push('No Rain');
  } else if (tags.length === 1 && !tags.includes('Umbrella')) {
    tags.push('No Rain');
  }

  let sentence = 'Comfortable outdoor conditions right now.';
  if (conditionSlug === 'thunderstorm') {
    sentence = 'Thunderstorms nearby; plan indoor breaks.';
  } else if (conditionSlug === 'rain' || precipitation > 0.2) {
    sentence = 'Wet weather outside; carry an umbrella.';
  } else if (conditionSlug === 'snow') {
    sentence = 'Wintry snow outside; dress warmly.';
  } else if (wetBulb >= 26 || (temp >= 33 && humidity >= 55)) {
    sentence = 'Hot and muggy; stay shaded and hydrate.';
  } else if (temp >= 32) {
    sentence = 'Warm weather; drink water and limit direct sun.';
  } else if (temp <= 5) {
    sentence = 'Chilly air outside; wear warm layers.';
  } else if (usAqi > 150) {
    sentence = 'Hazy air quality; limit heavy outdoor exercise.';
  } else if (isDay && uvIndex >= 6) {
    sentence = 'Bright sun; wear sunscreen and sunglasses.';
  } else if (windSpeed >= 30) {
    sentence = 'Breezy conditions with steady gusts today.';
  } else {
    sentence = isDay
      ? 'Pleasant daytime weather with comfortable air.'
      : 'Calm evening conditions with gentle air.';
  }

  return {
    comfort_summary: sentence,
    tags: tags.slice(0, 3),
  };
}

function normalizeDistrict(admin2, admin3, countryCode) {
  let d = admin2 || admin3 || null;
  if (!d) return null;
  d = d.trim();
  if (countryCode === 'US') {
    if (
      !d.toLowerCase().includes('county') &&
      !d.toLowerCase().includes('parish') &&
      !d.toLowerCase().includes('borough') &&
      !d.toLowerCase().includes('census area')
    ) {
      return `${d} County`;
    }
  }
  return d;
}

function abbreviateCountrySegment(segment, hasMultipleParts) {
  if (!hasMultipleParts) return segment;
  const lower = segment.toLowerCase();
  if (lower === 'united arab emirates') return 'UAE';
  if (lower === 'united states' || lower === 'united states of america') return 'USA';
  if (lower === 'united kingdom' || lower === 'united kingdom of great britain and northern ireland') return 'UK';
  return segment;
}

function normalizeAdminRoot(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\b(emirate of|emirate|governorate|province|state|region|municipality|district|county|mandal|metropolis)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildDeduplicatedSubtitle(name, candidates) {
  const nameClean = (name || '').trim();
  const nameLower = nameClean.toLowerCase();
  const nameRoot = normalizeAdminRoot(nameClean);
  const seen = new Set();
  const seenRoots = new Set();
  if (nameLower) seen.add(nameLower);
  if (nameRoot) seenRoots.add(nameRoot);

  // Split any pre-joined candidate strings cleanly before deduplicating
  const flatCandidates = [];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    for (const seg of raw.split(',')) {
      const cleaned = seg.trim();
      if (cleaned) flatCandidates.push(cleaned);
    }
  }

  const deduped = [];
  for (const cleaned of flatCandidates) {
    const lower = cleaned.toLowerCase();
    const root = normalizeAdminRoot(cleaned);
    if (seen.has(lower)) continue;
    if (root && seenRoots.has(root)) continue;
    seen.add(lower);
    if (root) seenRoots.add(root);
    deduped.push(cleaned);
  }

  const hasMultiple = deduped.length > 1;
  const formatted = deduped.map((seg, idx) =>
    idx === deduped.length - 1 ? abbreviateCountrySegment(seg, hasMultiple) : seg
  );

  if (formatted.length > 3) {
    return [formatted[0], formatted[formatted.length - 2], formatted[formatted.length - 1]].join(', ');
  }
  return formatted.join(', ');
}

// Reverse Geocoding for GPS & Raw Coordinate Lookup (Nominatim zoom=16 for neighborhood/campus detail)
async function reverseGeocode(lat, lon) {
  const cacheKey = `${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}`;
  const cached = reverseCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  return coalesceInFlight(inFlightReverse, cacheKey, async () => {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lon)}&zoom=16&addressdetails=1&accept-language=en`;

      const res = await fetchUpstream(url, {
        provider: 'Nominatim Reverse',
        timeoutMs: 10000,
        retries: 2,
        headers: {
          'User-Agent': 'AtmosWeatherApp/1.0 (https://localhost)',
          'Accept-Language': 'en',
        },
      });

      const data = res.data || {};
      const addr = data.address || {};

      if (
        data.error ||
        (!addr.city &&
          !addr.town &&
          !addr.village &&
          !addr.suburb &&
          !addr.neighbourhood &&
          !addr.quarter &&
          !addr.municipality &&
          !addr.hamlet &&
          !addr.county &&
          !addr.state &&
          !addr.country &&
          !data.name)
      ) {
        const remoteResult = {
          id: `gps-${Number(lat).toFixed(6)}-${Number(lon).toFixed(6)}`,
          name: 'Ocean / Remote Area',
          type: 'Ocean',
          placeType: 'coordinate',
          categoryLabel: 'Coordinates',
          targetZoom: 14.6,
          targetPitch: 46,
          subtitle: `${Number(lat).toFixed(4)}°, ${Number(lon).toFixed(4)}°`,
          district: null,
          state: null,
          country: '',
          country_code: '',
          lat: Number(lat),
          lon: Number(lon),
        };
        setBoundedCache(reverseCache, cacheKey, { timestamp: Date.now(), data: remoteResult }, MAX_WEATHER_CACHE_ENTRIES);
        return remoteResult;
      }

      const name =
        data.name ||
        addr.neighbourhood ||
        addr.suburb ||
        addr.quarter ||
        addr.village ||
        addr.town ||
        addr.city ||
        addr.municipality ||
        addr.hamlet ||
        addr.country ||
        'Remote Area';

      const country_code = (addr.country_code || '').toUpperCase();
      const state = addr.state || addr.region || null;
      const city = addr.city || addr.town || addr.village || null;
      const district = normalizeDistrict(
        addr.suburb || addr.neighbourhood || addr.county || addr.state_district,
        addr.district,
        country_code
      );
      const country = addr.country || '';
      const subtitle = buildDeduplicatedSubtitle(name, [district, city, state, country]);

      const result = {
        id: `gps-${Number(lat).toFixed(6)}-${Number(lon).toFixed(6)}`,
        name,
        type: 'Coordinates',
        placeType: 'coordinate',
        categoryLabel: 'Coordinates',
        targetZoom: 16.0,
        targetPitch: 52,
        subtitle: subtitle || country || 'Current Location',
        district,
        state,
        country,
        country_code,
        lat: Number(lat),
        lon: Number(lon),
      };

      setBoundedCache(reverseCache, cacheKey, { timestamp: Date.now(), data: result }, MAX_WEATHER_CACHE_ENTRIES);
      return result;
    } catch (err) {
      console.error(formatUpstreamError('Nominatim Reverse', err));
      if (cached?.data) {
        return cached.data;
      }
      return {
        id: `gps-${Number(lat).toFixed(6)}-${Number(lon).toFixed(6)}`,
        name: 'Current Location',
        type: 'Coordinates',
        placeType: 'coordinate',
        categoryLabel: 'Coordinates',
        targetZoom: 16.0,
        targetPitch: 52,
        subtitle: `${Number(lat).toFixed(4)}°, ${Number(lon).toFixed(4)}°`,
        district: null,
        state: null,
        country: '',
        country_code: '',
        lat: Number(lat),
        lon: Number(lon),
      };
    }
  });
}

function buildPollenSummary(c) {
  const types = [
    { key: 'alder_pollen', label: 'Alder', value: c.alder_pollen },
    { key: 'birch_pollen', label: 'Birch', value: c.birch_pollen },
    { key: 'grass_pollen', label: 'Grass', value: c.grass_pollen },
    { key: 'mugwort_pollen', label: 'Mugwort', value: c.mugwort_pollen },
    { key: 'olive_pollen', label: 'Olive', value: c.olive_pollen },
    { key: 'ragweed_pollen', label: 'Ragweed', value: c.ragweed_pollen },
  ];

  const valid = types.filter((t) => t.value !== null && t.value !== undefined && !isNaN(Number(t.value)));
  if (valid.length === 0) {
    return {
      available: false,
      label: 'Unavailable in region',
      highest_type: null,
      highest_value: null,
      level: null,
      breakdown: {},
    };
  }

  valid.sort((a, b) => Number(b.value) - Number(a.value));
  const top = valid[0];
  const val = Math.round(Number(top.value) * 10) / 10;
  let level = 'Low';
  if (val >= 50) level = 'High';
  else if (val >= 15) level = 'Moderate';

  const breakdown = {};
  for (const t of valid) {
    breakdown[t.label] = Math.round(Number(t.value) * 10) / 10;
  }

  return {
    available: true,
    label: val > 0 ? `${top.label}: ${level} (${val})` : 'Pollen: Low',
    highest_type: top.label,
    highest_value: val,
    level,
    breakdown,
  };
}

function buildSevereAlerts({ feelsLike, wetBulb, weatherCode, cape, windGusts, usAqi, currentPrecip, nextHours }) {
  const alerts = [];

  if (feelsLike >= 40 || wetBulb >= 30) {
    alerts.push({
      id: 'heat',
      level: 'danger',
      title: 'Extreme Heat Advisory',
      tip: 'Limit midday sun, take shade breaks, and drink water regularly.',
    });
  }

  if (weatherCode >= 95 || cape >= 1500) {
    alerts.push({
      id: 'storm',
      level: 'danger',
      title: 'Severe Storm Advisory',
      tip: 'Thunderstorm risk nearby; move indoors and avoid open terrain.',
    });
  }

  if (windGusts >= 60) {
    alerts.push({
      id: 'wind',
      level: 'warning',
      title: 'High Wind Advisory',
      tip: 'Expect strong gusts; secure loose outdoor items.',
    });
  }

  if (usAqi >= 151) {
    alerts.push({
      id: 'aqi',
      level: 'danger',
      title: `Unhealthy Air Quality (AQI ${usAqi})`,
      tip: 'Avoid heavy outdoor exertion and consider a protective mask.',
    });
  }

  const maxNextPrecip = Array.isArray(nextHours)
    ? Math.max(currentPrecip || 0, ...nextHours.slice(0, 3).map((h) => h.precip_mm || 0))
    : currentPrecip || 0;
  if (maxNextPrecip >= 10) {
    alerts.push({
      id: 'rain',
      level: 'warning',
      title: 'Heavy Rain Advisory',
      tip: 'Heavy rainfall rate expected; allow extra travel time.',
    });
  }

  return alerts;
}

const WEATHERAPI_TO_WMO = {
  1000: 0, // Sunny / Clear
  1003: 2, // Partly cloudy
  1006: 3, // Cloudy
  1009: 3, // Overcast
  1030: 45, // Mist
  1135: 45, // Fog
  1147: 48, // Freezing fog
  1063: 61, // Patchy rain nearby (possible)
  1150: 51, // Patchy light drizzle
  1153: 51, // Light drizzle
  1168: 56, // Freezing drizzle
  1171: 57, // Heavy freezing drizzle
  1180: 61, // Patchy light rain
  1183: 61, // Light rain
  1186: 63, // Moderate rain at times
  1189: 63, // Moderate rain
  1192: 65, // Heavy rain at times
  1195: 65, // Heavy rain
  1198: 61, // Light freezing rain
  1201: 65, // Moderate or heavy freezing rain
  1240: 80, // Light rain shower
  1243: 80, // Moderate or heavy rain shower
  1246: 82, // Torrential rain shower
  1069: 61, // Patchy sleet nearby (possible)
  1072: 51, // Patchy freezing drizzle nearby (possible)
  1204: 61, // Light sleet
  1207: 65, // Moderate or heavy sleet
  1249: 80, // Light sleet showers
  1252: 82, // Moderate or heavy sleet showers
  1066: 71, // Patchy snow nearby (possible)
  1114: 75, // Blowing snow
  1117: 75, // Blizzard
  1210: 71, // Patchy light snow
  1213: 71, // Light snow
  1216: 73, // Patchy moderate snow
  1219: 73, // Moderate snow
  1222: 75, // Patchy heavy snow
  1225: 75, // Heavy snow
  1237: 71, // Ice pellets
  1255: 85, // Light snow showers
  1258: 86, // Moderate or heavy snow showers
  1261: 71, // Light showers of ice pellets
  1264: 75, // Moderate or heavy showers of ice pellets
  1087: 95, // Thundery outbreaks nearby (possible)
  1273: 95, // Patchy light rain with thunder
  1276: 95, // Moderate or heavy rain with thunder
  1279: 95, // Patchy light snow with thunder
  1282: 95, // Moderate or heavy snow with thunder
};

const WA_NEARBY_OR_TRACE_CODES = new Set([1063, 1066, 1069, 1072, 1087, 1150, 1153, 1180, 1240]);
const WA_CONFIRMED_ACTIVE_CODES = new Set([
  1183, 1186, 1189, 1192, 1195, 1243, 1246, 1273, 1276, 1279, 1282,
  1168, 1171, 1198, 1201, 1204, 1207, 1213, 1216, 1219, 1222, 1225,
  1114, 1117, 1237, 1249, 1252, 1255, 1258, 1261, 1264,
]);
const WA_FOG_CODES = new Set([1030, 1135, 1147]);
const OM_TRACE_CODES = new Set([51, 61, 71, 80, 85]);
const OM_CONFIRMED_ACTIVE_CODES = new Set([
  53, 55, 56, 57, 63, 65, 66, 67, 73, 75, 77, 81, 82, 86, 95, 96, 99,
]);

const STATION_MAX_DISTANCE_KM = 35;
const STATION_MAX_AGE_MIN = 90;
const STATION_MAX_TEMP_DIFF_C = 4.5;

function mapWeatherApiCodeToWmo(code, text = '') {
  const num = Number(code);
  if (Number.isFinite(num) && Object.prototype.hasOwnProperty.call(WEATHERAPI_TO_WMO, num)) {
    return WEATHERAPI_TO_WMO[num];
  }
  const lower = String(text).toLowerCase();
  if (lower.includes('thunder') || lower.includes('storm')) return 95;
  if (lower.includes('snow') || lower.includes('blizzard') || lower.includes('ice pellets')) return 71;
  if (lower.includes('heavy rain') || lower.includes('torrential')) return 65;
  if (lower.includes('drizzle')) return 51;
  if (lower.includes('rain') || lower.includes('sleet')) return 61;
  if (lower.includes('fog') || lower.includes('mist')) return 45;
  if (lower.includes('overcast') || lower.includes('cloudy')) return 3;
  if (lower.includes('partly')) return 2;
  return 0;
}

function resolveCanonicalAtmosphereEffect(weatherCode, isDay = 1, isActuallyPrecipitating = false) {
  const code = Number(weatherCode ?? 0);
  const precipActive = Boolean(isActuallyPrecipitating);

  if (precipActive && (code === 95 || code === 96 || code === 99)) return 'storm';
  if (precipActive && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82))) return 'rain';
  if (precipActive && ((code >= 71 && code <= 77) || code === 85 || code === 86)) return 'snow';
  if (code === 45 || code === 48) return 'fog';
  if (code === 2 || code === 3) return 'cloudy';
  return Number(isDay) === 1 ? 'clear_day' : 'clear_night';
}

function isPrecipWmoCode(code) {
  const c = Number(code);
  return (c >= 51 && c <= 67) || (c >= 71 && c <= 77) || (c >= 80 && c <= 99);
}

/**
 * Resolves live surface observations across WeatherAPI and Open-Meteo using strict
 * station distance/age/outlier guardrails and a cross-API dry-ground precipitation gate.
 */
function resolveCurrentConsensus({ lat, lon, omCurrent, weatherApiCur, visModelKm }) {
  const c = omCurrent || {};
  const hasStation = Boolean(weatherApiCur);

  const omTemp = Number(c.temperature_2m ?? 20);
  const waTemp = hasStation ? Number(weatherApiCur.temp_c) : null;
  const stationDistanceKm =
    hasStation &&
    weatherApiCur._stationLat !== null &&
    weatherApiCur._stationLon !== null
      ? Math.round(
          haversineDistanceKm(Number(lat), Number(lon), weatherApiCur._stationLat, weatherApiCur._stationLon) * 10
        ) / 10
      : null;

  const obsEpoch = hasStation ? Number(weatherApiCur.last_updated_epoch) : NaN;
  const stationAgeMinutes = Number.isFinite(obsEpoch)
    ? Math.max(0, Math.round((Date.now() / 1000 - obsEpoch) / 60))
    : null;
  const tempDiff =
    hasStation && Number.isFinite(waTemp) && Number.isFinite(omTemp)
      ? Math.round(Math.abs(waTemp - omTemp) * 10) / 10
      : null;

  let stationRejectionReason = null;
  if (hasStation) {
    if (stationDistanceKm !== null && stationDistanceKm > STATION_MAX_DISTANCE_KM) {
      stationRejectionReason = `distance ${stationDistanceKm} km > ${STATION_MAX_DISTANCE_KM} km`;
    } else if (stationAgeMinutes !== null && stationAgeMinutes > STATION_MAX_AGE_MIN) {
      stationRejectionReason = `age ${stationAgeMinutes}m > ${STATION_MAX_AGE_MIN}m`;
    } else if (tempDiff !== null && tempDiff > STATION_MAX_TEMP_DIFF_C) {
      stationRejectionReason = `outlier ${tempDiff}°C diff`;
    }
  }

  const useStation = hasStation && !stationRejectionReason;
  // Favor fresh live station telemetry outright (<=45m), shifting slightly toward local best_match as obs ages toward 90m
  const stationWeight =
    !useStation
      ? 0
      : stationAgeMinutes === null || stationAgeMinutes <= 45
      ? 1.0
      : 0.85;

  const omFeelsLike = Number(c.apparent_temperature ?? omTemp);
  const omHumidity = Number(c.relative_humidity_2m ?? 50);

  const liveTemp = useStation
    ? Number(weatherApiCur.temp_c) * stationWeight + omTemp * (1 - stationWeight)
    : omTemp;
  const liveFeelsLike = useStation
    ? Number(weatherApiCur.feelslike_c ?? weatherApiCur.temp_c) * stationWeight + omFeelsLike * (1 - stationWeight)
    : omFeelsLike;
  const liveHumidity =
    useStation && weatherApiCur.humidity !== undefined
      ? Math.round(Number(weatherApiCur.humidity) * stationWeight + omHumidity * (1 - stationWeight))
      : omHumidity;
  const liveWindSpeed =
    useStation && typeof weatherApiCur.wind_kph === 'number'
      ? weatherApiCur.wind_kph
      : Number(c.wind_speed_10m ?? 0);
  const liveWindDir =
    useStation && typeof weatherApiCur.wind_degree === 'number'
      ? weatherApiCur.wind_degree
      : Number(c.wind_direction_10m ?? 0);
  const liveWindGusts =
    useStation && typeof weatherApiCur.gust_kph === 'number'
      ? weatherApiCur.gust_kph
      : Number(c.wind_gusts_10m ?? liveWindSpeed);
  const livePressureMsl =
    useStation && typeof weatherApiCur.pressure_mb === 'number'
      ? weatherApiCur.pressure_mb
      : Number(c.pressure_msl ?? 1013);
  const liveVisibilityKm =
    useStation && typeof weatherApiCur.vis_km === 'number' ? weatherApiCur.vis_km : visModelKm;
  const liveCloudCover =
    useStation && typeof weatherApiCur.cloud === 'number'
      ? Number(weatherApiCur.cloud)
      : Number(c.cloud_cover ?? 0);
  const liveIsDay =
    useStation && weatherApiCur.is_day !== undefined
      ? Number(weatherApiCur.is_day)
      : Number(c.is_day ?? 1);

  const waPrecip = hasStation ? Math.max(0, Number(weatherApiCur.precip_mm ?? 0) || 0) : 0;
  const omTotalPrecip = Math.max(0, Number(c.precipitation ?? 0) || 0);
  const omComponentPrecip = Math.max(
    0,
    (Number(c.rain ?? 0) || 0) + (Number(c.showers ?? 0) || 0) + (Number(c.snowfall ?? 0) || 0)
  );
  const omPrecip = Math.max(omTotalPrecip, omComponentPrecip);

  const waCode = hasStation && weatherApiCur.condition?.code !== undefined ? Number(weatherApiCur.condition.code) : null;
  const omCode = Number(c.weather_code ?? 0);

  let isActuallyPrecipitating = false;
  if (useStation) {
    const waConfirmed =
      waCode !== null && WA_CONFIRMED_ACTIVE_CODES.has(waCode) && (waPrecip > 0 || omPrecip >= 0.1);
    const nearbyOrTrace =
      (waCode !== null && WA_NEARBY_OR_TRACE_CODES.has(waCode)) || OM_TRACE_CODES.has(omCode);
    if (waPrecip >= 0.15 || omPrecip >= 0.2 || waConfirmed) {
      isActuallyPrecipitating = true;
    } else if (waPrecip < 0.15 && omPrecip < 0.2 && (nearbyOrTrace || waCode === null || !waConfirmed)) {
      isActuallyPrecipitating = false;
    }
  } else {
    const omConfirmed = OM_CONFIRMED_ACTIVE_CODES.has(omCode) && omPrecip >= 0.1;
    const omNearbyTrace = OM_TRACE_CODES.has(omCode);
    if (omPrecip >= 0.2 || omConfirmed) {
      isActuallyPrecipitating = true;
    } else if (omPrecip < 0.2 && (omNearbyTrace || !omConfirmed)) {
      isActuallyPrecipitating = false;
    }
  }

  let liveWeatherCode;
  let liveIsMist = false;

  if (isActuallyPrecipitating) {
    const candidateWmo = useStation
      ? mapWeatherApiCodeToWmo(waCode, weatherApiCur.condition?.text || '')
      : omCode;
    if (isPrecipWmoCode(candidateWmo)) {
      liveWeatherCode = candidateWmo;
    } else if (useStation && isPrecipWmoCode(omCode) && omPrecip >= 0.2) {
      liveWeatherCode = omCode;
    } else {
      liveWeatherCode = Number(liveTemp) <= 0.5 ? 71 : 61;
    }
  } else {
    // Dry sky: keep Fog/Mist ONLY when explicitly reported AND visibility <= 4 km; otherwise derive from cloud_cover
    const stationReportsFog = useStation && waCode !== null && WA_FOG_CODES.has(waCode);
    const modelReportsFog = !useStation && (omCode === 45 || omCode === 48);
    if (liveVisibilityKm <= 4 && (stationReportsFog || modelReportsFog)) {
      liveWeatherCode = waCode === 1147 || omCode === 48 ? 48 : 45;
      liveIsMist = useStation && waCode === 1030;
    } else {
      liveWeatherCode = deriveDrySkyWmo(liveCloudCover);
    }
  }

  const livePrecipMm = isActuallyPrecipitating
    ? Math.max(useStation ? waPrecip : 0, omPrecip)
    : 0;
  const liveMapped = mapWmoCode(liveWeatherCode, liveIsDay, liveCloudCover, liveIsMist);
  const liveAtmosphereEffect = resolveCanonicalAtmosphereEffect(
    liveWeatherCode,
    liveIsDay,
    isActuallyPrecipitating
  );

  const precipText = `${(Math.round(livePrecipMm * 100) / 100).toFixed(1)} mm`;
  const cloudRounded = Math.round(liveCloudCover);
  const stationLabel = useStation
    ? stationDistanceKm !== null
      ? `Live Station (${stationDistanceKm} km) + Open-Meteo`
      : 'Live Station + Open-Meteo'
    : stationRejectionReason
    ? `Open-Meteo Model (Station skipped: ${stationRejectionReason})`
    : 'Open-Meteo Model';

  const consensusNote = `Cross-checked: ${stationLabel} · Precip ${precipText} · Cloud ${cloudRounded}%`;

  return {
    hasStation,
    useStation,
    stationRejectionReason,
    stationDistanceKm,
    stationAgeMinutes,
    liveTemp,
    liveFeelsLike,
    liveHumidity,
    liveWindSpeed,
    liveWindDir,
    liveWindGusts,
    livePressureMsl,
    liveVisibilityKm,
    liveCloudCover,
    liveIsDay,
    livePrecipMm,
    liveWeatherCode,
    liveMapped,
    liveAtmosphereEffect,
    isActuallyPrecipitating,
    verification: {
      station_used: useStation,
      station_name: weatherApiCur?._stationName || null,
      station_distance_km: stationDistanceKm,
      station_age_minutes: stationAgeMinutes,
      station_rejection_reason: stationRejectionReason,
      station_code: waCode,
      station_text: hasStation ? weatherApiCur.condition?.text || null : null,
      station_temp: hasStation && Number.isFinite(waTemp) ? Math.round(waTemp * 10) / 10 : null,
      station_precip_mm: hasStation ? Math.round(waPrecip * 100) / 100 : null,
      model_code: omCode,
      model_temp: Number.isFinite(omTemp) ? Math.round(omTemp * 10) / 10 : null,
      model_precip_mm: Math.round(omPrecip * 100) / 100,
      model_cloud_cover: Math.round(Number(c.cloud_cover ?? 0)),
      precip_mm: Math.round(livePrecipMm * 100) / 100,
      is_precipitating: isActuallyPrecipitating,
      cloud_cover: cloudRounded,
      observed_time: useStation ? weatherApiCur.last_updated || null : c.time || null,
      consensus_note: consensusNote,
    },
  };
}

function computeMagnusDewPointC(tempC, humidityPct) {
  const t = Number(tempC);
  const rh = Math.max(1, Math.min(100, Number(humidityPct)));
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh / 100) + (a * t) / (b + t);
  return Math.round(((b * gamma) / (a - gamma)) * 10) / 10;
}

function computeStullWetBulbC(tempC, humidityPct) {
  const T = Number(tempC);
  const RH = Math.max(1, Math.min(100, Number(humidityPct)));
  const wb =
    T * Math.atan(0.151977 * Math.pow(RH + 8.313659, 0.5)) +
    Math.atan(T + RH) -
    Math.atan(RH - 1.676331) +
    0.00391838 * Math.pow(RH, 1.5) * Math.atan(0.023101 * RH) -
    4.686035;
  return Math.round(wb * 10) / 10;
}

function getLocalIsoDateHourInTz(timezone) {
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    const parts = {};
    for (const p of dtf.formatToParts(new Date())) {
      parts[p.type] = p.value;
    }
    const hour = parts.hour === '24' ? '00' : parts.hour;
    return {
      dateStr: `${parts.year}-${parts.month}-${parts.day}`,
      isoHour: `${parts.year}-${parts.month}-${parts.day}T${hour}`,
    };
  } catch {
    const nowIso = new Date().toISOString();
    return { dateStr: nowIso.slice(0, 10), isoHour: nowIso.slice(0, 13) };
  }
}

async function fetchWeatherApiCurrent(lat, lon) {
  const apiKey = (process.env.WEATHERAPI_KEY || '').trim();
  if (!apiKey) return null;
  try {
    const url = `https://api.weatherapi.com/v1/current.json?key=${encodeURIComponent(
      apiKey
    )}&q=${encodeURIComponent(`${lat},${lon}`)}&aqi=yes`;
    const res = await fetchUpstream(url, {
      provider: 'WeatherAPI',
      timeoutMs: 10000,
      retries: 2,
    });
    const cur = res.data?.current;
    if (!cur || typeof cur.temp_c !== 'number') return null;
    return {
      ...cur,
      _tzId: res.data?.location?.tz_id || null,
      _localtime: res.data?.location?.localtime || null,
      _stationLat: Number.isFinite(Number(res.data?.location?.lat))
        ? Number(res.data.location.lat)
        : null,
      _stationLon: Number.isFinite(Number(res.data?.location?.lon))
        ? Number(res.data.location.lon)
        : null,
      _stationName: res.data?.location?.name || null,
    };
  } catch (err) {
    console.warn(`${formatUpstreamError('WeatherAPI', err)} — falling back to Open-Meteo`);
    return null;
  }
}

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const EPA_PM25_BREAKPOINTS = [
  [0.0, 12.0, 0, 50],
  [12.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 150.4, 151, 200],
  [150.5, 250.4, 201, 300],
  [250.5, 350.4, 301, 400],
  [350.5, 500.4, 401, 500],
];

const EPA_PM10_BREAKPOINTS = [
  [0, 54, 0, 50],
  [55, 154, 51, 100],
  [155, 254, 101, 150],
  [255, 354, 151, 200],
  [355, 424, 201, 300],
  [425, 504, 301, 400],
  [505, 604, 401, 500],
];

function computeEpaSubIndex(concentration, breakpoints) {
  if (concentration === undefined || concentration === null || !Number.isFinite(Number(concentration))) {
    return null;
  }
  const c = Math.max(0, Number(concentration));
  const top = breakpoints[breakpoints.length - 1];
  if (c > top[1]) return 500;

  for (let i = 0; i < breakpoints.length; i++) {
    const [cLo, cHi, iLo, iHi] = breakpoints[i];
    if (c <= cHi) {
      const clampedC = Math.max(cLo, c);
      return Math.round(((iHi - iLo) / (cHi - cLo)) * (clampedC - cLo) + iLo);
    }
  }
  return 500;
}

function computeWeatherApiEpaAqi(aq) {
  if (!aq || typeof aq !== 'object') return null;
  const hasPm25 = aq.pm2_5 !== undefined && aq.pm2_5 !== null && Number.isFinite(Number(aq.pm2_5));
  const hasPm10 = aq.pm10 !== undefined && aq.pm10 !== null && Number.isFinite(Number(aq.pm10));
  if (!hasPm25 && !hasPm10) return null;

  const pm25Trunc = hasPm25 ? Math.floor(Math.max(0, Number(aq.pm2_5)) * 10) / 10 : null;
  const pm10Trunc = hasPm10 ? Math.floor(Math.max(0, Number(aq.pm10))) : null;

  const pm25Idx = pm25Trunc !== null ? computeEpaSubIndex(pm25Trunc, EPA_PM25_BREAKPOINTS) : 0;
  const pm10Idx = pm10Trunc !== null ? computeEpaSubIndex(pm10Trunc, EPA_PM10_BREAKPOINTS) : 0;
  const usAqi = Math.max(0, Math.min(500, Math.max(pm25Idx || 0, pm10Idx || 0)));

  return {
    us_aqi: usAqi,
    pm2_5: hasPm25 ? Math.round(Number(aq.pm2_5) * 10) / 10 : null,
    pm10: hasPm10 ? Math.round(Number(aq.pm10) * 10) / 10 : null,
    o3: Number.isFinite(Number(aq.o3)) ? Math.round(Number(aq.o3) * 10) / 10 : null,
    no2: Number.isFinite(Number(aq.no2)) ? Math.round(Number(aq.no2) * 10) / 10 : null,
    so2: Number.isFinite(Number(aq.so2)) ? Math.round(Number(aq.so2) * 10) / 10 : null,
    co: Number.isFinite(Number(aq.co)) ? Math.round(Number(aq.co) * 10) / 10 : null,
  };
}

function validateWaqiFeedData(data, targetLat, targetLon) {
  if (!data) return null;
  const rawAqi = Number(data.aqi);
  if (!Number.isFinite(rawAqi) || rawAqi <= 0) return null;

  // Guardrail 1: Station distance <= 50 km
  const geo = data.city?.geo;
  if (!Array.isArray(geo) || geo.length < 2) return null;
  const stLat = Number(geo[0]);
  const stLon = Number(geo[1]);
  if (!Number.isFinite(stLat) || !Number.isFinite(stLon)) return null;
  const distanceKm = haversineDistanceKm(Number(targetLat), Number(targetLon), stLat, stLon);
  if (distanceKm > 50) {
    console.warn(
      `WAQI guardrail skipped distant station "${data.city?.name}" (${distanceKm.toFixed(1)} km > 50 km)`
    );
    return null;
  }

  // Guardrail 2: Reading freshness <= 4 hours (prefer ISO w/ timezone; WAQI time.v can omit tz offset)
  const parsedIsoMs = data.time?.iso ? Date.parse(data.time.iso) : NaN;
  const obsMs = Number.isFinite(parsedIsoMs)
    ? parsedIsoMs
    : typeof data.time?.v === 'number'
    ? data.time.v * 1000
    : NaN;
  if (!Number.isFinite(obsMs)) return null;
  const ageHours = (Date.now() - obsMs) / (3600 * 1000);
  if (ageHours > 4 || ageHours < -0.5) {
    console.warn(
      `WAQI guardrail skipped stale station "${data.city?.name}" (${ageHours.toFixed(1)}h > 4h)`
    );
    return null;
  }

  return {
    ...data,
    _distanceKm: Math.round(distanceKm * 10) / 10,
    _ageHours: Math.round(Math.max(0, ageHours) * 10) / 10,
  };
}

async function fetchWaqiStation(lat, lon) {
  const token = (process.env.WAQI_TOKEN || '').trim();
  if (!token) return null;

  const pLat = Number(lat);
  const pLon = Number(lon);

  try {
    // Attempt 1: Closest WAQI geo station
    const geoUrl = `https://api.waqi.info/feed/geo:${encodeURIComponent(pLat)};${encodeURIComponent(
      pLon
    )}/?token=${encodeURIComponent(token)}`;
    const geoRes = await fetchUpstream(geoUrl, {
      provider: 'WAQI Geo',
      timeoutMs: 10000,
      retries: 2,
    });
    if (geoRes.data?.status === 'ok' && geoRes.data?.data) {
      const validGeo = validateWaqiFeedData(geoRes.data.data, pLat, pLon);
      if (validGeo) return validGeo;
    }

    // Attempt 2: Bounding box fallback (±0.45 deg, networks=all) for closest active station <= 50km, <= 4h
    const boundsUrl = `https://api.waqi.info/v2/map/bounds/?latlng=${(pLat - 0.45).toFixed(
      4
    )},${(pLon - 0.45).toFixed(4)},${(pLat + 0.45).toFixed(4)},${(pLon + 0.45).toFixed(
      4
    )}&networks=all&token=${encodeURIComponent(token)}`;
    const boundsRes = await fetchUpstream(boundsUrl, {
      provider: 'WAQI Bounds',
      timeoutMs: 10000,
      retries: 1,
    });
    const list = boundsRes.data?.status === 'ok' && Array.isArray(boundsRes.data?.data) ? boundsRes.data.data : [];

    const candidates = list
      .filter((st) => {
        const val = Number(st?.aqi);
        return (
          st?.uid !== undefined &&
          Number.isFinite(val) &&
          val > 0 &&
          Number.isFinite(Number(st.lat)) &&
          Number.isFinite(Number(st.lon))
        );
      })
      .map((st) => ({
        uid: st.uid,
        distanceKm: haversineDistanceKm(pLat, pLon, Number(st.lat), Number(st.lon)),
      }))
      .filter((st) => st.distanceKm <= 50)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 3);

    for (const cand of candidates) {
      try {
        const uidUrl = `https://api.waqi.info/feed/@${encodeURIComponent(
          cand.uid
        )}/?token=${encodeURIComponent(token)}`;
        const uidRes = await fetchUpstream(uidUrl, {
          provider: 'WAQI Station',
          timeoutMs: 8000,
          retries: 1,
        });
        if (uidRes.data?.status === 'ok' && uidRes.data?.data) {
          const validCand = validateWaqiFeedData(uidRes.data.data, pLat, pLon);
          if (validCand) return validCand;
        }
      } catch {
        // Ignore single candidate failure and check next
      }
    }

    return null;
  } catch (err) {
    console.warn(`${formatUpstreamError('WAQI', err)} — falling back to secondary AQI`);
    return null;
  }
}

function buildFallbackAqi() {
  const cat = getAqiCategory(38);
  return {
    us_aqi: 38,
    european_aqi: 26,
    category: cat.category,
    color: cat.color,
    pm2_5: 9.5,
    pm10: 18.0,
    no2: 12.0,
    o3: 40.0,
    so2: 4.0,
    co: 220.0,
    dust: 8.0,
    aq_uv_index: null,
    pollen: {
      available: false,
      label: 'Unavailable in region',
      highest_type: null,
      highest_value: null,
      level: null,
      breakdown: {},
    },
    source: 'Model Estimate',
    station_name: null,
  };
}

async function fetchOpenMeteoAqi(lat, lon) {
  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,dust,uv_index,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen`;
  try {
    const res = await fetchUpstream(aqiUrl, {
      provider: 'Open-Meteo AQI',
      timeoutMs: 10000,
      retries: 2,
    });
    const c = res.data?.current || {};
    const usAqi = Math.round(c.us_aqi ?? 40);
    const euAqi = Math.round(c.european_aqi ?? Math.max(10, Math.round(usAqi * 0.7)));
    const cat = getAqiCategory(usAqi);
    return {
      us_aqi: usAqi,
      european_aqi: euAqi,
      category: cat.category,
      color: cat.color,
      pm2_5: Math.round((c.pm2_5 ?? 10) * 10) / 10,
      pm10: Math.round((c.pm10 ?? 20) * 10) / 10,
      no2: Math.round((c.nitrogen_dioxide ?? 14) * 10) / 10,
      o3: Math.round((c.ozone ?? 42) * 10) / 10,
      so2: Math.round((c.sulphur_dioxide ?? 4) * 10) / 10,
      co: Math.round((c.carbon_monoxide ?? 240) * 10) / 10,
      dust: Math.round((c.dust ?? 10) * 10) / 10,
      aq_uv_index: c.uv_index ?? null,
      pollen: buildPollenSummary(c),
      source: 'Model Estimate',
      station_name: null,
    };
  } catch (err) {
    console.warn(`${formatUpstreamError('Open-Meteo AQI', err)} — using fallback AQI estimate`);
    return buildFallbackAqi();
  }
}

async function fetchPast10Raw(lat, lon, timezone, cacheKey, forceRefresh = false) {
  const cached = past10Cache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.timestamp < PAST10_CACHE_TTL_MS) {
    return cached.data;
  }

  return coalesceInFlight(inFlightPast10, cacheKey, async () => {
    const pastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&models=best_match&past_days=10&forecast_days=1&timezone=${encodeURIComponent(
      timezone || 'auto'
    )}&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,uv_index&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,wind_speed_10m_max`;

    try {
      const res = await fetchUpstream(pastUrl, {
        provider: 'Open-Meteo Historical',
        timeoutMs: 11000,
        retries: 2,
      });
      const data = res?.data;
      if (data?.daily?.time?.length) {
        setBoundedCache(past10Cache, cacheKey, { timestamp: Date.now(), data }, MAX_WEATHER_CACHE_ENTRIES);
        return data;
      }
      return cached?.data || null;
    } catch (err) {
      console.warn(
        `${formatUpstreamError('Open-Meteo Historical', err)} — falling back to ${
          cached?.data ? 'stale cache' : 'core past day'
        }`
      );
      return cached?.data || null;
    }
  });
}

function buildPast10DaysFromOpenMeteo(pastOm, todayDateStr) {
  if (!pastOm?.daily?.time?.length) {
    return { past10Days: [], pastHighSum: 0, pastHighCount: 0 };
  }

  const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const daysLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const formatDisplayDate = (isoDate) => {
    const parts = (isoDate || '').split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    return `${monthsShort[(parts[1] - 1) % 12]} ${parts[2]}`;
  };

  const pDailyTimes = pastOm.daily.time || [];
  const pMax = pastOm.daily.temperature_2m_max || [];
  const pMin = pastOm.daily.temperature_2m_min || [];
  const pCodes = pastOm.daily.weather_code || [];
  const pSunrises = pastOm.daily.sunrise || [];
  const pSunsets = pastOm.daily.sunset || [];
  const pUvMax = pastOm.daily.uv_index_max || [];
  const pRainSum = pastOm.daily.precipitation_sum || [];
  const pWindMax = pastOm.daily.wind_speed_10m_max || [];

  const hTimes = pastOm.hourly?.time || [];
  const hTemps = pastOm.hourly?.temperature_2m || [];
  const hApparents = pastOm.hourly?.apparent_temperature || [];
  const hHumidities = pastOm.hourly?.relative_humidity_2m || [];
  const hWindSpeeds = pastOm.hourly?.wind_speed_10m || [];
  const hWindDirs = pastOm.hourly?.wind_direction_10m || [];
  const hPrecips = pastOm.hourly?.precipitation || [];
  const hPressures = pastOm.hourly?.pressure_msl || [];
  const hUvs = pastOm.hourly?.uv_index || [];
  const hCodes = pastOm.hourly?.weather_code || [];

  const hourlyByDate = new Map();
  for (let h = 0; h < hTimes.length; h++) {
    const dKey = hTimes[h].slice(0, 10);
    if (!hourlyByDate.has(dKey)) hourlyByDate.set(dKey, []);
    hourlyByDate.get(dKey).push(h);
  }

  let pastEndIdx = pDailyTimes.findIndex((d) => d >= todayDateStr);
  if (pastEndIdx < 0) pastEndIdx = pDailyTimes.length;

  const past10Days = [];
  let pastHighSum = 0;
  let pastHighCount = 0;

  for (let j = pastEndIdx - 1; j >= Math.max(0, pastEndIdx - 10); j--) {
    const dDate = pDailyTimes[j];
    const [py, pm, pd] = dDate.split('-').map(Number);
    const pUtcDay = new Date(Date.UTC(py, (pm || 1) - 1, pd || 1, 12, 0, 0)).getUTCDay();
    const isYesterday = j === pastEndIdx - 1;
    const pSr = pSunrises[j] ? (pSunrises[j].includes('T') ? pSunrises[j].split('T')[1].slice(0, 5) : pSunrises[j]) : '06:30';
    const pSs = pSunsets[j] ? (pSunsets[j].includes('T') ? pSunsets[j].split('T')[1].slice(0, 5) : pSunsets[j]) : '18:00';
    const pSrM = parseToMinutes(pSr);
    const pSsM = parseToMinutes(pSs);
    const dMapped = mapWmoCode(pCodes[j], 1);

    if (pMax[j] !== undefined && pMax[j] !== null && !isNaN(Number(pMax[j]))) {
      pastHighSum += Number(pMax[j]);
      pastHighCount += 1;
    }

    const idxList = (hourlyByDate.get(dDate) || []).filter((hi) => hTimes[hi].startsWith(dDate));
    idxList.sort((a, b) => hTimes[a].localeCompare(hTimes[b]));

    const hours = idxList.slice(0, 24).map((hi) => {
      const tStr = hTimes[hi];
      const hhmm = tStr.includes('T') ? tStr.split('T')[1].slice(0, 5) : tStr.slice(11, 16);
      const mins = parseToMinutes(hhmm);
      const hIsDay = mins >= pSrM && mins <= pSsM ? 1 : 0;
      const hMapped = mapWmoCode(hCodes[hi] ?? pCodes[j] ?? 0, hIsDay);
      return {
        time: hhmm,
        iso_time: tStr,
        temp: Math.round((hTemps[hi] ?? pMin[j] ?? 18) * 10) / 10,
        feels_like: Math.round((hApparents[hi] ?? hTemps[hi] ?? 18) * 10) / 10,
        humidity: Math.round(hHumidities[hi] ?? 50),
        wind_speed: Math.round((hWindSpeeds[hi] ?? 10) * 10) / 10,
        wind_direction: Math.round(hWindDirs[hi] ?? 0),
        precip_mm: Math.round((hPrecips[hi] ?? 0) * 10) / 10,
        pressure: Math.round(hPressures[hi] ?? 1013),
        uv: Math.round((hUvs[hi] ?? 0) * 10) / 10,
        weather_code: hCodes[hi] ?? 0,
        condition: hMapped.description,
        condition_slug: hMapped.slug,
        is_day: hIsDay,
      };
    });

    past10Days.push({
      date: dDate,
      displayDate: formatDisplayDate(dDate),
      dayName: daysLong[pUtcDay],
      dayShort: isYesterday ? 'Yesterday' : daysShort[pUtcDay],
      weather_code: pCodes[j],
      condition: dMapped.description,
      condition_slug: dMapped.slug,
      temp_max: Math.round((pMax[j] ?? 22) * 10) / 10,
      temp_min: Math.round((pMin[j] ?? 15) * 10) / 10,
      precip_sum: Math.round((pRainSum[j] ?? 0) * 10) / 10,
      wind_max: Math.round(pWindMax[j] ?? 15),
      uv_max: Math.round((pUvMax[j] ?? 5) * 10) / 10,
      sunrise: pSr,
      sunset: pSs,
      hours,
    });
  }

  return { past10Days, pastHighSum, pastHighCount };
}

function buildAqiPayload(baseAqi, weatherApiCur, waqiData, hasStation, stationDistanceKm, fallbackTime) {
  const safeBase = baseAqi || buildFallbackAqi();
  const aqiPayload = { ...safeBase, pm25: safeBase.pm2_5 };
  const allowWeatherApiAqi =
    !waqiData &&
    hasStation &&
    (stationDistanceKm === null || stationDistanceKm <= 50);
  const weatherApiEpa = allowWeatherApiAqi ? computeWeatherApiEpaAqi(weatherApiCur?.air_quality) : null;

  if (waqiData) {
    const waqiAqi = Math.round(Number(waqiData.aqi));
    const waqiCat = getAqiCategory(waqiAqi);
    const iaqi = waqiData.iaqi || {};
    const rawAttrs = Array.isArray(waqiData.attributions) ? waqiData.attributions : [];
    const cleanAttrs = rawAttrs
      .map((a) => ({ name: (a?.name || '').trim(), url: a?.url || null }))
      .filter((a) => a.name);

    aqiPayload.us_aqi = waqiAqi;
    aqiPayload.category = waqiCat.category;
    aqiPayload.color = waqiCat.color;
    if (typeof iaqi.pm25?.v === 'number') {
      const pm25Rounded = Math.round(iaqi.pm25.v * 10) / 10;
      aqiPayload.pm2_5 = pm25Rounded;
      aqiPayload.pm25 = pm25Rounded;
    }
    if (typeof iaqi.pm10?.v === 'number') aqiPayload.pm10 = Math.round(iaqi.pm10.v * 10) / 10;
    if (typeof iaqi.o3?.v === 'number') aqiPayload.o3 = Math.round(iaqi.o3.v * 10) / 10;
    if (typeof iaqi.no2?.v === 'number') aqiPayload.no2 = Math.round(iaqi.no2.v * 10) / 10;
    if (typeof iaqi.so2?.v === 'number') aqiPayload.so2 = Math.round(iaqi.so2.v * 10) / 10;
    if (typeof iaqi.co?.v === 'number') aqiPayload.co = Math.round(iaqi.co.v * 10) / 10;
    aqiPayload.station_name = waqiData.city?.name || null;
    aqiPayload.station_url = waqiData.city?.url || null;
    aqiPayload.station_distance_km = waqiData._distanceKm ?? null;
    aqiPayload.station_age_hours = waqiData._ageHours ?? null;
    aqiPayload.station_observed = waqiData.time?.iso || waqiData.time?.s || null;
    aqiPayload.attributions = cleanAttrs;
    aqiPayload.attribution =
      cleanAttrs.map((a) => a.name).slice(0, 2).join(' · ') || 'WAQI Ground Network';
    aqiPayload.source = 'Ground Station';
  } else if (weatherApiEpa) {
    const waCat = getAqiCategory(weatherApiEpa.us_aqi);
    aqiPayload.us_aqi = weatherApiEpa.us_aqi;
    aqiPayload.category = waCat.category;
    aqiPayload.color = waCat.color;
    if (weatherApiEpa.pm2_5 !== null) {
      aqiPayload.pm2_5 = weatherApiEpa.pm2_5;
      aqiPayload.pm25 = weatherApiEpa.pm2_5;
    }
    if (weatherApiEpa.pm10 !== null) aqiPayload.pm10 = weatherApiEpa.pm10;
    if (weatherApiEpa.o3 !== null) aqiPayload.o3 = weatherApiEpa.o3;
    if (weatherApiEpa.no2 !== null) aqiPayload.no2 = weatherApiEpa.no2;
    if (weatherApiEpa.so2 !== null) aqiPayload.so2 = weatherApiEpa.so2;
    if (weatherApiEpa.co !== null) aqiPayload.co = weatherApiEpa.co;
    aqiPayload.station_name = null;
    aqiPayload.station_url = null;
    aqiPayload.station_distance_km = null;
    aqiPayload.station_age_hours = null;
    aqiPayload.station_observed = weatherApiCur.last_updated || fallbackTime;
    aqiPayload.attributions = [];
    aqiPayload.attribution = 'WeatherAPI Live Air Quality (US EPA)';
    aqiPayload.source = 'WeatherAPI Air Quality';
  } else {
    aqiPayload.station_name = null;
    aqiPayload.station_url = null;
    aqiPayload.station_distance_km = null;
    aqiPayload.station_age_hours = null;
    aqiPayload.station_observed = null;
    aqiPayload.attributions = [];
    aqiPayload.attribution = 'Open-Meteo CAMS Air Quality Model';
    aqiPayload.source = 'Model Estimate';
  }

  return aqiPayload;
}

function buildDegradedWeatherFromStation({ lat, lon, timezone, weatherApiCur, baseAqi, waqiData, pastOm }) {
  const resolvedTz = weatherApiCur._tzId || timezone || 'UTC';
  const { dateStr: tzDateStr } = getLocalIsoDateHourInTz(resolvedTz);
  const stationLocalIso = weatherApiCur._localtime
    ? String(weatherApiCur._localtime).replace(' ', 'T')
    : new Date().toISOString();

  const liveTemp = Number(weatherApiCur.temp_c ?? 20);
  const liveFeelsLike = Number(weatherApiCur.feelslike_c ?? liveTemp);
  const liveHumidity = Number(weatherApiCur.humidity ?? 50);
  const liveWindSpeed = Number(weatherApiCur.wind_kph ?? 0);
  const liveWindDir = Number(weatherApiCur.wind_degree ?? 0);
  const liveWindGusts = Number(weatherApiCur.gust_kph ?? liveWindSpeed);
  const livePressureMsl = Number(weatherApiCur.pressure_mb ?? 1013);
  const liveVisibilityKm = Number(weatherApiCur.vis_km ?? 10);
  const liveCloudCover = Number(weatherApiCur.cloud ?? 0);
  const liveIsDay = Number(weatherApiCur.is_day ?? 1);
  const livePrecipMm = Math.max(0, Number(weatherApiCur.precip_mm ?? 0) || 0);
  const liveWeatherCode = mapWeatherApiCodeToWmo(weatherApiCur.condition?.code, weatherApiCur.condition?.text || '');
  const isActuallyPrecipitating = livePrecipMm >= 0.15;
  const liveMapped = mapWmoCode(liveWeatherCode, liveIsDay, liveCloudCover, Number(weatherApiCur.condition?.code) === 1030);
  const liveAtmosphereEffect = resolveCanonicalAtmosphereEffect(liveWeatherCode, liveIsDay, isActuallyPrecipitating);
  const liveDewPoint =
    typeof weatherApiCur.dewpoint_c === 'number'
      ? weatherApiCur.dewpoint_c
      : computeMagnusDewPointC(liveTemp, liveHumidity);
  const liveWetBulb = computeStullWetBulbC(liveTemp, liveHumidity);
  const liveUvIndex = typeof weatherApiCur.uv === 'number' ? weatherApiCur.uv : liveIsDay ? 3 : 0;
  const beaufort = getBeaufortScale(liveWindSpeed);
  const cardinal = getWindCardinal(liveWindDir);
  const diurnal = calculateDiurnalPhase(stationLocalIso, '06:30', '18:00');
  const moon = calculateMoonPhase(new Date());

  const stationDistanceKm =
    weatherApiCur._stationLat !== null && weatherApiCur._stationLon !== null
      ? Math.round(haversineDistanceKm(Number(lat), Number(lon), weatherApiCur._stationLat, weatherApiCur._stationLon) * 10) / 10
      : null;

  const aqiPayload = buildAqiPayload(baseAqi, weatherApiCur, waqiData, true, stationDistanceKm, stationLocalIso);
  const { past10Days, pastHighSum, pastHighCount } = buildPast10DaysFromOpenMeteo(pastOm, tzDateStr);
  const tenDayAvgHigh = pastHighCount > 0 ? Math.round((pastHighSum / pastHighCount) * 10) / 10 : Math.round(liveTemp * 10) / 10;

  const coreCurrent = {
    temp: Math.round(liveTemp * 10) / 10,
    feels_like: Math.round(liveFeelsLike * 10) / 10,
    humidity: Math.round(liveHumidity),
    dew_point: Math.round(liveDewPoint * 10) / 10,
    wet_bulb_temp: Math.round(liveWetBulb * 10) / 10,
    vapour_pressure_deficit: 0.8,
    wind_speed: Math.round(liveWindSpeed * 10) / 10,
    wind_direction: Math.round(liveWindDir),
    wind_gusts: Math.round(liveWindGusts * 10) / 10,
    pressure_msl: Math.round(livePressureMsl),
    visibility: Math.round(liveVisibilityKm * 10) / 10,
    uv_index: Math.round(liveUvIndex * 10) / 10,
    cloud_cover: Math.round(liveCloudCover),
    precip_mm: Math.round(livePrecipMm * 100) / 100,
    weather_code: liveWeatherCode,
    atmosphere_effect: liveAtmosphereEffect,
    condition: liveMapped.description,
    weather_label: liveMapped.description,
    condition_slug: liveMapped.slug,
    is_day: liveIsDay,
    time: stationLocalIso,
    local_time: stationLocalIso,
    observed_time: weatherApiCur.last_updated || stationLocalIso,
    source: 'Live Weather Station',
    timezone: resolvedTz,
    elevation: 0,
    verification: {
      station_used: true,
      station_name: weatherApiCur._stationName || null,
      station_distance_km: stationDistanceKm,
      station_age_minutes: 0,
      station_rejection_reason: null,
      station_code: weatherApiCur.condition?.code ?? null,
      station_text: weatherApiCur.condition?.text || null,
      station_temp: Math.round(liveTemp * 10) / 10,
      station_precip_mm: Math.round(livePrecipMm * 100) / 100,
      model_code: null,
      model_temp: null,
      model_precip_mm: null,
      model_cloud_cover: null,
      precip_mm: Math.round(livePrecipMm * 100) / 100,
      is_precipitating: isActuallyPrecipitating,
      cloud_cover: Math.round(liveCloudCover),
      observed_time: weatherApiCur.last_updated || stationLocalIso,
      consensus_note: `Live Station Fallback · Precip ${livePrecipMm.toFixed(1)} mm · Cloud ${Math.round(liveCloudCover)}%`,
    },
  };

  const advisory = buildHumanComfortAndTags({
    temp: coreCurrent.temp,
    wetBulb: coreCurrent.wet_bulb_temp,
    humidity: coreCurrent.humidity,
    uvIndex: coreCurrent.uv_index,
    precipProb: isActuallyPrecipitating ? 70 : 0,
    precipitation: livePrecipMm,
    windSpeed: coreCurrent.wind_speed,
    usAqi: aqiPayload.us_aqi,
    conditionSlug: liveMapped.slug,
    isDay: liveIsDay === 1,
  });

  const alerts = buildSevereAlerts({
    feelsLike: coreCurrent.feels_like,
    wetBulb: coreCurrent.wet_bulb_temp,
    weatherCode: liveWeatherCode,
    cape: 0,
    windGusts: coreCurrent.wind_gusts,
    usAqi: aqiPayload.us_aqi,
    currentPrecip: livePrecipMm,
    nextHours: [],
  });

  const todayForecast = {
    date: tzDateStr,
    displayDate: tzDateStr,
    day: 'Today',
    dayName: 'Today',
    weather_code: liveWeatherCode,
    weather_label: liveMapped.description,
    condition_slug: liveMapped.slug,
    temp_max: Math.round(liveTemp * 10) / 10,
    temp_min: Math.round(liveTemp * 10) / 10,
    feels_max: Math.round(liveFeelsLike * 10) / 10,
    feels_min: Math.round(liveFeelsLike * 10) / 10,
    humidity: Math.round(liveHumidity),
    precip_prob_max: isActuallyPrecipitating ? 70 : 0,
    precip_sum: Math.round(livePrecipMm * 10) / 10,
    precip_hours: isActuallyPrecipitating ? 1 : 0,
    uv_max: Math.round(liveUvIndex * 10) / 10,
    wind_max: Math.round(liveWindSpeed),
    wind_gusts_max: Math.round(liveWindGusts),
    wind_direction_dominant: Math.round(liveWindDir),
    sunrise: '06:30',
    sunset: '18:00',
    sunshine_hours: 8,
    et0_mm: 0,
  };

  return {
    fetched_at: new Date().toISOString(),
    model_updated_time: stationLocalIso,
    degraded: true,
    current: coreCurrent,
    diurnal_phase: {
      code: diurnal.phase,
      label: diurnal.label,
      solar_progress: diurnal.solar_progress,
      lunar_phase: moon.fraction,
      lunar_illumination: moon.illumination,
      lunar_name: moon.name,
    },
    wind: {
      wind_speed: coreCurrent.wind_speed,
      wind_gusts: coreCurrent.wind_gusts,
      wind_direction: coreCurrent.wind_direction,
      wind_cardinal: cardinal,
      beaufort_label: beaufort.label,
      beaufort_number: beaufort.number,
    },
    precipitation: {
      precipitation: Math.round(livePrecipMm * 10) / 10,
      precip_24h_total: Math.round(livePrecipMm * 10) / 10,
      rain: isActuallyPrecipitating ? Math.round(livePrecipMm * 10) / 10 : 0,
      showers: 0,
      snowfall: 0,
      snow_depth_cm: 0,
      precip_prob: isActuallyPrecipitating ? 70 : 0,
      cloud_cover: coreCurrent.cloud_cover,
      cloud_low: 0,
      cloud_mid: 0,
      cloud_high: 0,
      cape: 0,
      freezing_level_height: 2500,
    },
    atmosphere: {
      pressure_msl: coreCurrent.pressure_msl,
      surface_pressure: coreCurrent.pressure_msl,
      pressure_trend: 'Steady',
      visibility: coreCurrent.visibility,
      evapotranspiration: 0,
    },
    solar: {
      uv_index: coreCurrent.uv_index,
      uv_clear_sky: coreCurrent.uv_index,
      uv_max: coreCurrent.uv_index,
      shortwave_radiation: 0,
      sunshine_hours: 8,
      sunrise: '06:30',
      sunset: '18:00',
      solar_noon: '12:15',
      golden_hour_start: '17:00',
      daylight_duration_seconds: 41400,
      daylight_duration_text: '11h 30m',
    },
    aqi: aqiPayload,
    minutely15: [],
    hourly: [
      {
        time: stationLocalIso.slice(11, 16) || '12:00',
        iso_time: stationLocalIso,
        temp: coreCurrent.temp,
        feels_like: coreCurrent.feels_like,
        humidity: coreCurrent.humidity,
        dew_point: coreCurrent.dew_point,
        wet_bulb_temp: coreCurrent.wet_bulb_temp,
        precip_prob: isActuallyPrecipitating ? 70 : 0,
        precip_mm: Math.round(livePrecipMm * 10) / 10,
        weather_code: coreCurrent.weather_code,
        wind_speed: coreCurrent.wind_speed,
        wind_gusts: coreCurrent.wind_gusts,
        wind_direction: coreCurrent.wind_direction,
        uv_index: coreCurrent.uv_index,
        cloud_cover: coreCurrent.cloud_cover,
      },
    ],
    daily: [todayForecast],
    forecast10Days: [todayForecast],
    past10Days,
    ten_day_avg_high: tenDayAvgHigh,
    today_vs_avg_delta: Math.round((coreCurrent.temp - tenDayAvgHigh) * 10) / 10,
    alerts,
    advisory,
    summary: advisory.comfort_summary,
  };
}

async function executeWeatherFetch(lat, lon, timezone, cacheKey, forceRefresh, cached) {
  const coreUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&models=best_match&past_days=1&forecast_days=10&forecast_minutely_15=8&timezone=${encodeURIComponent(
    timezone || 'auto'
  )}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m&minutely_15=precipitation,rain,snowfall,weather_code,wind_speed_10m&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,wet_bulb_temperature_2m,precipitation_probability,precipitation,rain,showers,snowfall,weather_code,pressure_msl,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,evapotranspiration,vapour_pressure_deficit,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,uv_index_clear_sky,sunshine_duration,cape,freezing_level_height,shortwave_radiation&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,daylight_duration,sunshine_duration,uv_index_max,precipitation_sum,rain_sum,snowfall_sum,precipitation_hours,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,et0_fao_evapotranspiration`;

  const [omSettled, pastSettled, aqiSettled, waSettled, waqiSettled] = await Promise.allSettled([
    fetchUpstream(coreUrl, { provider: 'Open-Meteo Forecast', timeoutMs: 11000, retries: 2 }),
    fetchPast10Raw(lat, lon, timezone, cacheKey, forceRefresh),
    fetchOpenMeteoAqi(lat, lon),
    fetchWeatherApiCurrent(lat, lon),
    fetchWaqiStation(lat, lon),
  ]);

  const baseAqi = aqiSettled.status === 'fulfilled' && aqiSettled.value ? aqiSettled.value : buildFallbackAqi();
  const weatherApiCur = waSettled.status === 'fulfilled' ? waSettled.value : null;
  const waqiData = waqiSettled.status === 'fulfilled' ? waqiSettled.value : null;
  const pastOmRaw = pastSettled.status === 'fulfilled' ? pastSettled.value : null;

  if (omSettled.status === 'rejected') {
    console.warn(
      `${formatUpstreamError('Open-Meteo Forecast', omSettled.reason)} — checking stale cache & station fallback`
    );
  }

  const om = omSettled.status === 'fulfilled' ? omSettled.value?.data : null;

  if (!om || !om.current) {
    if (cached?.data) {
      return { ...cached.data, cached: true, stale: true };
    }
    if (weatherApiCur) {
      const degradedPayload = buildDegradedWeatherFromStation({
        lat,
        lon,
        timezone,
        weatherApiCur,
        baseAqi,
        waqiData,
        pastOm: pastOmRaw,
      });
      setBoundedCache(
        weatherCache,
        cacheKey,
        { timestamp: Date.now(), data: degradedPayload },
        MAX_WEATHER_CACHE_ENTRIES
      );
      return { ...degradedPayload, cached: false };
    }
    const reason =
      omSettled.status === 'rejected'
        ? formatUpstreamError('Open-Meteo Forecast', omSettled.reason)
        : 'Open-Meteo returned empty current payload';
    const err = Object.assign(
      new Error(`Weather feed temporarily unavailable (${reason})`),
      {
        status: omSettled.status === 'rejected' ? omSettled.reason?.response?.status || 502 : 502,
      }
    );
    throw err;
  }

  const c = om.current;
  const times = om.hourly?.time || [];
  const temps = om.hourly?.temperature_2m || [];
  const apparents = om.hourly?.apparent_temperature || [];
  const dewPoints = om.hourly?.dew_point_2m || [];
  const wetBulbs = om.hourly?.wet_bulb_temperature_2m || [];
  const humidities = om.hourly?.relative_humidity_2m || [];
  const rainProbs = om.hourly?.precipitation_probability || [];
  const precips = om.hourly?.precipitation || [];
  const snowfalls = om.hourly?.snowfall || [];
  const codes = om.hourly?.weather_code || [];
  const pressuresMsl = om.hourly?.pressure_msl || [];
  const cloudTotals = om.hourly?.cloud_cover || [];
  const cloudLows = om.hourly?.cloud_cover_low || [];
  const cloudMids = om.hourly?.cloud_cover_mid || [];
  const cloudHighs = om.hourly?.cloud_cover_high || [];
  const visibilities = om.hourly?.visibility || [];
  const evapHourly = om.hourly?.evapotranspiration || [];
  const vpds = om.hourly?.vapour_pressure_deficit || [];
  const windSpeeds = om.hourly?.wind_speed_10m || [];
  const windDirs = om.hourly?.wind_direction_10m || [];
  const windGusts = om.hourly?.wind_gusts_10m || [];
  const uvs = om.hourly?.uv_index || [];
  const uvClearSkies = om.hourly?.uv_index_clear_sky || [];
  const capes = om.hourly?.cape || [];
  const freezingLevels = om.hourly?.freezing_level_height || [];
  const shortwaveRads = om.hourly?.shortwave_radiation || [];

  const dTimes = om.daily?.time || [];
  const dMax = om.daily?.temperature_2m_max || [];
  const dMin = om.daily?.temperature_2m_min || [];
  const dApparentMax = om.daily?.apparent_temperature_max || [];
  const dApparentMin = om.daily?.apparent_temperature_min || [];
  const dCodes = om.daily?.weather_code || [];
  const dSunrises = om.daily?.sunrise || [];
  const dSunsets = om.daily?.sunset || [];
  const dDaylights = om.daily?.daylight_duration || [];
  const dSunshines = om.daily?.sunshine_duration || [];
  const dUvMax = om.daily?.uv_index_max || [];
  const dRainSum = om.daily?.precipitation_sum || [];
  const dPrecipHours = om.daily?.precipitation_hours || [];
  const dRainMax = om.daily?.precipitation_probability_max || [];
  const dWindMax = om.daily?.wind_speed_10m_max || [];
  const dGustMax = om.daily?.wind_gusts_10m_max || [];
  const dWindDirDom = om.daily?.wind_direction_10m_dominant || [];
  const dEt0 = om.daily?.et0_fao_evapotranspiration || [];

  const resolvedTz = om.timezone || weatherApiCur?._tzId || timezone || 'UTC';
  const { dateStr: tzDateStr, isoHour: tzIsoHour } = getLocalIsoDateHourInTz(resolvedTz);

  // Strict time-aligned index matching in target IANA timezone
  const todayDateStr = dTimes.includes(tzDateStr)
    ? tzDateStr
    : (c.time || new Date().toISOString()).slice(0, 10);
  let todayIndex = dTimes.findIndex((d) => d === todayDateStr);
  if (todayIndex < 0) {
    todayIndex = Math.min(1, Math.max(0, dTimes.length - 1));
  }

  let currentHourIndex = times.findIndex((t) => t.startsWith(tzIsoHour));
  if (currentHourIndex < 0) {
    const nowIsoHour = (c.time || new Date().toISOString()).slice(0, 13);
    currentHourIndex = times.findIndex((t) => t.startsWith(nowIsoHour));
  }
  if (currentHourIndex < 0) {
    currentHourIndex = Math.min(todayIndex * 24, Math.max(0, times.length - 1));
  }

  // Pressure trend comparing current to 3h prior
  let pressureTrend = 'Steady';
  const currentPress = c.pressure_msl || c.surface_pressure || 1013;
  if (currentHourIndex >= 3 && pressuresMsl[currentHourIndex - 3] !== undefined && pressuresMsl[currentHourIndex - 3] !== null) {
    const diff = currentPress - pressuresMsl[currentHourIndex - 3];
    if (diff > 0.8) pressureTrend = 'Rising';
    else if (diff < -0.8) pressureTrend = 'Falling';
  }

  const todaySunrise = dSunrises[todayIndex]
    ? dSunrises[todayIndex].includes('T')
      ? dSunrises[todayIndex].split('T')[1].slice(0, 5)
      : dSunrises[todayIndex]
    : '06:30';
  const todaySunset = dSunsets[todayIndex]
    ? dSunsets[todayIndex].includes('T')
      ? dSunsets[todayIndex].split('T')[1].slice(0, 5)
      : dSunsets[todayIndex]
    : '18:00';

  const srMins = parseToMinutes(todaySunrise);
  const ssMins = parseToMinutes(todaySunset);
  const solarNoon = minutesToHHMM((srMins + ssMins) / 2);
  const goldenHourStart = minutesToHHMM(Math.max(srMins, ssMins - 60));

  const moon = calculateMoonPhase(new Date());

  const dlSeconds = dDaylights[todayIndex] || 43200;
  const dlHours = Math.floor(dlSeconds / 3600);
  const dlMins = Math.round((dlSeconds % 3600) / 60);

  const sunSeconds = dSunshines[todayIndex] ?? dlSeconds * 0.7;
  const sunshineHours = Math.round((sunSeconds / 3600) * 10) / 10;

  // Next-Hour Precipitation (15-min steps)
  const mTimes = om.minutely_15?.time || [];
  const mPrecip = om.minutely_15?.precipitation || [];
  const mRain = om.minutely_15?.rain || [];
  const mSnow = om.minutely_15?.snowfall || [];
  const mCode = om.minutely_15?.weather_code || [];
  const mWind = om.minutely_15?.wind_speed_10m || [];
  let mStart = mTimes.findIndex((t) => t >= (c.time || ''));
  if (mStart < 0) mStart = 0;

  const minutely15 = [];
  for (let m = mStart; m < Math.min(mStart + 8, mTimes.length); m++) {
    const tStr = mTimes[m];
    const hhmm = tStr.includes('T') ? tStr.split('T')[1].slice(0, 5) : tStr.slice(11, 16);
    minutely15.push({
      time: hhmm,
      iso_time: tStr,
      offset_mins: (m - mStart) * 15,
      precipitation: Math.round((mPrecip[m] ?? 0) * 100) / 100,
      rain: Math.round((mRain[m] ?? 0) * 100) / 100,
      snowfall: Math.round((mSnow[m] ?? 0) * 100) / 100,
      weather_code: mCode[m] ?? c.weather_code,
      wind_speed: Math.round((mWind[m] ?? c.wind_speed_10m) * 10) / 10,
    });
  }

  // Next 24 hours from exact currentHourIndex
  const hourly = [];
  let precip24hSum = 0;
  let evap24hSum = 0;
  for (let i = currentHourIndex; i < Math.min(currentHourIndex + 24, times.length); i++) {
    const timeStr = times[i];
    const hourPart = timeStr.includes('T') ? timeStr.split('T')[1].slice(0, 5) : timeStr.slice(11, 16);
    const hPrecip = Math.round((precips[i] ?? 0) * 10) / 10;
    precip24hSum += precips[i] ?? 0;
    evap24hSum += evapHourly[i] ?? 0;

    hourly.push({
      time: hourPart,
      iso_time: timeStr,
      temp: Math.round((temps[i] ?? c.temperature_2m) * 10) / 10,
      feels_like: Math.round((apparents[i] ?? temps[i] ?? c.temperature_2m) * 10) / 10,
      humidity: Math.round(humidities[i] ?? c.relative_humidity_2m ?? 50),
      dew_point: Math.round((dewPoints[i] ?? 12) * 10) / 10,
      wet_bulb_temp: Math.round((wetBulbs[i] ?? 14) * 10) / 10,
      precip_prob: Math.round(rainProbs[i] ?? 0),
      precip_mm: hPrecip,
      weather_code: codes[i] ?? 0,
      wind_speed: Math.round((windSpeeds[i] ?? 10) * 10) / 10,
      wind_gusts: Math.round((windGusts[i] ?? windSpeeds[i] ?? 12) * 10) / 10,
      wind_direction: Math.round(windDirs[i] ?? c.wind_direction_10m ?? 0),
      uv_index: Math.round((uvs[i] ?? 0) * 10) / 10,
      cloud_cover: Math.round(cloudTotals[i] ?? c.cloud_cover ?? 0),
    });
  }

  // Upcoming 10-Day Forecast starting strictly at todayIndex
  const daysShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const daysLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function formatDisplayDate(isoDate) {
    const parts = (isoDate || '').split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    return `${monthsShort[(parts[1] - 1) % 12]} ${parts[2]}`;
  }

  const humidityByDate = new Map();
  for (let i = 0; i < times.length; i++) {
    const hVal = Number(humidities[i]);
    if (!Number.isFinite(hVal)) continue;
    const dKey = String(times[i] || '').slice(0, 10);
    if (!dKey) continue;
    let bucket = humidityByDate.get(dKey);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      humidityByDate.set(dKey, bucket);
    }
    bucket.sum += hVal;
    bucket.count += 1;
  }

  const forecast10Days = [];
  for (let j = todayIndex; j < Math.min(todayIndex + 10, dTimes.length); j++) {
    const rel = j - todayIndex;
    const [y, m, d] = dTimes[j].split('-').map(Number);
    const utcDay = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0)).getUTCDay();
    const dayLabel = rel === 0 ? 'Today' : daysShort[utcDay];
    const dMapped = mapWmoCode(dCodes[j], 1);
    const humBucket = humidityByDate.get(dTimes[j]);
    const dayHumidity =
      humBucket && humBucket.count > 0
        ? Math.round(humBucket.sum / humBucket.count)
        : Math.round(c.relative_humidity_2m ?? 50);

    forecast10Days.push({
      date: dTimes[j],
      displayDate: formatDisplayDate(dTimes[j]),
      day: dayLabel,
      dayName: daysLong[utcDay],
      weather_code: dCodes[j],
      weather_label: dMapped.description,
      condition_slug: dMapped.slug,
      temp_max: Math.round((dMax[j] ?? 22) * 10) / 10,
      temp_min: Math.round((dMin[j] ?? 15) * 10) / 10,
      feels_max: Math.round((dApparentMax[j] ?? dMax[j] ?? 22) * 10) / 10,
      feels_min: Math.round((dApparentMin[j] ?? dMin[j] ?? 15) * 10) / 10,
      humidity: dayHumidity,
      precip_prob_max: Math.round(dRainMax[j] ?? 0),
      precip_sum: Math.round((dRainSum[j] ?? 0) * 10) / 10,
      precip_hours: Math.round((dPrecipHours[j] ?? 0) * 10) / 10,
      uv_max: Math.round((dUvMax[j] ?? 5) * 10) / 10,
      wind_max: Math.round(dWindMax[j] ?? 15),
      wind_gusts_max: Math.round(dGustMax[j] ?? dWindMax[j] ?? 20),
      wind_direction_dominant: Math.round(dWindDirDom[j] ?? 0),
      sunrise: dSunrises[j] ? (dSunrises[j].includes('T') ? dSunrises[j].split('T')[1].slice(0, 5) : dSunrises[j]) : '06:30',
      sunset: dSunsets[j] ? (dSunsets[j].includes('T') ? dSunsets[j].split('T')[1].slice(0, 5) : dSunsets[j]) : '18:00',
      sunshine_hours: Math.round((((dSunshines[j] ?? 0) / 3600)) * 10) / 10,
      et0_mm: Math.round((dEt0[j] ?? 0) * 10) / 10,
    });
  }

  // Past 10 Days (falls back gracefully to core om past_days=1 or cached data if historical endpoint failed)
  const pastSource = pastOmRaw?.daily?.time?.length ? pastOmRaw : om;
  const { past10Days, pastHighSum, pastHighCount } = buildPast10DaysFromOpenMeteo(pastSource, todayDateStr);

  const todayHighVal = Number(dMax[todayIndex] ?? c.temperature_2m ?? 22);
  const tenDayAvgHigh =
    pastHighCount > 0
      ? Math.round((pastHighSum / pastHighCount) * 10) / 10
      : Math.round(todayHighVal * 10) / 10;
  const todayVsAvgDelta = Math.round((todayHighVal - tenDayAvgHigh) * 10) / 10;

  const dewPointCurrent =
    dewPoints[currentHourIndex] ?? computeMagnusDewPointC(c.temperature_2m, c.relative_humidity_2m);
  const wetBulbCurrent =
    wetBulbs[currentHourIndex] ?? computeStullWetBulbC(c.temperature_2m, c.relative_humidity_2m);
  const uvModel = uvs[currentHourIndex] ?? baseAqi.aq_uv_index ?? (c.is_day ? 4 : 0);
  const uvClearCurrent = uvClearSkies[currentHourIndex] ?? uvModel;
  const vpdCurrent = Math.round((vpds[currentHourIndex] ?? 0.8) * 100) / 100;
  const et0Day = dEt0[todayIndex] ?? evap24hSum;
  const shortwaveCurrent = Math.round(shortwaveRads[currentHourIndex] ?? 0);
  const snowNowCm = Math.round((snowfalls[currentHourIndex] ?? c.snowfall ?? 0) * 10) / 10;
  const visModelKm = Math.round(((visibilities[currentHourIndex] ?? 10000) / 1000) * 10) / 10;

  // Cross-API meteorological consensus layer (station guardrails + dry-ground precip gate + canonical labels)
  const consensus = resolveCurrentConsensus({
    lat,
    lon,
    omCurrent: c,
    weatherApiCur,
    visModelKm,
  });

  const {
    hasStation,
    useStation,
    liveTemp,
    liveFeelsLike,
    liveHumidity,
    liveWindSpeed,
    liveWindDir,
    liveWindGusts,
    livePressureMsl,
    liveVisibilityKm,
    liveCloudCover,
    liveIsDay,
    livePrecipMm,
    liveWeatherCode,
    liveMapped,
    liveAtmosphereEffect,
    isActuallyPrecipitating,
    verification,
  } = consensus;

  const liveDewPoint =
    useStation && typeof weatherApiCur.dewpoint_c === 'number'
      ? weatherApiCur.dewpoint_c
      : useStation
      ? computeMagnusDewPointC(liveTemp, liveHumidity)
      : dewPointCurrent;
  const liveWetBulb = useStation ? computeStullWetBulbC(liveTemp, liveHumidity) : wetBulbCurrent;
  const liveUvIndex =
    useStation && typeof weatherApiCur.uv === 'number' ? weatherApiCur.uv : uvModel;

  const liveConditionText = liveMapped.description;
  const liveSlug = liveMapped.slug;
  const liveBeaufort = getBeaufortScale(liveWindSpeed);
  const liveCardinal = getWindCardinal(liveWindDir);

  // Keep Diurnal Phase & Daylight Progress aligned to location local time
  const stationLocalIso =
    useStation && weatherApiCur._localtime ? String(weatherApiCur._localtime).replace(' ', 'T') : c.time;
  const calibratedDiurnal = calculateDiurnalPhase(
    stationLocalIso,
    dSunrises[todayIndex],
    dSunsets[todayIndex]
  );

  const aqiPayload = buildAqiPayload(
    baseAqi,
    weatherApiCur,
    waqiData,
    hasStation,
    consensus.stationDistanceKm,
    c.time
  );

  const coreCurrent = {
    temp: Math.round(liveTemp * 10) / 10,
    feels_like: Math.round(liveFeelsLike * 10) / 10,
    humidity: Math.round(liveHumidity),
    dew_point: Math.round(liveDewPoint * 10) / 10,
    wet_bulb_temp: Math.round(liveWetBulb * 10) / 10,
    vapour_pressure_deficit: vpdCurrent,
    wind_speed: Math.round(liveWindSpeed * 10) / 10,
    wind_direction: Math.round(liveWindDir),
    wind_gusts: Math.round(liveWindGusts * 10) / 10,
    pressure_msl: Math.round(livePressureMsl),
    visibility: Math.round(liveVisibilityKm * 10) / 10,
    uv_index: Math.round(liveUvIndex * 10) / 10,
    cloud_cover: Math.round(liveCloudCover),
    precip_mm: Math.round(livePrecipMm * 100) / 100,
    weather_code: liveWeatherCode,
    atmosphere_effect: liveAtmosphereEffect,
    condition: liveConditionText,
    weather_label: liveConditionText,
    condition_slug: liveSlug,
    is_day: liveIsDay,
    time: stationLocalIso,
    local_time: stationLocalIso,
    observed_time: useStation ? weatherApiCur.last_updated || stationLocalIso : c.time,
    source: useStation ? 'Live Weather Station' : 'Model Estimate',
    timezone: resolvedTz,
    elevation: om.elevation ?? 0,
    verification,
  };

  // Invariant 1: Today's daily High/Low strictly encloses the live current temperature (exact float + °C/°F rounding)
  if (forecast10Days.length > 0) {
    const curHigh = Math.max(Number(forecast10Days[0].temp_max ?? coreCurrent.temp), coreCurrent.temp);
    const curLow = Math.min(Number(forecast10Days[0].temp_min ?? coreCurrent.temp), coreCurrent.temp);
    forecast10Days[0].temp_max = Math.round(curHigh * 10) / 10;
    forecast10Days[0].temp_min = Math.round(curLow * 10) / 10;
  }
  const lockedTodayHigh = Math.max(todayHighVal, coreCurrent.temp);
  const lockedTodayVsAvgDelta =
    pastHighCount > 0 ? Math.round((lockedTodayHigh - tenDayAvgHigh) * 10) / 10 : todayVsAvgDelta;

  // Invariant 2: Lock hourly[0] ("Now") strictly to verified current reading
  if (hourly.length > 0) {
    hourly[0] = {
      ...hourly[0],
      temp: coreCurrent.temp,
      feels_like: coreCurrent.feels_like,
      humidity: coreCurrent.humidity,
      dew_point: coreCurrent.dew_point,
      wet_bulb_temp: coreCurrent.wet_bulb_temp,
      precip_mm: Math.round(livePrecipMm * 10) / 10,
      weather_code: coreCurrent.weather_code,
      wind_speed: coreCurrent.wind_speed,
      wind_gusts: coreCurrent.wind_gusts,
      wind_direction: coreCurrent.wind_direction,
      uv_index: coreCurrent.uv_index,
      cloud_cover: coreCurrent.cloud_cover,
    };
  }

  if (minutely15.length > 0 && !isActuallyPrecipitating) {
    minutely15[0] = {
      ...minutely15[0],
      precipitation: 0,
      rain: 0,
      snowfall: 0,
      weather_code: coreCurrent.weather_code,
      wind_speed: coreCurrent.wind_speed,
    };
  }

  const advisory = buildHumanComfortAndTags({
    temp: coreCurrent.temp,
    wetBulb: coreCurrent.wet_bulb_temp,
    humidity: coreCurrent.humidity,
    uvIndex: coreCurrent.uv_index,
    precipProb: rainProbs[currentHourIndex] ?? 0,
    precipitation: livePrecipMm,
    windSpeed: coreCurrent.wind_speed,
    usAqi: aqiPayload.us_aqi,
    conditionSlug: liveSlug,
    isDay: liveIsDay === 1,
  });

  const alerts = buildSevereAlerts({
    feelsLike: coreCurrent.feels_like,
    wetBulb: coreCurrent.wet_bulb_temp,
    weatherCode: liveWeatherCode,
    cape: capes[currentHourIndex] ?? 0,
    windGusts: coreCurrent.wind_gusts,
    usAqi: aqiPayload.us_aqi,
    currentPrecip: livePrecipMm,
    nextHours: hourly,
  });

  // Invariant 3: Dry gate guarantees rain/showers fields match atmosphere_effect
  const isDryNow = !isActuallyPrecipitating;

  const weatherPayload = {
    fetched_at: new Date().toISOString(),
    model_updated_time: c.time,
    current: coreCurrent,
    diurnal_phase: {
      code: calibratedDiurnal.phase,
      label: calibratedDiurnal.label,
      solar_progress: calibratedDiurnal.solar_progress,
      lunar_phase: moon.fraction,
      lunar_illumination: moon.illumination,
      lunar_name: moon.name,
    },
    wind: {
      wind_speed: coreCurrent.wind_speed,
      wind_gusts: coreCurrent.wind_gusts,
      wind_direction: coreCurrent.wind_direction,
      wind_cardinal: liveCardinal,
      beaufort_label: liveBeaufort.label,
      beaufort_number: liveBeaufort.number,
    },
    precipitation: {
      precipitation: Math.round(livePrecipMm * 10) / 10,
      precip_24h_total: Math.round(precip24hSum * 10) / 10,
      rain: isDryNow ? 0 : Math.round((useStation ? livePrecipMm : (c.rain ?? livePrecipMm)) * 10) / 10,
      showers: isDryNow ? 0 : Math.round((c.showers ?? 0) * 10) / 10,
      snowfall: liveAtmosphereEffect === 'snow' ? Math.round((c.snowfall ?? 0) * 10) / 10 : 0,
      snow_depth_cm: snowNowCm,
      precip_prob: Math.round(rainProbs[currentHourIndex] ?? 0),
      cloud_cover: coreCurrent.cloud_cover,
      cloud_low: Math.round(cloudLows[currentHourIndex] ?? 0),
      cloud_mid: Math.round(cloudMids[currentHourIndex] ?? 0),
      cloud_high: Math.round(cloudHighs[currentHourIndex] ?? 0),
      cape: Math.round(capes[currentHourIndex] ?? 0),
      freezing_level_height: Math.round(freezingLevels[currentHourIndex] ?? 2500),
    },
    atmosphere: {
      pressure_msl: coreCurrent.pressure_msl,
      surface_pressure: Math.round(c.surface_pressure ?? coreCurrent.pressure_msl ?? 1013),
      pressure_trend: pressureTrend,
      visibility: coreCurrent.visibility,
      evapotranspiration: Math.round(et0Day * 10) / 10,
    },
    solar: {
      uv_index: coreCurrent.uv_index,
      uv_clear_sky: Math.round(uvClearCurrent * 10) / 10,
      uv_max: Math.round((dUvMax[todayIndex] ?? 6) * 10) / 10,
      shortwave_radiation: shortwaveCurrent,
      sunshine_hours: sunshineHours,
      sunrise: todaySunrise,
      sunset: todaySunset,
      solar_noon: solarNoon,
      golden_hour_start: goldenHourStart,
      daylight_duration_seconds: dlSeconds,
      daylight_duration_text: `${dlHours}h ${dlMins}m`,
    },
    aqi: aqiPayload,
    minutely15,
    hourly,
    daily: forecast10Days,
    forecast10Days,
    past10Days,
    ten_day_avg_high: tenDayAvgHigh,
    today_vs_avg_delta: lockedTodayVsAvgDelta,
    alerts,
    advisory,
    summary: advisory.comfort_summary,
  };

  setBoundedCache(
    weatherCache,
    cacheKey,
    { timestamp: Date.now(), data: weatherPayload },
    MAX_WEATHER_CACHE_ENTRIES
  );
  return { ...weatherPayload, cached: false };
}

// 3. Complete Meteorological & Air Quality Telemetry (Hybrid Station + best_match)
async function fetchWeather(lat, lon, timezone = 'auto', forceRefresh = false) {
  const cacheKey = getWeatherCacheKey(lat, lon);
  const cached = weatherCache.get(cacheKey);
  const ageMs = cached ? Date.now() - cached.timestamp : Infinity;

  if (!forceRefresh && cached) {
    if (!cached.data?.degraded && ageMs < WEATHER_CACHE_TTL_MS) {
      return { ...cached.data, cached: true };
    }
    if (ageMs < WEATHER_SWR_TTL_MS) {
      coalesceInFlight(inFlightWeather, cacheKey, () =>
        executeWeatherFetch(lat, lon, timezone, cacheKey, false, cached)
      ).catch((err) => {
        console.warn(`[Weather SWR] background refresh failed for ${cacheKey}:`, err.message);
      });
      return { ...cached.data, cached: true, stale: Boolean(cached.data?.degraded) };
    }
  }

  return coalesceInFlight(inFlightWeather, cacheKey, () =>
    executeWeatherFetch(lat, lon, timezone, cacheKey, forceRefresh, cached)
  );
}

module.exports = {
  reverseGeocode,
  fetchWeather,
  normalizeDistrict,
  buildDeduplicatedSubtitle,
  mapWmoCode,
  deriveDrySkyWmo,
};
