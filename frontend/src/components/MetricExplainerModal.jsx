import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { formatTemp, formatSpeed, formatVisibility } from '../utils/units';
import { formatTime12h } from '../utils/timeFormat';
import { EASE_OUT } from '../utils/motion';

function buildSurfaceAttribution(c) {
  const isLiveStation = c.source === 'Live Weather Station';
  const obsDisplay = c.observed_time ? formatTime12h(c.observed_time, true) : '';
  const v = c.verification || null;
  const distText =
    v && v.station_distance_km !== null && v.station_distance_km !== undefined
      ? ` (${v.station_distance_km} km)`
      : '';

  return isLiveStation
    ? `Source: Live station${distText}${obsDisplay ? ` · ${obsDisplay}` : ''}`
    : `Source: Open-Meteo best_match`;
}

/**
 * Concise, jargon-free guidance: 1 short explanation sentence + 1 practical reference line.
 */
function getPopoverLines(metricKey, weather, unit) {
  const c = weather?.current || {};
  const w = weather?.wind || {};
  const s = weather?.solar || {};
  const d = weather?.diurnal_phase || {};
  const a = weather?.atmosphere || {};
  const p = weather?.precipitation || {};
  const aqi = weather?.aqi || {};
  const speedUnit = unit === 'F' ? 'mph' : 'km/h';

  switch (metricKey) {
    case 'hero':
      return {
        title: 'Temperature',
        what: 'Shows air temperature alongside how wind and moisture make it feel on skin.',
        guide: `Now ${formatTemp(c.temp, unit)}°${unit} (feels ${formatTemp(c.feels_like, unit)}°) · Wet-bulb above ${unit === 'F' ? '77°F' : '25°C'} feels stressful.`,
        source: buildSurfaceAttribution(c),
      };
    case 'condition': {
      const clouds = Math.round(p.cloud_cover ?? c.cloud_cover ?? 0);
      return {
        title: c.condition || c.weather_label || 'Live Condition',
        what: 'Reflects live sky cover, precipitation, wind, and sight distance around you right now.',
        guide: `${clouds}% cloud cover · ${c.humidity ?? 50}% humidity · ${formatVisibility(a.visibility ?? 10, unit)} visibility.`,
        source: buildSurfaceAttribution(c),
      };
    }
    case 'timeline':
      return {
        title: '24-Hour Forecast',
        what: 'Charts how temperature, rain chance, wind, humidity, and UV shift over the next day.',
        guide: `Starts at ${c.local_time ? formatTime12h(c.local_time, true) : 'now'} · Switch tabs above to compare metrics.`,
      };
    case 'next_hour':
      return {
        title: 'Next-Hour Rain',
        what: 'Tracks short-term rainfall rate in 15-minute steps over the upcoming hour.',
        guide: (weather?.minutely15 || []).some((m) => m.precipitation > 0.01)
          ? 'Passing rain expected within 60 minutes; carry an umbrella.'
          : 'Dry conditions expected over the next hour.',
      };
    case 'humidity': {
      const dpC = Number(c.dew_point ?? 12);
      const comfortBand = dpC <= 16 ? 'comfortable' : dpC <= 20 ? 'humid' : 'muggy';
      return {
        title: 'Humidity & Comfort',
        what: 'Dew point measures true outdoor moisture and predicts mugginess better than humidity %.',
        guide: `Dew point ${formatTemp(c.dew_point, unit)}°${unit} (${comfortBand}) · Below ${unit === 'F' ? '60°F' : '16°C'} feels pleasant; over ${unit === 'F' ? '68°F' : '20°C'} feels sticky.`,
      };
    }
    case 'wind':
      return {
        title: 'Wind & Gusts',
        what: 'Sustained speed is steady airflow; gusts are brief spikes that affect cyclists and hats.',
        guide: `Now ${formatSpeed(w.wind_speed, unit)} ${speedUnit} (gusts ${formatSpeed(w.wind_gusts, unit)}) · Above ${unit === 'F' ? '20 mph' : '32 km/h'} feels brisk.`,
      };
    case 'rain_storms':
      return {
        title: 'Rain, Snow & Storms',
        what: 'Combines rain chance, 24-hour volume, and atmospheric instability (CAPE) for thunder risk.',
        guide: `Now ${p.precip_prob ?? 0}% (${p.precip_24h_total ?? 0} mm / 24h) · Rain odds above 40% usually warrant cover.`,
      };
    case 'uv':
      return {
        title: 'UV & Sun Energy',
        what: 'Indicates how quickly direct sunlight can burn unprotected skin at ground level.',
        guide: `UV ${Number(s.uv_index ?? 0).toFixed(1)} now (peak ${Number(s.uv_max ?? 0).toFixed(1)}) · Low 0–2, Moderate 3–5, High 6+.`,
      };
    case 'sun_moon':
      return {
        title: 'Sun, Moon & Daylight',
        what: 'Tracks total daylight span, sunset soft light, and tonight’s lunar brightness.',
        guide: `${s.daylight_duration_text || '12h'} daylight · Golden hour starts near ${formatTime12h(s.golden_hour_start || '17:00', true)}.`,
      };
    case 'aqi':
      return {
        title: 'Air Quality & Allergens',
        what: 'Measures airborne particulates and gases that affect breathing and outdoor exercise comfort.',
        guide: `US AQI ${aqi.us_aqi ?? 35} (${aqi.category || 'Good'}) · Clean air is 0–50; limit heavy exertion above 100.`,
        source: aqi.station_name
          ? `Station: ${aqi.station_name}${aqi.station_distance_km != null ? ` (${aqi.station_distance_km} km)` : ''}`
          : `Source: ${aqi.source || 'Model Estimate'}`,
      };
    case 'pressure':
      return {
        title: 'Pressure & Trend',
        what: 'Measures air weight; steady or rising pressure brings calm skies while drops signal fronts.',
        guide: `Now ${a.pressure_msl ?? 1013} hPa (${(a.pressure_trend || 'Steady').toLowerCase()}) · Normal range spans 1005–1025 hPa.`,
      };
    case 'visibility':
      return {
        title: 'Visibility & Clouds',
        what: 'Shows road and horizon sight distance alongside cloud height layers and daily moisture loss.',
        guide: `Sight ${formatVisibility(a.visibility ?? 10, unit)} · Clear sight is ${unit === 'F' ? '6+ mi' : '10+ km'}; under ${unit === 'F' ? '3 mi' : '5 km'} feels hazy.`,
      };
    case 'past10':
      return {
        title: 'Past 10 Days',
        what: 'Lets you inspect recorded hourly temperatures, wind, and rain across recent calendar days.',
        guide: `Covers ${weather?.past10Days?.length || 10} recent days (12 AM – 11 PM local time).`,
      };
    case 'activities':
      return {
        title: 'Activity Comfort Index',
        what: 'Scores outdoor walks, runs, driving, and stargazing from live temperature, air, and wind.',
        guide: 'Ideal/Good means clear comfort; Fair/Poor highlights heat, rain, wind, or haze.',
      };
    default:
      return {
        title: 'Weather Detail',
        what: 'Live meteorological metric synced for this location.',
        guide: 'Automatically converts when switching between °C and °F.',
      };
  }
}

export default function MetricExplainerModal({ isOpen, anchorEl = null, onClose, metricKey, weather, unit = 'C' }) {
  const popoverRef = useRef(null);
  const [coords, setCoords] = useState(null);

  const recomputePosition = useCallback(() => {
    if (!isOpen || typeof window === 'undefined') return;
    if (!anchorEl || typeof anchorEl.getBoundingClientRect !== 'function' || !anchorEl.isConnected) {
      setCoords({ centered: true, top: 0, left: 0 });
      return;
    }

    const triggerRect = anchorEl.getBoundingClientRect();
    const popEl = popoverRef.current;
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const popW = Math.min(300, vw - 24);
    const popH = popEl ? popEl.offsetHeight : 148;
    const pad = 12;

    // Prefer opening right-aligned under trigger; flip upward cleanly if near bottom edge
    let left = triggerRect.right - popW;
    if (left < pad) left = triggerRect.left;
    left = Math.min(Math.max(left, pad), vw - popW - pad);

    const spaceBelow = vh - triggerRect.bottom - pad;
    const spaceAbove = triggerRect.top - pad;
    let top = triggerRect.bottom + 8;
    if (spaceBelow < popH + 8 && spaceAbove > spaceBelow) {
      top = Math.max(pad, triggerRect.top - popH - 8);
    } else {
      top = Math.min(top, Math.max(pad, vh - popH - pad));
    }

    setCoords({ centered: false, top, left, width: popW });
  }, [isOpen, anchorEl]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }
    recomputePosition();
  }, [isOpen, metricKey, anchorEl, recomputePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };

    const onPointerDown = (e) => {
      const target = e.target;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      if (target instanceof Element && target.closest('.atmos-info-trigger')) return;
      onClose();
    };

    const vv = window.visualViewport;
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', recomputePosition);
    window.addEventListener('scroll', recomputePosition, { capture: true, passive: true });
    vv?.addEventListener('resize', recomputePosition);
    vv?.addEventListener('scroll', recomputePosition);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', recomputePosition);
      window.removeEventListener('scroll', recomputePosition, { capture: true });
      vv?.removeEventListener('resize', recomputePosition);
      vv?.removeEventListener('scroll', recomputePosition);
    };
  }, [isOpen, onClose, recomputePosition]);

  const info = metricKey ? getPopoverLines(metricKey, weather, unit) : null;
  if (typeof document === 'undefined') return null;

  const isAnchored = Boolean(coords && !coords.centered);

  return createPortal(
    <AnimatePresence>
      {isOpen && info && (
        <div
          key="metric-explainer-portal"
          className={
            isAnchored
              ? 'fixed inset-0 z-[9999] pointer-events-none'
              : 'fixed inset-0 z-[9999] flex items-center justify-center p-4 pointer-events-none'
          }
        >
          <motion.div
            ref={popoverRef}
            role="dialog"
            aria-label={info.title}
            initial={{ opacity: 0, y: 5, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            style={
              isAnchored
                ? {
                    position: 'fixed',
                    top: `${coords.top}px`,
                    left: `${coords.left}px`,
                    width: `${coords.width}px`,
                  }
                : {
                    width: 'min(300px, calc(100vw - 24px))',
                  }
            }
            className="pointer-events-auto max-w-[calc(100vw-24px)] rounded-2xl bg-[#0D121D]/[0.94] backdrop-blur-md border border-white/[0.16] shadow-[0_14px_38px_rgba(0,0,0,0.62)] p-3.5 text-white tabular-nums"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
              <h3 className="text-xs font-semibold text-white">{info.title}</h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close popover"
                className="min-w-[44px] min-h-[44px] -my-2 -mr-2 lg:min-w-0 lg:min-h-0 lg:my-0 lg:-mr-1 lg:p-1 flex items-center justify-center rounded-full text-white/45 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
              </button>
            </div>

            <div className="space-y-1.5 pt-2 text-[11px] leading-relaxed">
              <p className="text-white/85">{info.what}</p>
              <p className="text-sky-200/85">{info.guide}</p>
              {info.source && (
                <p className="pt-1 border-t border-white/[0.07] text-[10px] text-white/45">
                  {info.source}
                </p>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
