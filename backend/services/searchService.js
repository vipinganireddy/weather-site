const { fetchUpstream, coalesceInFlight, formatUpstreamError } = require('./upstreamFetch');
const {
  reverseGeocode,
  normalizeDistrict,
  buildDeduplicatedSubtitle,
} = require('./weatherService');

const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 500;
const ENGINE_TIMEOUT_MS = 8000;
const MAX_RESULTS = 10;

// In-memory 15-minute LRU cache keyed by normalized query
const searchCache = new Map();
const inFlightSearch = new Map();

const CAMERA_PROFILES = {
  poi: { targetZoom: 16.2, targetPitch: 52, categoryLabel: 'Landmark', precisionRank: 5 },
  building: { targetZoom: 16.2, targetPitch: 52, categoryLabel: 'Building', precisionRank: 5 },
  campus: { targetZoom: 16.2, targetPitch: 52, categoryLabel: 'Campus', precisionRank: 5 },
  address: { targetZoom: 16.2, targetPitch: 52, categoryLabel: 'Address', precisionRank: 5 },
  street: { targetZoom: 16.2, targetPitch: 52, categoryLabel: 'Street', precisionRank: 4 },
  coordinate: { targetZoom: 16.0, targetPitch: 52, categoryLabel: 'Coordinates', precisionRank: 6 },
  neighborhood: { targetZoom: 14.6, targetPitch: 46, categoryLabel: 'Neighborhood', precisionRank: 3 },
  village: { targetZoom: 14.6, targetPitch: 46, categoryLabel: 'Village', precisionRank: 3 },
  locality: { targetZoom: 14.6, targetPitch: 46, categoryLabel: 'Locality', precisionRank: 3 },
  postal: { targetZoom: 14.6, targetPitch: 46, categoryLabel: 'Postal', precisionRank: 3 },
  city: { targetZoom: 13.0, targetPitch: 42, categoryLabel: 'City', precisionRank: 2 },
  town: { targetZoom: 13.0, targetPitch: 42, categoryLabel: 'Town', precisionRank: 2 },
  region: { targetZoom: 9.8, targetPitch: 30, categoryLabel: 'Region', precisionRank: 1 },
  state: { targetZoom: 8.2, targetPitch: 30, categoryLabel: 'State', precisionRank: 1 },
  country: { targetZoom: 6.8, targetPitch: 30, categoryLabel: 'Country', precisionRank: 0 },
};

const POI_OR_ADDRESS_TYPES = new Set(['poi', 'building', 'campus', 'address', 'street', 'coordinate']);
const SETTLEMENT_TYPES = new Set(['city', 'town', 'village', 'neighborhood', 'locality', 'postal']);
const BROAD_REGION_TYPES = new Set(['region', 'state', 'country']);

// ArcGIS returns ISO-3166 alpha-3 codes (ARE, IND, GBR, ...); map common codes + Intl fallback
const ISO3_TO_ISO2 = {
  AFG: 'AF', ALB: 'AL', DZA: 'DZ', AND: 'AD', AGO: 'AO', ARG: 'AR', ARM: 'AM', AUS: 'AU',
  AUT: 'AT', AZE: 'AZ', BHS: 'BS', BHR: 'BH', BGD: 'BD', BLR: 'BY', BEL: 'BE', BLZ: 'BZ',
  BTN: 'BT', BOL: 'BO', BIH: 'BA', BWA: 'BW', BRA: 'BR', BRN: 'BN', BGR: 'BG', KHM: 'KH',
  CMR: 'CM', CAN: 'CA', CHL: 'CL', CHN: 'CN', COL: 'CO', CRI: 'CR', HRV: 'HR', CUB: 'CU',
  CYP: 'CY', CZE: 'CZ', DNK: 'DK', DOM: 'DO', ECU: 'EC', EGY: 'EG', SLV: 'SV', EST: 'EE',
  ETH: 'ET', FIN: 'FI', FRA: 'FR', GEO: 'GE', DEU: 'DE', GHA: 'GH', GRC: 'GR', GRL: 'GL',
  GTM: 'GT', HND: 'HN', HKG: 'HK', HUN: 'HU', ISL: 'IS', IND: 'IN', IDN: 'ID', IRN: 'IR',
  IRQ: 'IQ', IRL: 'IE', ISR: 'IL', ITA: 'IT', JAM: 'JM', JPN: 'JP', JOR: 'JO', KAZ: 'KZ',
  KEN: 'KE', KWT: 'KW', KGZ: 'KG', LAO: 'LA', LVA: 'LV', LBN: 'LB', LBY: 'LY', LTU: 'LT',
  LUX: 'LU', MAC: 'MO', MYS: 'MY', MDV: 'MV', MLT: 'MT', MEX: 'MX', MDA: 'MD', MCO: 'MC',
  MNG: 'MN', MNE: 'ME', MAR: 'MA', MOZ: 'MZ', MMR: 'MM', NAM: 'NA', NPL: 'NP', NLD: 'NL',
  NZL: 'NZ', NIC: 'NI', NGA: 'NG', PRK: 'KP', MKD: 'MK', NOR: 'NO', OMN: 'OM', PAK: 'PK',
  PAN: 'PA', PRY: 'PY', PER: 'PE', PHL: 'PH', POL: 'PL', PRT: 'PT', PRI: 'PR', QAT: 'QA',
  ROU: 'RO', RUS: 'RU', RWA: 'RW', SAU: 'SA', SEN: 'SN', SRB: 'RS', SGP: 'SG', SVK: 'SK',
  SVN: 'SI', ZAF: 'ZA', KOR: 'KR', ESP: 'ES', LKA: 'LK', SDN: 'SD', SWE: 'SE', CHE: 'CH',
  SYR: 'SY', TWN: 'TW', TJK: 'TJ', TZA: 'TZ', THA: 'TH', TUN: 'TN', TUR: 'TR', TKM: 'TM',
  UGA: 'UG', UKR: 'UA', ARE: 'AE', GBR: 'GB', USA: 'US', URY: 'UY', UZB: 'UZ', VAT: 'VA',
  VEN: 'VE', VNM: 'VN', YEM: 'YE', ZMB: 'ZM', ZWE: 'ZW',
};

let regionDisplayNames = null;
try {
  regionDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  regionDisplayNames = null;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function tokenize(str) {
  return normalizeAscii(str)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLon = toRad(Number(lon2) - Number(lon1));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(Number(lat1))) *
      Math.cos(toRad(Number(lat2))) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveCountryMeta(countryOrCode, explicitIso2 = '') {
  const raw = String(countryOrCode || '').trim();
  const iso2Candidate = String(explicitIso2 || '').trim().toUpperCase();
  let iso2 = iso2Candidate.length === 2 ? iso2Candidate : '';

  if (!iso2 && raw.length === 3) {
    iso2 = ISO3_TO_ISO2[raw.toUpperCase()] || '';
  } else if (!iso2 && raw.length === 2) {
    iso2 = raw.toUpperCase();
  }

  let countryName = raw;
  if ((!countryName || countryName.length <= 3) && iso2 && regionDisplayNames) {
    try {
      countryName = regionDisplayNames.of(iso2) || countryName;
    } catch {
      // Keep fallback countryName
    }
  }

  return {
    country: countryName,
    country_code: iso2,
  };
}

function getCachedSearch(key) {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp >= SEARCH_CACHE_TTL_MS) {
    searchCache.delete(key);
    return null;
  }
  // LRU refresh
  searchCache.delete(key);
  searchCache.set(key, entry);
  return entry.data;
}

function setCachedSearch(key, data) {
  if (searchCache.has(key)) {
    searchCache.delete(key);
  }
  searchCache.set(key, { timestamp: Date.now(), data });
  if (searchCache.size > SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey !== undefined) {
      searchCache.delete(oldestKey);
    }
  }
}

function normalizeExtent(rawExtent) {
  if (!rawExtent) return null;
  if (Array.isArray(rawExtent) && rawExtent.length === 4) {
    const nums = rawExtent.map(Number);
    if (nums.every(Number.isFinite)) {
      return [
        Math.min(nums[0], nums[2]),
        Math.min(nums[1], nums[3]),
        Math.max(nums[0], nums[2]),
        Math.max(nums[1], nums[3]),
      ];
    }
  }
  if (
    typeof rawExtent === 'object' &&
    ['xmin', 'ymin', 'xmax', 'ymax'].every((k) => Number.isFinite(Number(rawExtent[k])))
  ) {
    return [
      Math.min(Number(rawExtent.xmin), Number(rawExtent.xmax)),
      Math.min(Number(rawExtent.ymin), Number(rawExtent.ymax)),
      Math.max(Number(rawExtent.xmin), Number(rawExtent.xmax)),
      Math.max(Number(rawExtent.ymin), Number(rawExtent.ymax)),
    ];
  }
  return null;
}

function computeRegionZoomFromExtent(extent, fallbackZoom = 9.5) {
  if (!extent || extent.length !== 4) {
    return Math.round(clamp(fallbackZoom, 6.5, 11.2) * 10) / 10;
  }
  const lonSpan = Math.abs(extent[2] - extent[0]);
  const latSpan = Math.abs(extent[3] - extent[1]);
  const span = Math.max(lonSpan, latSpan * 1.35, 0.01);
  const raw = Math.log2(360 / span) + 0.35;
  return Math.round(clamp(raw, 6.5, 11.2) * 10) / 10;
}

function resolveCameraFraming(placeType, extent) {
  const profile = CAMERA_PROFILES[placeType] || CAMERA_PROFILES.locality;
  let targetZoom = profile.targetZoom;
  if (BROAD_REGION_TYPES.has(placeType)) {
    targetZoom = computeRegionZoomFromExtent(extent, profile.targetZoom);
  }
  return {
    targetZoom,
    targetPitch: profile.targetPitch,
    categoryLabel: profile.categoryLabel,
    precisionRank: profile.precisionRank,
  };
}

/**
 * Parses decimal GPS pairs ("25.1312, 55.4195", "25.1312 55.4195", "33.8688 S, 151.2093 E")
 * and DMS strings ("25°07'52.3\"N 55°25'10.2\"E") at 0ms with full precision.
 */
function parseRawCoordinates(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q) return null;

  // 1. Decimal coordinate format with optional degree symbol and N/S/E/W
  const decRegex =
    /^\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*(?:,|(?:\s+))\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i;
  const decMatch = q.match(decRegex);
  if (decMatch) {
    let lat = Number(decMatch[1]);
    let lon = Number(decMatch[3]);
    const ns = decMatch[2]?.toUpperCase();
    const ew = decMatch[4]?.toUpperCase();
    if (ns === 'S') lat = -Math.abs(lat);
    if (ns === 'N') lat = Math.abs(lat);
    if (ew === 'W') lon = -Math.abs(lon);
    if (ew === 'E') lon = Math.abs(lon);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return { lat, lon };
    }
  }

  // 2. Degrees / Minutes / Seconds (DMS) format
  const dmsRegex =
    /^\s*([+-]?\d{1,3})\s*[°º]\s*(\d{1,2})\s*[′']\s*(?:(\d{1,2}(?:\.\d+)?)\s*[″"]?\s*)?([NS])\s*[,;\s]*([+-]?\d{1,3})\s*[°º]\s*(\d{1,2})\s*[′']\s*(?:(\d{1,2}(?:\.\d+)?)\s*[″"]?\s*)?([EW])\s*$/i;
  const dmsMatch = q.match(dmsRegex);
  if (dmsMatch) {
    const latDeg = Math.abs(Number(dmsMatch[1]));
    const latMin = Number(dmsMatch[2]);
    const latSec = Number(dmsMatch[3] || 0);
    const ns = dmsMatch[4].toUpperCase();

    const lonDeg = Math.abs(Number(dmsMatch[5]));
    const lonMin = Number(dmsMatch[6]);
    const lonSec = Number(dmsMatch[7] || 0);
    const ew = dmsMatch[8].toUpperCase();

    if (latMin >= 60 || latSec >= 60 || lonMin >= 60 || lonSec >= 60) {
      return null;
    }

    let lat = latDeg + latMin / 60 + latSec / 3600;
    let lon = lonDeg + lonMin / 60 + lonSec / 3600;
    if (ns === 'S') lat = -lat;
    if (ew === 'W') lon = -lon;

    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return { lat, lon };
    }
  }

  return null;
}

function classifyArcGisPlaceType(attrs = {}) {
  const addrType = String(attrs.Addr_type || '').toLowerCase();
  const type = String(attrs.Type || '').toLowerCase();

  if (addrType === 'pointaddress' || addrType === 'subaddress') return 'address';
  if (addrType === 'streetaddress' || addrType === 'streetint' || addrType === 'streetname') {
    return 'street';
  }
  if (addrType === 'postal' || addrType === 'postalext' || addrType === 'postalloc') {
    return 'postal';
  }
  if (addrType === 'poi') {
    if (/university|college|school|campus|academy|institute/.test(type)) return 'campus';
    if (
      /building|tower|skyscraper|mall|hotel|hospital|stadium|museum|palace|temple|mosque/.test(
        type
      )
    ) {
      return 'building';
    }
    return 'poi';
  }

  if (type === 'city' || type === 'capital' || type === 'national capital') return 'city';
  if (type === 'town') return 'town';
  if (type === 'village' || type === 'hamlet') return 'village';
  if (type === 'neighborhood' || type === 'neighbourhood') return 'neighborhood';
  if (type === 'state' || type === 'province' || type === 'region') return 'state';
  if (type === 'country') return 'country';
  if (addrType === 'subadmin' || addrType === 'admin' || type === 'county') return 'region';
  if (type === 'district') return 'locality';
  return addrType === 'locality' ? 'locality' : 'poi';
}

function classifyPhotonPlaceType(props = {}) {
  const osmKey = String(props.osm_key || '').toLowerCase();
  const osmValue = String(props.osm_value || '').toLowerCase();
  const photonType = String(props.type || '').toLowerCase();

  if (['university', 'college', 'school'].includes(osmValue)) return 'campus';
  if (osmKey === 'building' || ['skyscraper', 'castle', 'palace', 'stadium'].includes(osmValue)) {
    return 'building';
  }
  if (['bus_stop', 'platform', 'stop_position'].includes(osmValue)) {
    return 'poi';
  }
  if (
    ['tourism', 'historic', 'amenity', 'leisure', 'aeroway', 'natural', 'railway', 'shop', 'office', 'man_made'].includes(
      osmKey
    )
  ) {
    return 'poi';
  }
  if (osmValue === 'postcode' || osmValue === 'postal_code') return 'postal';
  if (['village', 'hamlet', 'isolated_dwelling'].includes(osmValue)) return 'village';
  if (
    ['neighbourhood', 'neighborhood', 'quarter', 'suburb', 'residential'].includes(osmValue) ||
    photonType === 'locality'
  ) {
    return 'neighborhood';
  }
  if (osmValue === 'town') return 'town';
  if (osmValue === 'city' || osmValue === 'municipality' || osmValue === 'metropolis') return 'city';
  if (osmValue === 'country' || photonType === 'country') return 'country';
  if (['state', 'province', 'region'].includes(osmValue) || photonType === 'state') return 'state';
  if (
    ['district', 'borough', 'county', 'subdistrict'].includes(osmValue) ||
    ['district', 'county'].includes(photonType) ||
    (osmKey === 'boundary' && osmValue === 'administrative')
  ) {
    return 'region';
  }
  if (props.housenumber && props.street) return 'address';
  if (osmKey === 'highway' || photonType === 'street') return 'street';
  if (photonType === 'house') return 'address';
  if (photonType === 'city') return 'city';
  return 'locality';
}

function classifyNominatimPlaceType(item = {}) {
  const cls = String(item.class || item.category || '').toLowerCase();
  const type = String(item.type || '').toLowerCase();
  const addrType = String(item.addresstype || '').toLowerCase();

  if (['university', 'college', 'school', 'campus'].includes(type)) return 'campus';
  if (cls === 'building' || ['building', 'skyscraper', 'castle', 'palace'].includes(type)) {
    return 'building';
  }
  if (
    ['tourism', 'historic', 'amenity', 'leisure', 'aeroway', 'shop', 'office', 'man_made', 'natural'].includes(
      cls
    )
  ) {
    return 'poi';
  }
  if (addrType === 'postcode' || type === 'postcode') return 'postal';
  if (cls === 'highway' || addrType === 'road') return 'street';
  if (item.address?.house_number && item.address?.road) return 'address';
  if (['village', 'hamlet', 'isolated_dwelling'].includes(type) || addrType === 'village') {
    return 'village';
  }
  if (
    ['suburb', 'neighbourhood', 'quarter', 'residential'].includes(type) ||
    ['suburb', 'neighbourhood', 'quarter'].includes(addrType)
  ) {
    return 'neighborhood';
  }
  if (type === 'town' || addrType === 'town') return 'town';
  if (type === 'city' || addrType === 'city' || addrType === 'municipality') return 'city';
  if (type === 'country' || addrType === 'country') return 'country';
  if (type === 'state' || addrType === 'state' || addrType === 'province') return 'state';
  if (cls === 'boundary' || addrType === 'county' || addrType === 'region' || addrType === 'district') {
    return 'region';
  }
  return 'locality';
}

// Engine A: Esri ArcGIS World Geocoding Service (rooftop precision, zero key when forStorage=false)
async function searchWithArcGis(query) {
  const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?SingleLine=${encodeURIComponent(
    query
  )}&f=json&outFields=PlaceName,Place_addr,City,Subregion,Region,Country,Addr_type,Type,Match_addr&locationType=rooftop&maxLocations=10&forStorage=false`;

  const res = await fetchUpstream(url, {
    provider: 'ArcGIS Geocoding',
    timeoutMs: ENGINE_TIMEOUT_MS,
    retries: 1,
    backoffMs: 250,
    headers: { Accept: 'application/json' },
  });

  const candidates = Array.isArray(res.data?.candidates) ? res.data.candidates : [];
  const items = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const cand = candidates[idx];
    const lat = Number(cand.location?.y);
    const lon = Number(cand.location?.x);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const attrs = cand.attributes || {};
    const name = String(attrs.PlaceName || cand.address || attrs.Match_addr || '').trim();
    if (!name) continue;

    const placeType = classifyArcGisPlaceType(attrs);
    const extent = normalizeExtent(cand.extent);
    const framing = resolveCameraFraming(placeType, extent);
    const { country, country_code } = resolveCountryMeta(attrs.Country);

    const subtitle =
      buildDeduplicatedSubtitle(name, [
        attrs.City,
        attrs.Subregion,
        attrs.Region,
        country,
      ]) || framing.categoryLabel;

    const fullAddress =
      buildDeduplicatedSubtitle('', [attrs.PlaceName, attrs.Place_addr, country]) ||
      cand.address ||
      subtitle;

    const rawType = String(attrs.Type || '');
    const isFoodPoi =
      placeType === 'poi' &&
      /food|restaurant|cafe|coffee|bakery|fast food|bar|pub/i.test(rawType);

    items.push({
      id: `arcgis-${placeType}-${idx}-${lat.toFixed(6)}-${lon.toFixed(6)}`,
      name,
      subtitle,
      fullAddress,
      lat,
      lon,
      placeType,
      categoryLabel: framing.categoryLabel,
      targetZoom: framing.targetZoom,
      targetPitch: framing.targetPitch,
      extent,
      source: 'arcgis',
      type: framing.categoryLabel,
      district: attrs.Subregion || null,
      state: attrs.Region || null,
      country,
      country_code,
      timezone: 'auto',
      _precisionRank: framing.precisionRank,
      _engineScore: Number(cand.score || 0),
      _engineIdx: idx,
      _isFoodPoi: isFoodPoi,
      _population: 0,
    });
  }

  return items;
}

// Engine B: Photon by Komoot (OpenStreetMap villages, campuses, landmarks, streets)
async function searchWithPhoton(query) {
  const url = `https://photon.komoot.io/api?q=${encodeURIComponent(query)}&limit=10&lang=en`;
  const res = await fetchUpstream(url, {
    provider: 'Photon Geocoding',
    timeoutMs: ENGINE_TIMEOUT_MS,
    retries: 1,
    backoffMs: 250,
    headers: {
      'User-Agent': 'AtmosWeatherApp/1.0',
      Accept: 'application/json',
    },
  });

  const features = Array.isArray(res.data?.features) ? res.data.features : [];
  const items = [];

  for (let idx = 0; idx < features.length; idx++) {
    const feat = features[idx];
    const coords = feat.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;

    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const props = feat.properties || {};
    const streetLabel =
      props.housenumber && props.street
        ? `${props.housenumber} ${props.street}`
        : props.street || null;

    const name = String(
      props.name ||
        props.city ||
        streetLabel ||
        props.district ||
        props.county ||
        props.state ||
        props.country ||
        ''
    ).trim();
    if (!name) continue;

    const placeType = classifyPhotonPlaceType(props);
    const extent = normalizeExtent(props.extent);
    const framing = resolveCameraFraming(placeType, extent);
    const { country, country_code } = resolveCountryMeta(props.country, props.countrycode);

    const subtitle =
      buildDeduplicatedSubtitle(name, [
        props.district || props.locality,
        props.city,
        props.county,
        props.state,
        country,
      ]) || framing.categoryLabel;

    const fullAddress =
      buildDeduplicatedSubtitle('', [
        name,
        streetLabel,
        props.district || props.locality,
        props.city,
        props.county,
        props.state,
        props.postcode,
        country,
      ]) || subtitle;

    const osmVal = String(props.osm_value || '').toLowerCase();
    const osmKey = String(props.osm_key || '').toLowerCase();
    const isFoodPoi =
      osmKey === 'amenity' &&
      ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court'].includes(osmVal);
    const isMinorTransit =
      ['bus_stop', 'platform', 'stop_position'].includes(osmVal) ||
      (osmKey === 'railway' && ['station', 'halt', 'tram_stop'].includes(osmVal));

    // Extra precision bump for OSM rooftop buildings/ways over coarse nodes
    const wayBoost = props.osm_type === 'W' || props.osm_type === 'R' ? 0.3 : 0;

    items.push({
      id: `photon-${props.osm_type || 'N'}-${props.osm_id || idx}-${lat.toFixed(6)}-${lon.toFixed(6)}`,
      name,
      subtitle,
      fullAddress,
      lat,
      lon,
      placeType,
      categoryLabel: framing.categoryLabel,
      targetZoom: framing.targetZoom,
      targetPitch: framing.targetPitch,
      extent,
      source: 'photon',
      type: framing.categoryLabel,
      district: props.district || props.county || null,
      state: props.state || null,
      country,
      country_code,
      timezone: 'auto',
      _precisionRank: framing.precisionRank + wayBoost,
      _engineScore: 90 - idx * 3,
      _engineIdx: idx,
      _isFoodPoi: isFoodPoi,
      _isMinorTransit: isMinorTransit,
      _population: 0,
    });
  }

  return items;
}

// Engine C: Open-Meteo Geocoding (major cities + accurate population & timezone metadata)
async function searchWithOpenMeteo(query) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    query
  )}&count=8&language=en&format=json`;
  const res = await fetchUpstream(url, {
    provider: 'Open-Meteo Geocoding',
    timeoutMs: ENGINE_TIMEOUT_MS,
    retries: 1,
    backoffMs: 250,
  });
  const results = Array.isArray(res.data?.results) ? res.data.results : [];
  const items = [];

  for (let idx = 0; idx < results.length; idx++) {
    const item = results[idx];
    const lat = Number(item.latitude);
    const lon = Number(item.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const name = String(item.name || '').trim();
    if (!name) continue;

    const fc = String(item.feature_code || '').toUpperCase();
    // Skip obscure non-settlement relief points unless nothing else exists
    let placeType = 'city';
    if (fc === 'PPLX') placeType = 'neighborhood';
    else if (fc === 'ADM1') placeType = 'state';
    else if (fc === 'ADM2' || fc === 'ADM3') placeType = 'region';
    else if (fc.startsWith('PCL')) placeType = 'country';
    else if (fc === 'PPL' && (!item.population || item.population < 12000)) placeType = 'village';

    const framing = resolveCameraFraming(placeType, null);
    const { country, country_code } = resolveCountryMeta(item.country, item.country_code);
    const district = normalizeDistrict(item.admin2, item.admin3, country_code);
    const state = item.admin1 || null;

    const subtitle =
      buildDeduplicatedSubtitle(name, [district, state, country]) ||
      country ||
      framing.categoryLabel;

    items.push({
      id: `open-meteo-${item.id || idx}-${lat.toFixed(6)}-${lon.toFixed(6)}`,
      name,
      subtitle,
      fullAddress: [name, subtitle].filter(Boolean).join(', '),
      lat,
      lon,
      placeType,
      categoryLabel: framing.categoryLabel,
      targetZoom: framing.targetZoom,
      targetPitch: framing.targetPitch,
      extent: null,
      source: 'open-meteo',
      type: framing.categoryLabel,
      district,
      state,
      country,
      country_code,
      timezone: item.timezone || 'auto',
      // Lower tie-break precisionRank than ArcGIS/Photon city centers so Open-Meteo enriches centroids rather than pulling downtown landmarks into deserts
      _precisionRank: framing.precisionRank - 0.5,
      _engineScore: 78 - idx * 4,
      _engineIdx: idx,
      _isFoodPoi: false,
      _population: Number(item.population || 0),
    });
  }

  return items;
}

// Engine D: OpenStreetMap Nominatim fallback (only when A+B+C yield < 3 strong matches)
async function searchWithNominatim(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&extratags=1&limit=8&q=${encodeURIComponent(
    query
  )}`;
  const res = await fetchUpstream(url, {
    provider: 'Nominatim Search',
    timeoutMs: ENGINE_TIMEOUT_MS,
    retries: 1,
    backoffMs: 250,
    headers: {
      'User-Agent': 'AtmosWeatherApp/1.0',
      'Accept-Language': 'en',
      Accept: 'application/json',
    },
  });

  const rows = Array.isArray(res.data) ? res.data : [];
  const items = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const addr = row.address || {};
    const name = String(
      row.name ||
        addr.amenity ||
        addr.building ||
        addr.tourism ||
        addr.city ||
        addr.town ||
        addr.village ||
        addr.suburb ||
        addr.road ||
        row.display_name?.split(',')[0] ||
        ''
    ).trim();
    if (!name) continue;

    const placeType = classifyNominatimPlaceType(row);
    // Nominatim boundingbox order: [southLat, northLat, westLon, eastLon]
    const rawBox = Array.isArray(row.boundingbox) && row.boundingbox.length === 4
      ? [row.boundingbox[2], row.boundingbox[0], row.boundingbox[3], row.boundingbox[1]]
      : null;
    const extent = normalizeExtent(rawBox);
    const framing = resolveCameraFraming(placeType, extent);
    const { country, country_code } = resolveCountryMeta(addr.country, addr.country_code);
    const city = addr.city || addr.town || addr.municipality || addr.village || null;
    const district = addr.suburb || addr.neighbourhood || addr.county || addr.state_district || null;
    const state = addr.state || addr.region || null;

    const subtitle =
      buildDeduplicatedSubtitle(name, [district, city, state, country]) || framing.categoryLabel;

    items.push({
      id: `nominatim-${row.osm_type || 'N'}-${row.osm_id || idx}-${lat.toFixed(6)}-${lon.toFixed(6)}`,
      name,
      subtitle,
      fullAddress: row.display_name || subtitle,
      lat,
      lon,
      placeType,
      categoryLabel: framing.categoryLabel,
      targetZoom: framing.targetZoom,
      targetPitch: framing.targetPitch,
      extent,
      source: 'nominatim',
      type: framing.categoryLabel,
      district,
      state,
      country,
      country_code,
      timezone: 'auto',
      _precisionRank: framing.precisionRank + (row.osm_type === 'way' || row.osm_type === 'relation' ? 0.25 : 0),
      _engineScore: Number(row.importance || 0.5) * 100,
      _engineIdx: idx,
      _isFoodPoi: false,
      _population: 0,
    });
  }

  return items;
}

function namesLookRelated(aName, bName) {
  const aTokens = tokenize(aName);
  const bTokens = tokenize(bName);
  if (!aTokens.length || !bTokens.length) return false;
  const aStr = aTokens.join(' ');
  const bStr = bTokens.join(' ');
  if (aStr === bStr || aStr.includes(bStr) || bStr.includes(aStr)) return true;
  const aSet = new Set(aTokens);
  const shared = bTokens.filter((t) => aSet.has(t)).length;
  return shared / Math.max(aTokens.length, bTokens.length) >= 0.6;
}

function isSameRegionOrCountry(a, b) {
  if (a.country_code && b.country_code && a.country_code === b.country_code) return true;
  const aCountry = normalizeAscii(a.country);
  const bCountry = normalizeAscii(b.country);
  return Boolean(aCountry && bCountry && aCountry === bCountry);
}

function areDuplicates(a, b) {
  const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  const aPoi = POI_OR_ADDRESS_TYPES.has(a.placeType);
  const bPoi = POI_OR_ADDRESS_TYPES.has(b.placeType);
  const aSettlement = SETTLEMENT_TYPES.has(a.placeType);
  const bSettlement = SETTLEMENT_TYPES.has(b.placeType);

  // Never merge a landmark/POI/street into a city/village settlement (or vice versa)
  if ((aPoi && bSettlement) || (bPoi && aSettlement)) {
    return false;
  }

  // Overlapping POIs/addresses within 250m with related names collapse into one rooftop hit
  if (aPoi && bPoi && distM < 250 && namesLookRelated(a.name, b.name)) {
    return true;
  }

  // Same-name settlements/regions within 4km collapse into the richest entry
  const sameAsciiName = normalizeAscii(a.name) === normalizeAscii(b.name);
  if (sameAsciiName && distM < 4000) {
    return true;
  }

  // Open-Meteo GeoNames city centroids (e.g. Dubai Emirate 21km south) merge metadata onto precise city center
  if (
    (a.source === 'open-meteo' || b.source === 'open-meteo') &&
    aSettlement &&
    bSettlement &&
    sameAsciiName &&
    isSameRegionOrCountry(a, b) &&
    distM < 30000
  ) {
    return true;
  }

  return false;
}

function mergeCandidateMetadata(primary, secondary) {
  const mergedSources = new Set([
    ...(primary._sources || [primary.source]),
    ...(secondary._sources || [secondary.source]),
  ]);
  const bestRank = Math.min(
    primary._bestEngineIdx ?? primary._engineIdx ?? 99,
    secondary._bestEngineIdx ?? secondary._engineIdx ?? 99
  );
  const photonIdx = Math.min(
    primary.source === 'photon' ? primary._engineIdx : primary._photonIdx ?? 99,
    secondary.source === 'photon' ? secondary._engineIdx : secondary._photonIdx ?? 99
  );
  return {
    ...primary,
    subtitle:
      primary.subtitle && primary.subtitle.length >= (secondary.subtitle?.length || 0)
        ? primary.subtitle
        : secondary.subtitle || primary.subtitle,
    fullAddress:
      primary.fullAddress && primary.fullAddress.length >= (secondary.fullAddress?.length || 0)
        ? primary.fullAddress
        : secondary.fullAddress || primary.fullAddress,
    extent: primary.extent || secondary.extent,
    timezone: primary.timezone !== 'auto' ? primary.timezone : secondary.timezone || 'auto',
    country: primary.country || secondary.country,
    country_code: primary.country_code || secondary.country_code,
    state: primary.state || secondary.state,
    district: primary.district || secondary.district,
    _population: Math.max(primary._population || 0, secondary._population || 0),
    _consensusCount: mergedSources.size,
    _sources: mergedSources,
    _bestEngineIdx: bestRank,
    _photonIdx: photonIdx,
  };
}

function chooseMorePreciseCandidate(a, b) {
  // Always keep non-Open-Meteo rooftop/building coordinate over coarse GeoNames centroid when names match
  if (a.source === 'open-meteo' && b.source !== 'open-meteo') return b;
  if (b.source === 'open-meteo' && a.source !== 'open-meteo') return a;

  // When Photon explicitly classifies a place as village/hamlet while ArcGIS broadly calls it Locality/City
  // (e.g. small rural villages without population metadata), trust Photon's OSM village accuracy.
  if (SETTLEMENT_TYPES.has(a.placeType) && SETTLEMENT_TYPES.has(b.placeType)) {
    const aIsVerifiedCity =
      (a.placeType === 'city' || a.placeType === 'town') &&
      (a.source === 'photon' || a._population >= 15000);
    const bIsVerifiedCity =
      (b.placeType === 'city' || b.placeType === 'town') &&
      (b.source === 'photon' || b._population >= 15000);

    if (a.source === 'photon' && a.placeType === 'village' && b.source === 'arcgis' && !bIsVerifiedCity) {
      return a;
    }
    if (b.source === 'photon' && b.placeType === 'village' && a.source === 'arcgis' && !aIsVerifiedCity) {
      return b;
    }

    const SETTLEMENT_HIERARCHY = { city: 5, town: 4, village: 3, neighborhood: 2, locality: 1, postal: 1 };
    const aHier = SETTLEMENT_HIERARCHY[a.placeType] || 0;
    const bHier = SETTLEMENT_HIERARCHY[b.placeType] || 0;
    if (aHier !== bHier) return aHier > bHier ? a : b;
    if (a.source === 'photon' && b.source !== 'photon') return a;
    if (b.source === 'photon' && a.source !== 'photon') return b;
    return a._engineIdx <= b._engineIdx ? a : b;
  }

  if (Math.abs(a._precisionRank - b._precisionRank) > 0.1) {
    return a._precisionRank > b._precisionRank ? a : b;
  }
  if (a.source === 'photon' && b.source !== 'photon') return a;
  if (b.source === 'photon' && a.source !== 'photon') return b;
  return a._engineScore >= b._engineScore ? a : b;
}

function deduplicateAndEnrich(rawItems) {
  const clusters = [];

  for (const raw of rawItems) {
    const existingIdx = clusters.findIndex((c) => areDuplicates(c, raw));
    if (existingIdx === -1) {
      clusters.push({
        ...raw,
        _consensusCount: 1,
        _sources: new Set([raw.source]),
        _bestEngineIdx: raw._engineIdx ?? 99,
      });
      continue;
    }

    const current = clusters[existingIdx];
    const winner = chooseMorePreciseCandidate(current, raw);
    const loser = winner === current ? raw : current;
    clusters[existingIdx] = mergeCandidateMetadata(winner, loser);
  }

  return clusters;
}

function scoreAndRankClusters(clusters, query) {
  const qNorm = normalizeAscii(query);
  const qTokens = tokenize(query);
  const isMultiWordQuery = qTokens.length >= 2;
  const isPostalQuery = /^\d{4,6}$/.test(qNorm);

  // Detect spatial consensus across UNIQUE external engines near the same coordinates (< 4km)
  for (let i = 0; i < clusters.length; i++) {
    const uniqueEngines = new Set(clusters[i]._sources || [clusters[i].source]);
    for (let j = 0; j < clusters.length; j++) {
      if (i === j) continue;
      if (
        namesLookRelated(clusters[i].name, clusters[j].name) &&
        haversineMeters(clusters[i].lat, clusters[i].lon, clusters[j].lat, clusters[j].lon) < 4000
      ) {
        for (const s of clusters[j]._sources || [clusters[j].source]) {
          uniqueEngines.add(s);
        }
      }
    }
    clusters[i]._spatialConsensus = uniqueEngines.size;
  }

  const majorCityExists = clusters.some(
    (c) =>
      (c.placeType === 'city' || c.placeType === 'town') &&
      normalizeAscii(c.name) === qNorm &&
      c._population >= 50000
  );

  const majorRegionOrCountryExists = clusters.some(
    (c) =>
      (c.placeType === 'country' || c.placeType === 'state') &&
      normalizeAscii(c.name) === qNorm &&
      (c.placeType === 'country' || c._population >= 250000 || c._spatialConsensus >= 2)
  );

  const scored = clusters.map((item) => {
    const nNorm = normalizeAscii(item.name);
    const subNorm = normalizeAscii(item.fullAddress || item.subtitle);
    const nTokens = new Set(tokenize(item.name));
    const allTokensInName = qTokens.length > 0 && qTokens.every((t) => nTokens.has(t));
    const allTokensInFull =
      qTokens.length > 0 &&
      qTokens.every((t) => subNorm.includes(t));
    const nameTokenHits = qTokens.filter((t) => nTokens.has(t)).length;
    const tokenCoverage = qTokens.length > 0 ? nameTokenHits / qTokens.length : 0;

    let matchScore = 0;
    if (nNorm === qNorm) {
      matchScore = 135;
    } else if (allTokensInName) {
      matchScore = 122;
    } else if (nNorm.startsWith(qNorm)) {
      matchScore = 95;
    } else if (nNorm.includes(qNorm)) {
      matchScore = 76;
    } else if (allTokensInFull) {
      matchScore = 62;
    } else {
      matchScore = Math.round(tokenCoverage * 55);
    }

    let typeScore = 0;
    const pType = item.placeType;
    if (isPostalQuery && pType === 'postal') {
      typeScore += 65;
    } else if (majorCityExists) {
      // Single major city name (e.g. "Dubai", "Preston", "London", "Kakinada", "Tokyo")
      if (pType === 'city' || pType === 'town') typeScore += 68;
      else if (['neighborhood', 'locality'].includes(pType)) typeScore += 28;
      else if (['poi', 'building', 'campus'].includes(pType)) typeScore += 22;
      else if (pType === 'village') typeScore += 22;
      else typeScore += 10;
    } else if (majorRegionOrCountryExists && !isMultiWordQuery) {
      // Single-word State / Country name with no >50k homonymous city (e.g. "California", "France")
      if (pType === 'country') typeScore += 66;
      else if (pType === 'state') typeScore += 62;
      else if (pType === 'city' || pType === 'town') typeScore += 30;
      else typeScore += 18;
    } else {
      // Landmark / Campus / Street / Village intent
      if (['poi', 'building', 'campus', 'address'].includes(pType)) typeScore += 54;
      else if (pType === 'street') typeScore += 42;
      else if (['village', 'neighborhood', 'locality', 'postal'].includes(pType)) typeScore += 38;
      else if (pType === 'city' || pType === 'town') typeScore += 30;
      else typeScore += 14;
    }

    // Demote Open-Meteo city matches on pure numeric postal searches
    if (isPostalQuery && item.source === 'open-meteo') {
      typeScore -= 60;
    }

    // Population prominence (log-scaled, up to ~48 pts for megacities)
    const popBoost =
      item._population > 0 ? Math.min(48, Math.log10(item._population) * 7.2) : 0;

    // Cross-engine agreement strongly separates flagship landmarks/cities from obscure homonyms
    const consensusBoost = ((item._spatialConsensus || 1) - 1) * 28;

    // Demote minor food venues & minor bus stops/rail stations when query is not asking for them
    const foodPenalty =
      item._isFoodPoi && !/restaurant|cafe|food|pizza|burger|bistro/.test(qNorm) ? -34 : 0;
    const transitPenalty =
      item._isMinorTransit && !/station|stop|metro|rail|terminal|airport/.test(qNorm) ? -26 : 0;

    // Engine importance order boost: Photon uses OSM spatial importance whereas ArcGIS often ties at score=100
    const photonOrder = item.source === 'photon' ? item._engineIdx : item._photonIdx ?? 99;
    const photonImportanceBoost = photonOrder < 20 ? Math.max(0, 14 - photonOrder * 3) : 0;
    const bestIdx = Math.min(item._engineIdx ?? 9, item._bestEngineIdx ?? 9);
    const engineOrderBoost = Math.max(0, 6 - bestIdx * 1.2);
    const rankOrderBoost = photonImportanceBoost + engineOrderBoost;

    const hasExtentBoost = item.extent ? 4 : 0;
    const hasRegionHierarchy = item.country && item.state ? 5 : item.country ? 2 : 0;

    const total =
      matchScore +
      typeScore +
      popBoost +
      consensusBoost +
      foodPenalty +
      transitPenalty +
      rankOrderBoost +
      hasExtentBoost +
      hasRegionHierarchy;

    return { item, total };
  });

  scored.sort((a, b) => b.total - a.total);

  return scored.slice(0, MAX_RESULTS).map(({ item }) => ({
    id: item.id,
    name: item.name,
    subtitle: item.subtitle,
    fullAddress: item.fullAddress,
    lat: Number(item.lat),
    lon: Number(item.lon),
    placeType: item.placeType,
    categoryLabel: item.categoryLabel,
    targetZoom: item.targetZoom,
    targetPitch: item.targetPitch,
    extent: item.extent || null,
    source: item.source,
    type: item.type,
    district: item.district || null,
    state: item.state || null,
    country: item.country || '',
    country_code: item.country_code || '',
    timezone: item.timezone || 'auto',
  }));
}

function countStrongMatches(clusters, query) {
  const qNorm = normalizeAscii(query);
  const qTokens = tokenize(query);
  return clusters.filter((c) => {
    const nNorm = normalizeAscii(c.name);
    if (nNorm === qNorm || nNorm.startsWith(qNorm)) return true;
    const nTokens = new Set(tokenize(c.name));
    return qTokens.length > 0 && qTokens.every((t) => nTokens.has(t));
  }).length;
}

/**
 * 4-Engine Global Geocoder:
 * 0. Instant 0ms Coordinate & DMS parser + reverse neighborhood name
 * 1. Parallel Promise.allSettled: ArcGIS World Geocoder (rooftop) + Photon (OSM) + Open-Meteo (cities/pop)
 * 2. Conditional Nominatim fallback if A+B+C yield < 3 strong matches
 */
async function searchPlaces(query) {
  if (!query || !query.trim()) return [];
  const qClean = query.trim();
  const cacheKey = qClean.toLowerCase();

  const cached = getCachedSearch(cacheKey);
  if (cached) return cached;

  return coalesceInFlight(inFlightSearch, cacheKey, async () => {
    // 0. Instant Direct Coordinate Parser
    const parsedCoords = parseRawCoordinates(qClean);
    if (parsedCoords) {
      const { lat, lon } = parsedCoords;
      const rev = await reverseGeocode(lat, lon).catch(() => null);
      const revTitle =
        rev?.name && rev.name !== 'Ocean / Remote Area' && rev.name !== 'Current Location'
          ? buildDeduplicatedSubtitle('', [rev.name, rev.subtitle]) || rev.name
          : 'Exact GPS Coordinates';

      const coordResult = [
        {
          id: `coord-${lat.toFixed(6)}-${lon.toFixed(6)}`,
          name: `${lat.toFixed(6)}, ${lon.toFixed(6)}`,
          subtitle: revTitle,
          fullAddress: [revTitle, `${lat.toFixed(6)}°, ${lon.toFixed(6)}°`].filter(Boolean).join(' · '),
          lat: Number(lat),
          lon: Number(lon),
          placeType: 'coordinate',
          categoryLabel: 'Coordinates',
          targetZoom: 16.0,
          targetPitch: 52,
          extent: null,
          source: 'coordinates',
          type: 'Coordinates',
          district: rev?.district || null,
          state: rev?.state || null,
          country: rev?.country || '',
          country_code: rev?.country_code || '',
          timezone: 'auto',
        },
      ];
      setCachedSearch(cacheKey, coordResult);
      return coordResult;
    }

    // 1. Parallel 3-Engine Global Query
    const [arcgisRes, photonRes, openMeteoRes] = await Promise.allSettled([
      searchWithArcGis(qClean),
      searchWithPhoton(qClean),
      searchWithOpenMeteo(qClean),
    ]);

    const combined = [];
    if (arcgisRes.status === 'fulfilled') combined.push(...arcgisRes.value);
    else console.warn(formatUpstreamError('ArcGIS Geocoding', arcgisRes.reason));

    if (photonRes.status === 'fulfilled') combined.push(...photonRes.value);
    else console.warn(formatUpstreamError('Photon Geocoding', photonRes.reason));

    if (openMeteoRes.status === 'fulfilled') combined.push(...openMeteoRes.value);
    else console.warn(formatUpstreamError('Open-Meteo Geocoding', openMeteoRes.reason));

    let clusters = deduplicateAndEnrich(combined);

    // 2. Engine D: Nominatim Fallback ONLY when A+B+C yield fewer than 3 strong matches
    if (countStrongMatches(clusters, qClean) < 3) {
      try {
        const nominatimItems = await searchWithNominatim(qClean);
        if (nominatimItems.length > 0) {
          clusters = deduplicateAndEnrich([...combined, ...nominatimItems]);
        }
      } catch (err) {
        console.warn(formatUpstreamError('Nominatim Search', err));
      }
    }

    const ranked = scoreAndRankClusters(clusters, qClean);
    if (ranked.length > 0) {
      setCachedSearch(cacheKey, ranked);
    }
    return ranked;
  });
}

module.exports = {
  searchPlaces,
  parseRawCoordinates,
  resolveCameraFraming,
};
