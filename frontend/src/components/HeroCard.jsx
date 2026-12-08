import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Sun, Umbrella, Wind, Droplets, Shirt, ShieldAlert, Check, RefreshCw, Info } from 'lucide-react';
import { convertTemp, formatTemp, formatSpeed, formatVisibility } from '../utils/units';
import { formatClockTime12h } from '../utils/timeFormat';
import { formatRegionSubtitle } from '../utils/formatLocation';
import { EASE_OUT } from '../utils/motion';
import LiveClock from './LiveClock';
import MinimalWeatherIcon from './MinimalWeatherIcon';
import InfoButton from './InfoButton';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';

function buildLiveConditionReason(weather, unit) {
  const c = weather?.current || {};
  const p = weather?.precipitation || {};
  const w = weather?.wind || {};
  const a = weather?.atmosphere || {};
  const clouds = Math.round(c.cloud_cover ?? p.cloud_cover ?? 0);
  const rh = Math.round(c.humidity ?? 50);
  const precipMm = Number(c.precip_mm ?? p.precipitation ?? 0);
  const vis = formatVisibility(a.visibility ?? 10, unit);
  const windStr = `${formatSpeed(w.wind_speed ?? 0, unit)} ${unit === 'F' ? 'mph' : 'km/h'} ${w.wind_cardinal || ''}`.trim();
  const slug = String(c.condition_slug || '');
  const code = Number(c.weather_code ?? 0);

  if (slug === 'thunderstorm' || code === 95 || code === 96 || code === 99) {
    return `Active convective storm activity with ${clouds}% cloud cover, ${windStr} winds, and ${vis} visibility.`;
  }
  if (slug === 'rain' && precipMm >= 0.1) {
    return `Measured ${precipMm} mm precipitation under ${clouds}% cloud cover at ${rh}% humidity and ${vis} visibility.`;
  }
  if (slug === 'snow') {
    return `Frozen precipitation at ${formatTemp(c.temp, unit)}°${unit} with ${clouds}% clouds and ${vis} visibility.`;
  }
  if (code === 45 || code === 48) {
    return `Reduced ${vis} visibility under surface mist/fog with ${rh}% humidity and ${windStr} winds.`;
  }
  if (clouds < 15) {
    return `Open skies with only ${clouds}% cloud cover, ${rh}% humidity, ${windStr} wind, and ${vis} clarity.`;
  }
  if (clouds <= 75) {
    return `${clouds}% partial cloud cover alongside ${rh}% humidity, ${windStr} breeze, and ${vis} sight distance.`;
  }
  return `Dense ${clouds}% cloud layer holding ${rh}% humidity with ${windStr} winds and ${vis} visibility.`;
}

function TagIcon({ tag }) {
  const lower = tag.toLowerCase();
  if (lower.includes('sunscreen')) return <Sun className="w-3 h-3 text-amber-300" />;
  if (lower.includes('umbrella')) return <Umbrella className="w-3 h-3 text-sky-300" />;
  if (lower.includes('wind') || lower.includes('breeze')) return <Wind className="w-3 h-3 text-cyan-300" />;
  if (lower.includes('hydrate')) return <Droplets className="w-3 h-3 text-sky-300" />;
  if (lower.includes('mask')) return <ShieldAlert className="w-3 h-3 text-amber-300" />;
  if (lower.includes('clothes') || lower.includes('jacket')) return <Shirt className="w-3 h-3 text-indigo-300" />;
  return <Check className="w-3 h-3 text-emerald-300" />;
}

function HeroCard({
  location,
  weather,
  unit,
  isRefreshing = false,
  onRefresh,
  onOpenExplainer,
  tileClassName = '',
  tileStyle,
  tileVisible = true,
  tileDelay = 0,
}) {
  const current = weather?.current || {};
  const daily = weather?.forecast10Days || weather?.daily || [];
  const today = daily[0] || {};
  const advisory = weather?.advisory || {};

  const tempNum = convertTemp(current.temp, unit);
  const feelsLikeNum = convertTemp(current.feels_like, unit);
  const wetBulbNum = convertTemp(current.wet_bulb_temp, unit);
  const tempMaxNum = convertTemp(today.temp_max, unit);
  const tempMinNum = convertTemp(today.temp_min, unit);

  const locationName = location?.name || 'Dubai';
  const subLabel = formatRegionSubtitle(location, 3);
  const titleSizeClass =
    locationName.length > 26
      ? 'text-lg sm:text-xl'
      : locationName.length > 18
      ? 'text-xl sm:text-2xl'
      : 'text-2xl sm:text-3xl';

  const tags = Array.isArray(advisory.tags) ? advisory.tags.slice(0, 3) : [];
  const comfortSummary =
    advisory.comfort_summary || 'Pleasant conditions outside right now.';
  const tz = current.timezone || location?.timezone || 'UTC';
  const updatedTime = formatClockTime12h(weather?.fetched_at, tz);

  // 10-Day Climate Anomaly Delta (scaled cleanly to C or F)
  const rawDeltaC = weather?.today_vs_avg_delta;
  const hasDelta = rawDeltaC !== undefined && rawDeltaC !== null && !isNaN(Number(rawDeltaC));
  const scaledDelta = hasDelta
    ? Math.round((unit === 'F' ? (Number(rawDeltaC) * 9) / 5 : Number(rawDeltaC)) * 10) / 10
    : null;

  let anomalyPill = null;
  if (scaledDelta !== null) {
    if (scaledDelta >= 0.2) {
      anomalyPill = {
        value: scaledDelta,
        prefix: '+',
        suffix: '° warmer than 10-day avg',
        text: `+${scaledDelta.toFixed(1)}° warmer than 10-day avg`,
        className: 'bg-amber-400/[0.12] border-amber-300/20 text-amber-200',
      };
    } else if (scaledDelta <= -0.2) {
      anomalyPill = {
        value: scaledDelta,
        prefix: '',
        suffix: '° cooler than 10-day avg',
        text: `${scaledDelta.toFixed(1)}° cooler than 10-day avg`,
        className: 'bg-cyan-400/[0.12] border-cyan-300/20 text-cyan-200',
      };
    } else {
      anomalyPill = {
        value: null,
        text: 'Near 10-day avg',
        className: 'bg-white/[0.08] border-white/[0.12] text-white/75',
      };
    }
  }

  const [manualSpinCount, setManualSpinCount] = useState(0);
  const [isConditionHovered, setIsConditionHovered] = useState(false);
  const [popoverPos, setPopoverPos] = useState(null);
  const conditionTriggerRef = useRef(null);
  const closeIntentTimerRef = useRef(null);

  const handleRefreshClick = useCallback(() => {
    setManualSpinCount((c) => c + 1);
    onRefresh?.();
  }, [onRefresh]);

  const cancelCloseIntent = useCallback(() => {
    if (closeIntentTimerRef.current) {
      clearTimeout(closeIntentTimerRef.current);
      closeIntentTimerRef.current = null;
    }
  }, []);

  const handleOpenConditionHover = useCallback(() => {
    cancelCloseIntent();
    setIsConditionHovered(true);
  }, [cancelCloseIntent]);

  const handleScheduleCloseConditionHover = useCallback(() => {
    cancelCloseIntent();
    closeIntentTimerRef.current = setTimeout(() => {
      setIsConditionHovered(false);
    }, 140);
  }, [cancelCloseIntent]);

  const handleConditionClick = useCallback(
    (e) => {
      e.stopPropagation();
      cancelCloseIntent();
      setIsConditionHovered(false);
      onOpenExplainer('condition', e.currentTarget);
    },
    [cancelCloseIntent, onOpenExplainer]
  );

  useEffect(() => {
    return () => {
      if (closeIntentTimerRef.current) clearTimeout(closeIntentTimerRef.current);
    };
  }, []);

  const updatePopoverPosition = useCallback(() => {
    const el = conditionTriggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 24);
    const left = Math.min(Math.max(rect.right - width, 12), window.innerWidth - width - 12);
    const showAbove = rect.bottom + 150 > window.innerHeight;
    const top = showAbove ? Math.max(12, rect.top - 128) : rect.bottom + 8;
    setPopoverPos({ top, left, width });
  }, []);

  useLayoutEffect(() => {
    if (!isConditionHovered) return;
    updatePopoverPosition();
  }, [isConditionHovered, updatePopoverPosition]);

  useEffect(() => {
    if (!isConditionHovered) return;
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, { capture: true });
    };
  }, [isConditionHovered, updatePopoverPosition]);

  const conditionLabel = current.condition || current.weather_label || 'Clear Sky';
  const conditionReason = buildLiveConditionReason(weather, unit);

  const conditionHoverPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {isConditionHovered && popoverPos && (
              <motion.div
                key="hero-condition-reason-popover"
                role="tooltip"
                onMouseEnter={cancelCloseIntent}
                onMouseLeave={handleScheduleCloseConditionHover}
                onClick={handleConditionClick}
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
                style={{
                  position: 'fixed',
                  top: `${popoverPos.top}px`,
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                }}
                className="z-[9999] rounded-2xl bg-[#0D121D]/[0.94] backdrop-blur-md border border-white/[0.16] shadow-[0_14px_38px_rgba(0,0,0,0.62)] p-3.5 text-left text-white cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.08]">
                  <div className="flex items-center gap-2 min-w-0">
                    <MinimalWeatherIcon
                      slug={current.condition_slug || 'clear-day'}
                      isDay={current.is_day ?? 1}
                      className="w-4 h-4 shrink-0"
                    />
                    <span className="text-xs font-medium text-white truncate">
                      {conditionLabel}
                    </span>
                  </div>
                  <span className="text-[10px] text-white/50 shrink-0">
                    {current.source === 'Live Weather Station' ? 'Live Station' : 'Model'}
                  </span>
                </div>
                <p className="pt-2 text-[11px] leading-relaxed text-white/80">
                  {conditionReason}
                </p>
                {current.verification?.consensus_note && (
                  <p className="pt-1.5 text-[10px] leading-snug text-emerald-300/85">
                    {current.verification.consensus_note}
                  </p>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div
      style={tileStyle}
      className={`min-h-[260px] sm:min-h-[280px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between gap-4 relative ${tileClassName}`}
    >
      {/* Clipped background glow/rim wrapper so content never overflows or gets cut off */}
      <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
        <div
          className="absolute -top-20 -right-16 w-64 h-48 rounded-full opacity-60 transition-colors duration-500"
          style={{ background: 'radial-gradient(ellipse at center, var(--glow-color) 0%, transparent 72%)' }}
        />
        <div
          className="absolute inset-x-0 top-0 h-[2px] opacity-80 transition-opacity duration-500"
          style={{ background: 'linear-gradient(90deg, var(--accent-1), var(--accent-2))' }}
        />
      </div>

      {/* Block 1 & 2: Header (Location Name + Clock + Freshness/[i]) & Cleanly Deduplicated Subtitle */}
      <div className="space-y-1 relative z-10">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <h1
                title={locationName}
                className={`${titleSizeClass} font-semibold tracking-tight text-white leading-tight line-clamp-2 break-words`}
              >
                {locationName}
              </h1>
              <LiveClock timezone={tz} className="text-xs font-medium shrink-0" style={{ color: 'var(--accent-1)' }} />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            {updatedTime && updatedTime !== '--:--' && (
              <motion.button
                type="button"
                onClick={handleRefreshClick}
                whileTap={{ scale: 0.94 }}
                title="Refresh live weather"
                aria-label="Refresh live weather"
                className="flex items-center gap-1.5 min-h-[36px] sm:min-h-0 py-1 sm:py-0 px-1.5 sm:px-0 -my-1 sm:my-0 text-[10px] text-white/55 hover:text-white transition-colors tabular-nums whitespace-nowrap"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${isRefreshing ? 'bg-sky-400' : 'bg-emerald-400'} atmos-live-pulse`} />
                <span>Updated {updatedTime} · Live</span>
                <RefreshCw
                  className={`w-3 h-3 ${isRefreshing ? 'animate-spin text-sky-300' : ''}`}
                  style={
                    isRefreshing
                      ? undefined
                      : {
                          transform: `rotate(${manualSpinCount * 360}deg)`,
                          transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }
                  }
                />
              </motion.button>
            )}
            <InfoButton onClick={(anchorEl) => onOpenExplainer('hero', anchorEl)} title="About temperature" />
          </div>
        </div>

        {subLabel && (
          <p
            title={subLabel}
            className="text-xs sm:text-sm text-white/60 leading-snug line-clamp-2 break-words"
          >
            {subLabel}
          </p>
        )}
      </div>

      {/* Block 3: Main Temperature + Condition/Feels-Like/H-L Row */}
      <div className="flex flex-wrap sm:flex-nowrap items-end justify-between gap-3 sm:gap-4 relative z-10 tabular-nums">
        <div className="flex items-start leading-none shrink-0">
          <AnimatedNumber
            value={tempNum}
            duration={540}
            delay={tileDelay + 40}
            className="text-5xl min-[400px]:text-6xl sm:text-7xl font-light tracking-tighter text-white"
          />
          <span className="text-xl sm:text-2xl font-light text-white/65 ml-1 mt-1">
            °{unit}
          </span>
        </div>

        <div className="text-right space-y-1 flex flex-col items-end min-w-0 ml-auto">
          <button
            ref={conditionTriggerRef}
            type="button"
            onMouseEnter={handleOpenConditionHover}
            onMouseLeave={handleScheduleCloseConditionHover}
            onClick={handleConditionClick}
            aria-label={`Live condition: ${conditionLabel}. Hover for reason or click for details`}
            className="atmos-info-trigger inline-flex items-center gap-2 min-h-[40px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 -mr-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] hover:border-white/[0.20] transition-[background-color,border-color] duration-200 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-white/30"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`${current.condition_slug || 'clear-day'}-${conditionLabel}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22, ease: EASE_OUT }}
                className="inline-flex items-center gap-2"
              >
                <MinimalWeatherIcon
                  slug={current.condition_slug || 'clear-day'}
                  isDay={current.is_day ?? 1}
                  className="w-5 h-5 shrink-0 atmos-icon-breathe"
                />
                <span className="text-sm sm:text-base font-medium text-white whitespace-nowrap">
                  {conditionLabel}
                </span>
              </motion.span>
            </AnimatePresence>
            <span
              aria-hidden={isConditionHovered}
              className={`w-4 h-4 rounded-full flex items-center justify-center text-white/45 transition-[opacity,transform] duration-[180ms] ease-out ${
                isConditionHovered ? 'opacity-0 scale-75 pointer-events-none' : 'opacity-100 scale-100'
              }`}
            >
              <Info className="w-3.5 h-3.5" />
            </span>
          </button>

          <div className="text-xs text-white/65 tabular-nums">
            Feels like{' '}
            <AnimatedNumber value={feelsLikeNum} suffix="°" duration={460} delay={tileDelay + 70} />{' '}
            · Wet-bulb{' '}
            <AnimatedNumber value={wetBulbNum} suffix="°" duration={460} delay={tileDelay + 90} />
          </div>
          <div className="text-xs text-white/80 font-medium tabular-nums">
            H: <AnimatedNumber value={tempMaxNum} suffix="°" duration={480} delay={tileDelay + 90} />{' '}
            · L: <AnimatedNumber value={tempMinNum} suffix="°" duration={480} delay={tileDelay + 110} />
          </div>
          {anomalyPill && (
            <div className="pt-0.5 flex justify-end">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-medium tabular-nums transition-colors duration-300 ${anomalyPill.className}`}
              >
                {anomalyPill.value !== null ? (
                  <AnimatedNumber
                    value={anomalyPill.value}
                    decimals={1}
                    prefix={anomalyPill.prefix}
                    suffix={anomalyPill.suffix}
                    duration={460}
                    delay={tileDelay + 120}
                  />
                ) : (
                  anomalyPill.text
                )}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Block 4: Bottom Advice + Tags Row */}
      <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 relative z-[1]">
        <StaggerRow index={0} visible={tileVisible} delayBase={tileDelay + 120} stepMs={40} className="min-w-0 flex-1">
          <span className="text-xs text-white/80 leading-snug block">{comfortSummary}</span>
        </StaggerRow>
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {tags.map((tag, idx) => (
              <StaggerRow
                key={tag}
                index={idx + 1}
                visible={tileVisible}
                delayBase={tileDelay + 120}
                stepMs={40}
                className="inline-flex"
              >
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-white/90 bg-white/[0.09] hover:bg-white/[0.16] transition-colors duration-200 cursor-default">
                  <TagIcon tag={tag} />
                  <span>{tag}</span>
                </span>
              </StaggerRow>
            ))}
          </div>
        )}
      </div>

      {conditionHoverPortal}
    </div>
  );
}

export default React.memo(HeroCard);
