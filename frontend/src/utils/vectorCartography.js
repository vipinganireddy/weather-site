/**
 * Progressive 5-Tier 4K OpenFreeMap Vector Borders & Cartography Labels for Atmos Earth.
 * Ordered strictly above Satellite, Terrain, Day/Night Terminator, Rain Radar & 3D Buildings.
 */

export const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const OPENFREEMAP_SOURCE_URL = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_SOURCE_ID = 'openfreemap';
export const FIRST_CARTOGRAPHY_LAYER_ID = 'border-country';

const ENGLISH_FIRST_NAME = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']];

const LABEL_HALO_PAINT = {
  'text-halo-color': 'rgba(4, 8, 16, 0.88)',
  'text-halo-width': 1.5,
  'text-halo-blur': 0.8,
  'text-opacity-transition': { duration: 300, delay: 0 },
};

const BORDER_LINE_TRANSITION = {
  'line-opacity-transition': { duration: 300, delay: 0 },
};

const BORDER_DEFINITIONS = [
  {
    id: 'border-country',
    minzoom: 1.5,
    maxzoom: 13.5,
    filter: [
      'all',
      ['==', ['get', 'admin_level'], 2],
      ['!=', ['get', 'maritime'], 1],
      ['!=', ['get', 'disputed'], 1],
    ],
    paint: {
      'line-color': 'rgba(255, 255, 255, 0.42)',
      'line-width': ['interpolate', ['linear'], ['zoom'], 1.5, 0.5, 6, 1.2, 12, 1.8],
      ...BORDER_LINE_TRANSITION,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 1.5, 0, 2.2, 1, 12.2, 1, 13.2, 0],
  },
  {
    id: 'border-state',
    minzoom: 4.2,
    maxzoom: 12.2,
    filter: [
      'all',
      ['==', ['get', 'admin_level'], 4],
      ['!=', ['get', 'maritime'], 1],
      ['!=', ['get', 'disputed'], 1],
    ],
    paint: {
      'line-color': 'rgba(255, 255, 255, 0.24)',
      'line-dasharray': [3, 2],
      'line-width': ['interpolate', ['linear'], ['zoom'], 4.2, 0.55, 9, 1.05],
      ...BORDER_LINE_TRANSITION,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 4.2, 0, 4.9, 1, 11.2, 1, 12.0, 0],
  },
  {
    id: 'border-district',
    minzoom: 7.2,
    maxzoom: 13.2,
    filter: [
      'all',
      ['==', ['get', 'admin_level'], 6],
      ['!=', ['get', 'maritime'], 1],
      ['!=', ['get', 'disputed'], 1],
    ],
    paint: {
      'line-color': 'rgba(255, 255, 255, 0.14)',
      'line-dasharray': [2, 2],
      'line-width': ['interpolate', ['linear'], ['zoom'], 7.2, 0.45, 12, 0.85],
      ...BORDER_LINE_TRANSITION,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 7.2, 0, 7.8, 1, 12.2, 1, 13.0, 0],
  },
];

const LABEL_DEFINITIONS = [
  // Tier 1: Continents & Oceans/Seas
  {
    id: 'label-ocean-sea',
    sourceLayer: 'water_name',
    minzoom: 0,
    maxzoom: 7,
    filter: ['match', ['get', 'class'], ['ocean', 'sea'], true, false],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Italic'],
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.2,
      'text-size': ['interpolate', ['linear'], ['zoom'], 0, 10.5, 4, 13],
      'text-padding': 8,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
    },
    paint: {
      'text-color': 'rgba(186, 218, 255, 0.56)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5.0, 0.75, 6.8, 0],
  },
  {
    id: 'label-continent',
    sourceLayer: 'place',
    minzoom: 0,
    maxzoom: 5.2,
    filter: ['==', ['get', 'class'], 'continent'],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.24,
      'text-size': ['interpolate', ['linear'], ['zoom'], 0, 13, 3.5, 16],
      'text-padding': 8,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 1],
    },
    paint: {
      'text-color': '#FFFFFF',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 0, 0.92, 3.4, 0.92, 4.8, 0],
  },

  // Tier 2: Countries (z1.8 -> z8.8)
  {
    id: 'label-country',
    sourceLayer: 'place',
    minzoom: 1.8,
    maxzoom: 9,
    filter: ['==', ['get', 'class'], 'country'],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.14,
      'text-size': ['interpolate', ['linear'], ['zoom'], 1.8, 10, 4.5, 12.5, 7.5, 14],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 10],
    },
    paint: {
      'text-color': '#FFFFFF',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 1.8, 0, 2.5, 0.96, 7.5, 0.96, 8.8, 0],
  },

  // Tier 3: States / Provinces (z4.2 -> z10.8)
  {
    id: 'label-state',
    sourceLayer: 'place',
    minzoom: 4.2,
    maxzoom: 11,
    filter: ['match', ['get', 'class'], ['state', 'province'], true, false],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.12,
      'text-size': ['interpolate', ['linear'], ['zoom'], 4.2, 10, 7, 12, 9.8, 13],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 15],
    },
    paint: {
      'text-color': 'rgba(232, 240, 255, 0.86)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 4.2, 0, 5.0, 0.94, 9.6, 0.94, 10.8, 0],
  },

  // Tier 4: Districts / Counties & Major Cities
  {
    id: 'label-district',
    sourceLayer: 'place',
    minzoom: 7.0,
    maxzoom: 13.5,
    filter: ['match', ['get', 'class'], ['county', 'district', 'municipality', 'region'], true, false],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Regular'],
      'text-transform': 'uppercase',
      'text-letter-spacing': 0.08,
      'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10.5, 10, 11.5, 13, 12],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 18],
    },
    paint: {
      'text-color': 'rgba(210, 224, 245, 0.80)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 7.0, 0, 7.6, 0.92, 12.2, 0.92, 13.2, 0],
  },
  {
    id: 'label-city-major',
    sourceLayer: 'place',
    minzoom: 4.8,
    maxzoom: 16.5,
    filter: [
      'all',
      ['==', ['get', 'class'], 'city'],
      ['any', ['==', ['get', 'capital'], 2], ['<=', ['coalesce', ['get', 'rank'], 10], 3]],
    ],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 4.8, 11, 8, 13.5, 13, 15.5],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 5],
    },
    paint: {
      'text-color': '#FFFFFF',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 4.8, 0, 5.4, 1, 15.0, 1, 16.2, 0.85],
  },
  {
    id: 'label-city-other',
    sourceLayer: 'place',
    minzoom: 7.2,
    maxzoom: 16.5,
    filter: [
      'all',
      ['==', ['get', 'class'], 'city'],
      ['!=', ['get', 'capital'], 2],
      ['>', ['coalesce', ['get', 'rank'], 10], 3],
    ],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 7.2, 11, 10, 13, 14, 15],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 12],
    },
    paint: {
      'text-color': '#FFFFFF',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 7.2, 0, 7.8, 1, 15.0, 1, 16.2, 0.85],
  },

  // Tier 5: Towns, Villages, Suburbs & Neighborhoods
  {
    id: 'label-town',
    sourceLayer: 'place',
    minzoom: 9.2,
    maxzoom: 18.5,
    filter: ['==', ['get', 'class'], 'town'],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 9.2, 11, 12, 12.5, 15, 13.5],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 16],
    },
    paint: {
      'text-color': 'rgba(248, 250, 252, 0.94)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 9.2, 0, 9.8, 1],
  },
  {
    id: 'label-village',
    sourceLayer: 'place',
    minzoom: 11.2,
    maxzoom: 19,
    filter: ['match', ['get', 'class'], ['village', 'hamlet', 'isolated_dwelling'], true, false],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 11.2, 10.5, 14, 12, 17, 12.5],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 19],
    },
    paint: {
      'text-color': 'rgba(226, 232, 240, 0.88)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 11.2, 0, 11.8, 1],
  },
  {
    id: 'label-neighborhood',
    sourceLayer: 'place',
    minzoom: 12.5,
    maxzoom: 19,
    filter: ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood', 'neighborhood'], true, false],
    layout: {
      'text-field': ENGLISH_FIRST_NAME,
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 10.5, 15, 11.8, 17.5, 12.5],
      'text-padding': 6,
      'text-allow-overlap': false,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 20],
    },
    paint: {
      'text-color': 'rgba(226, 232, 240, 0.88)',
      ...LABEL_HALO_PAINT,
    },
    visibleOpacity: ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.0, 1],
  },
];

/**
 * Generates initial MapLibre border and 5-tier vector label layers ordered cleanly.
 */
export function buildVectorCartographyLayers(initiallyVisible = false) {
  const borders = BORDER_DEFINITIONS.map((b) => ({
    id: b.id,
    type: 'line',
    source: OPENFREEMAP_SOURCE_ID,
    'source-layer': 'boundary',
    minzoom: b.minzoom,
    maxzoom: b.maxzoom,
    filter: b.filter,
    paint: {
      ...b.paint,
      'line-opacity': initiallyVisible ? b.visibleOpacity : 0,
    },
  }));

  const labels = LABEL_DEFINITIONS.map((l) => ({
    id: l.id,
    type: 'symbol',
    source: OPENFREEMAP_SOURCE_ID,
    'source-layer': l.sourceLayer,
    minzoom: l.minzoom,
    maxzoom: l.maxzoom,
    filter: l.filter,
    layout: {
      ...l.layout,
      'text-max-width': 10,
    },
    paint: {
      ...l.paint,
      'text-opacity': initiallyVisible ? l.visibleOpacity : 0,
    },
  }));

  return [...borders, ...labels];
}

/**
 * Smoothly fades all 5-tier vector labels and admin borders in/out without mutating their zoom curves.
 */
export function syncVectorCartographyVisibility(map, showLabels) {
  if (!map) return;
  try {
    for (const b of BORDER_DEFINITIONS) {
      if (map.getLayer(b.id)) {
        map.setPaintProperty(b.id, 'line-opacity', showLabels ? b.visibleOpacity : 0);
      }
    }
    for (const l of LABEL_DEFINITIONS) {
      if (map.getLayer(l.id)) {
        map.setPaintProperty(l.id, 'text-opacity', showLabels ? l.visibleOpacity : 0);
      }
    }
  } catch {
    // Ignore transient style teardown states
  }
}

