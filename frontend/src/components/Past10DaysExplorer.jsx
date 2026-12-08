import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import MinimalWeatherIcon from './MinimalWeatherIcon';
import InfoButton from './InfoButton';
import { formatTime12h } from '../utils/timeFormat';
import { convertTemp, convertSpeed } from '../utils/units';
import { EASE_OUT } from '../utils/motion';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';

const AXIS_HOUR_INDICES = [0, 4, 8, 12, 16, 20, 23];

function buildPath(pts) {
  if (!pts || pts.length === 0) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? 0 : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function buildAreaPath(lineD, pts, areaBottom) {
  if (!lineD || !pts || pts.length === 0) return '';
  return `${lineD} L ${pts[pts.length - 1].x} ${areaBottom} L ${pts[0].x} ${areaBottom} Z`;
}

function Past10DaysExplorer({
  past10Days = [],
  unit = 'C',
  onOpenExplainer,
  tileClassName = '',
  tileStyle = undefined,
  tileVisible = true,
  tileDelay = 420,
}) {
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedHourIdx, setSelectedHourIdx] = useState(12); // Default noon
  const [hasShown, setHasShown] = useState(tileVisible);

  useEffect(() => {
    if (tileVisible) {
      setHasShown(true);
    }
  }, [tileVisible]);
  const linePathRef = useRef(null);
  const areaPathRef = useRef(null);
  const animPtsRef = useRef(null);
  const morphRafRef = useRef(null);
  const curveDrawn = tileVisible || hasShown;

  const hasPastDays = Array.isArray(past10Days) && past10Days.length > 0;
  const activeDay = hasPastDays ? (past10Days[selectedDayIdx] || past10Days[0]) : null;
  const hours = useMemo(
    () => (activeDay && Array.isArray(activeDay.hours) ? activeDay.hours : []),
    [activeDay]
  );
  const clampedHourIdx = Math.min(Math.max(selectedHourIdx, 0), Math.max(0, hours.length - 1));
  const activeHour = hours[clampedHourIdx] || null;

  // Build smooth 24h (12:00 AM - 11:00 PM) temperature SVG curve for the selected past day
  const svgW = 720;
  const svgH = 110;
  const padX = 20;
  const padTop = 24;
  const padBot = 14;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padTop - padBot;

  const coords = useMemo(() => {
    const temps = hours.map((h) => convertTemp(h.temp, unit) ?? 20);
    const minT = temps.length ? Math.floor(Math.min(...temps)) - 2 : 10;
    const maxT = temps.length ? Math.max(minT + 5, Math.ceil(Math.max(...temps)) + 2) : 30;
    const rangeT = Math.max(maxT - minT, 1);

    return hours.map((h, i) => {
      const val = temps[i];
      const x = padX + (i / Math.max(hours.length - 1, 1)) * plotW;
      const y = padTop + (1 - (val - minT) / rangeT) * plotH;
      return { x, y, val, hour: h, index: i };
    });
  }, [hours, unit, plotW, plotH]);

  const linePath = buildPath(coords);
  const areaBottom = svgH - padBot + 4;
  const areaPath = buildAreaPath(linePath, coords, areaBottom);

  useLayoutEffect(() => {
    const targetPts = coords.map((c) => ({ x: c.x, y: c.y }));
    const lineEl = linePathRef.current;
    const areaEl = areaPathRef.current;
    if (!lineEl || !areaEl || targetPts.length === 0) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (morphRafRef.current !== null) {
      cancelAnimationFrame(morphRafRef.current);
      morphRafRef.current = null;
    }

    if (
      reducedMotion ||
      !animPtsRef.current ||
      animPtsRef.current.length !== targetPts.length
    ) {
      animPtsRef.current = targetPts.map((p) => ({ ...p }));
      const nextLine = buildPath(targetPts);
      lineEl.setAttribute('d', nextLine);
      areaEl.setAttribute('d', buildAreaPath(nextLine, targetPts, areaBottom));
      return;
    }

    const fromPts = animPtsRef.current.map((p) => ({ ...p }));
    const changed = fromPts.some(
      (p, idx) =>
        Math.abs(p.y - targetPts[idx].y) > 0.25 ||
        Math.abs(p.x - targetPts[idx].x) > 0.25
    );

    if (!changed) {
      animPtsRef.current = targetPts.map((p) => ({ ...p }));
      return;
    }

    const initLine = buildPath(fromPts);
    lineEl.setAttribute('d', initLine);
    areaEl.setAttribute('d', buildAreaPath(initLine, fromPts, areaBottom));

    let startTime = null;
    const duration = 420;

    const tick = (now) => {
      if (startTime === null) startTime = now;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const interpPts = targetPts.map((tp, idx) => ({
        x: fromPts[idx].x + (tp.x - fromPts[idx].x) * eased,
        y: fromPts[idx].y + (tp.y - fromPts[idx].y) * eased,
      }));
      animPtsRef.current = interpPts;

      const dLine = buildPath(interpPts);
      lineEl.setAttribute('d', dLine);
      areaEl.setAttribute('d', buildAreaPath(dLine, interpPts, areaBottom));

      if (t < 1) {
        morphRafRef.current = requestAnimationFrame(tick);
      } else {
        animPtsRef.current = targetPts.map((p) => ({ ...p }));
        morphRafRef.current = null;
      }
    };

    morphRafRef.current = requestAnimationFrame(tick);
  }, [coords, areaBottom]);

  useEffect(() => {
    return () => {
      if (morphRafRef.current !== null) {
        cancelAnimationFrame(morphRafRef.current);
      }
    };
  }, []);

  if (!hasPastDays || !activeDay) return null;

  const activeCoord = coords[clampedHourIdx] || null;
  const tickHours = AXIS_HOUR_INDICES.filter((idx) => idx < hours.length);

  return (
    <section
      style={tileStyle}
      className={`col-span-12 min-h-[400px] sm:min-h-[420px] rounded-2xl atmos-glass p-4 sm:p-5 space-y-4 sm:space-y-5 ${tileClassName}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <h2 className="text-xs font-medium text-white/75">Past 10 Days</h2>
          <span className="text-[11px] text-white/45">
            Select a date and scrub any hour (12 AM – 11 PM)
          </span>
        </div>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('past10', anchorEl)} title="About past 10 days archive" />
      </div>

      {/* Top Strip: Horizontally swipeable date strip on < lg, 10-column grid on desktop */}
      <div className="flex lg:grid lg:grid-cols-10 gap-2 overflow-x-auto lg:overflow-visible scrollbar-none pb-1 lg:pb-0 snap-x snap-mandatory">
        {past10Days.map((d, idx) => {
          const isSelected = idx === selectedDayIdx;
          return (
            <StaggerRow
              key={d.date}
              index={idx}
              visible={tileVisible}
              delayBase={tileDelay + 40}
              stepMs={22}
              className="min-w-[82px] sm:min-w-[90px] lg:min-w-0 shrink-0 lg:shrink snap-start"
            >
              <motion.button
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                onClick={() => setSelectedDayIdx(idx)}
                className={`relative w-full min-h-[76px] h-full rounded-xl p-2.5 flex flex-col items-center justify-between gap-1.5 transition-colors duration-150 cursor-pointer text-center border overflow-hidden ${
                  isSelected
                    ? 'border-white/25'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.06]'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="past-day-pill"
                    transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                    className="absolute inset-0 bg-white/[0.14]"
                  />
                )}

                <div className="relative z-[1] leading-tight">
                  <span className={`block text-[11px] ${isSelected ? 'font-semibold text-white' : 'font-medium text-white/80'}`}>
                    {d.dayShort}
                  </span>
                  <span className="block text-[10px] text-white/50 tabular-nums mt-0.5">
                    {d.displayDate}
                  </span>
                </div>

                <div className="relative z-[1]">
                  <MinimalWeatherIcon slug={d.condition_slug} isDay={1} className="w-4 h-4 my-0.5" />
                </div>

                <div className="relative z-[1] text-[11px] tabular-nums">
                  <span className="text-white/55">
                    <AnimatedNumber value={convertTemp(d.temp_min, unit)} suffix="°" duration={420} delay={tileDelay + idx * 20 + 40} />
                  </span>
                  <span className="text-white/30 mx-0.5">/</span>
                  <span className="text-white font-medium">
                    <AnimatedNumber value={convertTemp(d.temp_max, unit)} suffix="°" duration={420} delay={tileDelay + idx * 20 + 55} />
                  </span>
                </div>
              </motion.button>
            </StaggerRow>
          );
        })}
      </div>

      {/* Selected Day Summary + Full 24h Interactive Breakdown */}
      <div className="pt-4 border-t border-white/[0.08] space-y-4">
          {/* Daily Summary Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeDay.date}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="flex items-center gap-3"
              >
                <MinimalWeatherIcon slug={activeDay.condition_slug} isDay={1} className="w-6 h-6" />
                <div>
                  <div className="text-sm font-medium text-white">
                    {activeDay.dayName}, {activeDay.displayDate}
                  </div>
                  <div className="text-xs text-white/55">{activeDay.condition}</div>
                </div>
              </motion.div>
            </AnimatePresence>

            <div className="flex flex-wrap items-center gap-4 text-xs text-white/65 tabular-nums">
              <span>
                High / Low{' '}
                <strong className="text-white font-medium">
                  <AnimatedNumber value={convertTemp(activeDay.temp_max, unit)} suffix="°" duration={400} /> /{' '}
                  <AnimatedNumber value={convertTemp(activeDay.temp_min, unit)} suffix="°" duration={400} />
                </strong>
              </span>
              <span>
                Rain{' '}
                <strong className="text-white font-medium">
                  <AnimatedNumber value={Number(activeDay.precip_sum ?? 0)} decimals={1} suffix=" mm" duration={400} />
                </strong>
              </span>
              <span>
                Max Wind{' '}
                <strong className="text-white font-medium">
                  <AnimatedNumber
                    value={convertSpeed(activeDay.wind_max, unit)}
                    suffix={` ${unit === 'F' ? 'mph' : 'km/h'}`}
                    duration={400}
                  />
                </strong>
              </span>
              <span>
                Peak UV{' '}
                <strong className="text-white font-medium">
                  <AnimatedNumber value={Number(activeDay.uv_max ?? 0)} decimals={1} duration={400} />
                </strong>
              </span>
              <span>
                Sun{' '}
                <strong className="text-white font-medium">
                  {formatTime12h(activeDay.sunrise, true)} – {formatTime12h(activeDay.sunset, true)}
                </strong>
              </span>
            </div>
          </div>

          {/* Interactive 24-Hour Temperature Curve + Scrubber (All 24 hours 0..23) */}
          {hours.length > 0 && (
            <div className="space-y-3">
              <div className="relative w-full">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-[104px] sm:h-[112px] overflow-visible select-none">
                  <defs>
                    <linearGradient id="pastDayStroke" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#22D3EE" />
                      <stop offset="40%" stopColor="#34D399" />
                      <stop offset="75%" stopColor="#FBBF24" />
                      <stop offset="100%" stopColor="#FB7185" />
                    </linearGradient>
                    <linearGradient id="pastDayArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                    </linearGradient>
                  </defs>

                  {[0, 0.5, 1].map((f, idx) => (
                    <line
                      key={idx}
                      x1={padX}
                      y1={padTop + f * plotH}
                      x2={svgW - padX}
                      y2={padTop + f * plotH}
                      stroke="rgba(255,255,255,0.06)"
                      strokeWidth="1"
                    />
                  ))}

                  <path
                    ref={areaPathRef}
                    d={areaPath}
                    fill="url(#pastDayArea)"
                    style={{
                      opacity: curveDrawn ? 1 : 0,
                      transition: `opacity 680ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 220}ms`,
                    }}
                  />
                  <path
                    ref={linePathRef}
                    d={linePath}
                    fill="none"
                    pathLength={1}
                    stroke="url(#pastDayStroke)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeDasharray="1 1"
                    style={{
                      strokeDashoffset: curveDrawn ? 0 : 1,
                      transition: `stroke-dashoffset 820ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 120}ms`,
                    }}
                  />

                  {coords
                    .filter((c) => AXIS_HOUR_INDICES.includes(c.index))
                    .map((c, dotIdx) => (
                      <g
                        key={`pt-${c.index}`}
                        className="pointer-events-none"
                        style={{
                          opacity: curveDrawn ? 1 : 0,
                          transform: `translate3d(${c.x}px, ${c.y}px, 0)`,
                          transition: `transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 180 + dotIdx * 30}ms`,
                        }}
                      >
                        <text
                          x={0}
                          y={-10}
                          textAnchor="middle"
                          fill="rgba(255,255,255,0.78)"
                          fontSize="11"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {Math.round(c.val)}°
                        </text>
                      </g>
                    ))}

                  {coords.map((c) => (
                    <rect
                      key={`hit-${c.index}`}
                      x={c.x - plotW / (hours.length * 2)}
                      y={0}
                      width={plotW / hours.length}
                      height={svgH}
                      fill="transparent"
                      className="cursor-pointer"
                      onClick={() => setSelectedHourIdx(c.index)}
                    />
                  ))}

                  {activeCoord && (
                    <>
                      <g
                        className="pointer-events-none"
                        style={{
                          transform: `translate3d(${activeCoord.x}px, 0, 0)`,
                          transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      >
                        <line
                          x1={0}
                          y1={padTop - 4}
                          x2={0}
                          y2={areaBottom}
                          stroke="rgba(255,255,255,0.35)"
                          strokeWidth="1"
                          strokeDasharray="2 3"
                        />
                      </g>
                      <g
                        className="pointer-events-none"
                        style={{
                          transform: `translate3d(${activeCoord.x}px, ${activeCoord.y}px, 0)`,
                          transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      >
                        <circle cx={0} cy={0} r="9" fill="rgba(56, 189, 248, 0.25)" />
                        <circle
                          cx={0}
                          cy={0}
                          r="5"
                          fill="#ffffff"
                          stroke="#38bdf8"
                          strokeWidth="2"
                        />
                      </g>
                    </>
                  )}
                </svg>
              </div>

              {/* Smooth 0-23 Hour Scrubber + Crisp 12-Hour Axis Buttons */}
              <div className="space-y-2">
                <div className="py-1.5 sm:py-0.5">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, hours.length - 1)}
                    value={clampedHourIdx}
                    onChange={(e) => setSelectedHourIdx(Number(e.target.value))}
                    aria-label="Select hour of day"
                    className="atmos-slider w-full accent-sky-400 cursor-pointer h-1.5 bg-white/[0.12] rounded-full"
                  />
                </div>

                <div className="flex items-center justify-between gap-1 overflow-x-auto scrollbar-none py-0.5">
                  {tickHours.map((hIdx) => {
                    const slot = hours[hIdx];
                    if (!slot) return null;
                    const isActive = clampedHourIdx === hIdx;
                    return (
                      <motion.button
                        key={slot.time}
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setSelectedHourIdx(hIdx)}
                        className={`shrink-0 min-h-[36px] sm:min-h-0 px-2 py-1 rounded-full text-[11px] tabular-nums transition-colors duration-150 ${
                          isActive
                            ? 'bg-white/[0.18] text-white font-medium'
                            : 'text-white/55 hover:text-white hover:bg-white/[0.08]'
                        }`}
                      >
                        {formatTime12h(slot.time, false)}
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {/* Exact Recorded Conditions for Selected Time (12:00 AM - 11:00 PM) */}
              {activeHour && (
                <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <MinimalWeatherIcon
                      slug={activeHour.condition_slug}
                      isDay={activeHour.is_day}
                      className="w-7 h-7"
                    />
                    <div>
                      <div className="flex items-baseline gap-2.5">
                        <AnimatedNumber
                          value={convertTemp(activeHour.temp, unit)}
                          suffix={`°${unit}`}
                          duration={360}
                          className="text-2xl font-light text-white"
                        />
                        <span className="text-xs font-medium text-white/90">
                          {activeHour.condition}
                        </span>
                      </div>
                      <div className="text-[11px] text-white/55 tabular-nums">
                        {activeDay.dayName}, {activeDay.displayDate} · {formatTime12h(activeHour.time, true)} · Feels like{' '}
                        <AnimatedNumber value={convertTemp(activeHour.feels_like, unit)} suffix="°" duration={360} />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3 sm:gap-5 text-xs tabular-nums">
                    <div>
                      <span className="block text-[10px] text-white/50">Humidity</span>
                      <span className="text-white font-medium">
                        <AnimatedNumber value={Number(activeHour.humidity ?? 0)} suffix="%" duration={360} />
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-white/50">Wind</span>
                      <span className="text-white font-medium">
                        <AnimatedNumber
                          value={convertSpeed(activeHour.wind_speed, unit)}
                          suffix={` ${unit === 'F' ? 'mph' : 'km/h'}`}
                          duration={360}
                        />
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-white/50">Pressure</span>
                      <span className="text-white font-medium">
                        <AnimatedNumber value={Number(activeHour.pressure ?? 1013)} suffix=" hPa" duration={360} />
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-white/50">Rainfall</span>
                      <span className="text-white font-medium">
                        <AnimatedNumber value={Number(activeHour.precip_mm ?? 0)} decimals={1} suffix=" mm" duration={360} />
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
      </div>
    </section>
  );
}

export default React.memo(Past10DaysExplorer);
