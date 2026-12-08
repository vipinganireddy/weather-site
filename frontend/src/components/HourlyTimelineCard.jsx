import React, { useState, useRef, useCallback, useLayoutEffect, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import InfoButton from './InfoButton';
import { formatTime12h } from '../utils/timeFormat';
import { convertTemp, convertSpeed } from '../utils/units';
import { EASE_OUT } from '../utils/motion';

function formatHourLabel(timeStr, index) {
  if (index === 0) return 'Now';
  return formatTime12h(timeStr, false);
}

function buildCurvedPath(pts) {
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

const CHANNELS = [
  {
    id: 'temp',
    label: 'Temp',
    stops: ['#22D3EE', '#34D399', '#FBBF24', '#FB7185'],
    dot: '#FBBF24',
  },
  {
    id: 'feels',
    label: 'Feels',
    stops: ['#FB923C', '#F59E0B', '#FBBF24', '#F43F5E'],
    dot: '#FB923C',
  },
  {
    id: 'precip',
    label: 'Rain',
    stops: ['#38BDF8', '#2DD4BF', '#3B82F6', '#8B5CF6'],
    dot: '#38BDF8',
  },
  {
    id: 'wind',
    label: 'Wind',
    stops: ['#38BDF8', '#818CF8', '#A78BFA', '#C084FC'],
    dot: '#818CF8',
  },
  {
    id: 'humidity',
    label: 'Humidity',
    stops: ['#67E8F9', '#22D3EE', '#34D399', '#3B82F6'],
    dot: '#22D3EE',
  },
  {
    id: 'uv',
    label: 'UV',
    stops: ['#10B981', '#FACC15', '#F97316', '#F43F5E'],
    dot: '#FACC15',
  },
];

function HourlyTimelineCard({
  hourly = [],
  minutely15 = [],
  unit,
  onOpenExplainer,
  tileClassName = '',
  tileStyle = undefined,
  tileVisible = true,
  tileDelay = 0,
}) {
  const [activeChannel, setActiveChannel] = useState('temp');
  const [hoverIndex, setHoverIndex] = useState(null);
  const [lastActiveCoord, setLastActiveCoord] = useState(null);
  const [wasHovering, setWasHovering] = useState(false);
  const [hasShown, setHasShown] = useState(tileVisible);

  useEffect(() => {
    if (tileVisible) {
      setHasShown(true);
    }
  }, [tileVisible]);
  const svgRef = useRef(null);
  const linePathRef = useRef(null);
  const areaPathRef = useRef(null);
  const animPtsRef = useRef(null);
  const morphRafRef = useRef(null);

  const hasHourly = Array.isArray(hourly) && hourly.length > 0;
  const points = useMemo(() => (hasHourly ? hourly.slice(0, 24) : []), [hasHourly, hourly]);
  const channelObj = CHANNELS.find((c) => c.id === activeChannel) || CHANNELS[0];

  const nextHourSlots = Array.isArray(minutely15) ? minutely15.slice(0, 5) : [];
  const maxNextHourMm = nextHourSlots.length
    ? Math.max(...nextHourSlots.map((s) => Number(s.precipitation || 0)))
    : 0;
  const hasNextHourRain = maxNextHourMm > 0.01;

  const coords = useMemo(() => {
    let values = [];
    if (hasHourly) {
      if (activeChannel === 'temp') {
        values = points.map((p) => convertTemp(p.temp, unit) ?? 20);
      } else if (activeChannel === 'feels') {
        values = points.map((p) => convertTemp(p.feels_like ?? p.temp, unit) ?? 20);
      } else if (activeChannel === 'precip') {
        values = points.map((p) => p.precip_prob ?? 0);
      } else if (activeChannel === 'wind') {
        values = points.map((p) => convertSpeed(p.wind_speed ?? 0, unit) ?? 0);
      } else if (activeChannel === 'uv') {
        values = points.map((p) => p.uv_index ?? 0);
      } else {
        values = points.map((p) => p.humidity ?? 50);
      }
    }

    const rawMin = values.length ? Math.min(...values) : 0;
    const rawMax = values.length ? Math.max(...values) : 10;

    let minV = Math.floor(rawMin) - 2;
    let maxV = Math.max(minV + 6, Math.ceil(rawMax) + 2);
    if (activeChannel === 'precip' || activeChannel === 'humidity') {
      minV = 0;
      maxV = activeChannel === 'humidity' ? 100 : Math.max(40, Math.ceil(rawMax / 10) * 10 + 10);
    } else if (activeChannel === 'uv') {
      minV = 0;
      maxV = Math.max(6, Math.ceil(rawMax) + 2);
    }
    const r = Math.max(maxV - minV, 1);

    const svgW = 680;
    const svgH = 128;
    const pX = 28;
    const pTop = 30;
    const pBottom = 14;
    const pWidth = svgW - pX * 2;
    const pHeight = svgH - pTop - pBottom;

    const cList = points.map((p, i) => {
      const v = values[i];
      const x = pX + (i / Math.max(points.length - 1, 1)) * pWidth;
      const y = pTop + (1 - (v - minV) / r) * pHeight;
      return { x, y, val: v, raw: p, index: i };
    });
    return cList;
  }, [hasHourly, activeChannel, points, unit]);

  const svgWidth = 680;
  const svgHeight = 128;
  const padX = 28;
  const padTop = 30;
  const padBottom = 14;
  const plotWidth = svgWidth - padX * 2;
  const plotHeight = svgHeight - padTop - padBottom;

  const linePath = buildCurvedPath(coords);
  const areaBottom = svgHeight - padBottom + 4;
  const areaPath = buildAreaPath(linePath, coords, areaBottom);

  // Smoothly morph SVG curve paths when switching channels, units, or refreshing live values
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
      const nextLine = buildCurvedPath(targetPts);
      const nextArea = buildAreaPath(nextLine, targetPts, areaBottom);
      lineEl.setAttribute('d', nextLine);
      areaEl.setAttribute('d', nextArea);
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

    // Hold previous curve path before paint so there is zero 1-frame snap
    const initLine = buildCurvedPath(fromPts);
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

      const dLine = buildCurvedPath(interpPts);
      const dArea = buildAreaPath(dLine, interpPts, areaBottom);
      lineEl.setAttribute('d', dLine);
      areaEl.setAttribute('d', dArea);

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

  const formatPointVal = (v) => {
    if (activeChannel === 'temp' || activeChannel === 'feels') return `${Math.round(v)}°`;
    if (activeChannel === 'precip' || activeChannel === 'humidity') return `${Math.round(v)}%`;
    if (activeChannel === 'uv') return Number(v).toFixed(1);
    return `${Math.round(v)}`;
  };

  const labelIndices = coords.filter((_, i) => i % 3 === 0);
  const activeCoord = hoverIndex !== null ? coords[hoverIndex] || null : null;
  const isHovering = activeCoord !== null;
  const displayCoord = activeCoord || lastActiveCoord || coords[0];
  const shouldSlideIndicator = wasHovering && isHovering;
  const curveDrawn = tileVisible || hasShown;

  const updateIndexFromPointer = useCallback(
    (e) => {
      const svgEl = svgRef.current;
      if (!svgEl || coords.length === 0) return;

      let svgX = null;
      const ctm = svgEl.getScreenCTM?.();
      if (ctm) {
        const pt = svgEl.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const local = pt.matrixTransform(ctm.inverse());
        svgX = local.x;
      } else {
        const rect = svgEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        svgX = ((e.clientX - rect.left) / rect.width) * svgWidth;
      }

      const ratio = Math.min(Math.max((svgX - padX) / plotWidth, 0), 1);
      const nextIdx = Math.round(ratio * (coords.length - 1));
      setWasHovering(hoverIndex !== null);
      setHoverIndex((prev) => (prev === nextIdx ? prev : nextIdx));
      if (coords[nextIdx]) {
        setLastActiveCoord(coords[nextIdx]);
      }
    },
    [coords, plotWidth, hoverIndex]
  );

  const handlePointerLeave = useCallback(() => {
    setWasHovering(false);
    setHoverIndex(null);
  }, []);

  if (!hasHourly || coords.length === 0) return null;

  return (
    <div
      style={tileStyle}
      className={`min-h-[260px] sm:min-h-[280px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between gap-2 ${tileClassName}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-medium text-white/65">24-Hour Forecast</span>
          <AnimatePresence initial={false}>
            {activeCoord && (
              <motion.span
                key="hourly-hover-readout"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14, ease: EASE_OUT }}
                className="text-[11px] font-medium tabular-nums"
                style={{ color: channelObj.dot }}
              >
                {formatHourLabel(activeCoord.raw.time, activeCoord.index)} · {formatPointVal(activeCoord.val)}
                {activeChannel === 'wind' ? (unit === 'F' ? ' mph' : ' km/h') : ''}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="flex items-center gap-2 max-w-full">
          <div className="flex items-center p-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] overflow-x-auto scrollbar-none max-w-full">
            {CHANNELS.map((tab) => {
              const isSelected = activeChannel === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setActiveChannel(tab.id)}
                  className={`relative shrink-0 whitespace-nowrap px-2.5 py-1 sm:py-0.5 min-h-[32px] sm:min-h-0 text-[11px] font-medium rounded-full transition-colors outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${
                    isSelected ? 'text-white' : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="hourly-metric-tab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-white/[0.20]"
                    />
                  )}
                  <span className="relative z-[1]">{tab.label}</span>
                </motion.button>
              );
            })}
          </div>
          <InfoButton onClick={(anchorEl) => onOpenExplainer('timeline', anchorEl)} title="About 24-hour forecast" />
        </div>
      </div>

      {/* Next-Hour Precipitation Micro-Strip */}
      <div className="flex items-center justify-between gap-3 py-1.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-cyan-300/85 font-medium">Next-Hour Rain</span>
          <InfoButton onClick={(anchorEl) => onOpenExplainer('next_hour', anchorEl)} title="About next-hour rain" />
        </div>

        {hasNextHourRain && nextHourSlots.length > 0 ? (
          <div className="flex items-end gap-3 tabular-nums">
            {nextHourSlots.map((slot, idx) => {
              const barH = Math.max(3, Math.min(14, (slot.precipitation / Math.max(maxNextHourMm, 1)) * 14));
              return (
                <div key={slot.time || idx} className="flex flex-col items-center gap-0.5">
                  <div className="h-3.5 flex items-end">
                    <div
                      className="w-2.5 rounded-sm bg-gradient-to-t from-cyan-400 to-sky-300"
                      style={{
                        height: `${barH}px`,
                        transformOrigin: 'bottom center',
                        transform: `scaleY(${curveDrawn ? 1 : 0})`,
                        transition: `transform 520ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 140 + idx * 45}ms`,
                      }}
                    />
                  </div>
                  <span className="text-[9px] text-white/60">
                    {idx === 0 ? 'Now' : `+${slot.offset_mins}m`}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <span className="text-[11px] text-white/60">
            No rain expected in the next hour
          </span>
        )}
      </div>

      {/* Single Continuous Pointer Surface + GPU Indicator Glide (Zero Discrete Hitbox Flicker) */}
      <div
        className="relative w-full my-auto select-none outline-none cursor-crosshair touch-pan-y"
        onPointerMove={updateIndexFromPointer}
        onPointerDown={updateIndexFromPointer}
        onPointerLeave={handlePointerLeave}
        onPointerCancel={handlePointerLeave}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-[116px] sm:h-[126px] overflow-visible select-none pointer-events-none"
        >
          <defs className="pointer-events-none">
            <linearGradient id={`hourlyStroke-${activeChannel}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={channelObj.stops[0]} />
              <stop offset="35%" stopColor={channelObj.stops[1]} />
              <stop offset="70%" stopColor={channelObj.stops[2]} />
              <stop offset="100%" stopColor={channelObj.stops[3]} />
            </linearGradient>
            <linearGradient id={`hourlyFill-${activeChannel}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={channelObj.stops[1]} stopOpacity="0.28" />
              <stop offset="65%" stopColor={channelObj.stops[0]} stopOpacity="0.08" />
              <stop offset="100%" stopColor={channelObj.stops[0]} stopOpacity="0" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((frac, idx) => {
            const gy = padTop + frac * plotHeight;
            return (
              <line
                key={idx}
                x1={padX}
                y1={gy}
                x2={svgWidth - padX}
                y2={gy}
                stroke="rgba(255, 255, 255, 0.06)"
                strokeWidth="1"
                className="pointer-events-none"
              />
            );
          })}

          <path
            ref={areaPathRef}
            d={areaPath}
            fill={`url(#hourlyFill-${activeChannel})`}
            className="pointer-events-none"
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
            stroke={`url(#hourlyStroke-${activeChannel})`}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeDasharray="1 1"
            className="pointer-events-none"
            style={{
              strokeDashoffset: curveDrawn ? 0 : 1,
              transition: `stroke-dashoffset 800ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 110}ms`,
            }}
          />

          {labelIndices.map((c, dotIdx) => (
            <g
              key={`lbl-${c.index}`}
              className="pointer-events-none"
              style={{
                opacity: curveDrawn ? 1 : 0,
                transform: `translate3d(${c.x}px, ${c.y}px, 0)`,
                transition: `transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms cubic-bezier(0.22, 1, 0.36, 1) ${tileDelay + 180 + dotIdx * 25}ms`,
              }}
            >
              <circle
                cx={0}
                cy={0}
                r={3}
                fill="#ffffff"
                stroke="#0B0C0F"
                strokeWidth="1.5"
                style={{
                  transform: `scale(${hoverIndex === c.index ? 1.45 : 1})`,
                  transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
              <text
                x={0}
                y={-11}
                textAnchor="middle"
                fill="rgba(255, 255, 255, 0.94)"
                fontSize="12"
                fontWeight="500"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPointVal(c.val)}
              </text>
            </g>
          ))}

          {/* Persistent GPU-composited Crosshair + Active Dot */}
          <g
            className="pointer-events-none"
            style={{
              opacity: isHovering ? 1 : 0,
              transform: `translate3d(${displayCoord.x}px, 0, 0)`,
              transition: shouldSlideIndicator
                ? 'transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease'
                : 'opacity 120ms ease',
            }}
          >
            <line
              x1={0}
              y1={padTop - 4}
              x2={0}
              y2={areaBottom}
              stroke="rgba(255, 255, 255, 0.32)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          </g>

          <g
            className="pointer-events-none"
            style={{
              opacity: isHovering ? 1 : 0,
              transform: `translate3d(${displayCoord.x}px, ${displayCoord.y}px, 0)`,
              transition: shouldSlideIndicator
                ? 'transform 110ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease'
                : 'opacity 120ms ease',
            }}
          >
            <circle cx={0} cy={0} r="9" fill={`${channelObj.dot}44`} />
            <circle
              cx={0}
              cy={0}
              r="4.8"
              fill="#ffffff"
              stroke={channelObj.dot}
              strokeWidth="2"
              style={{
                transform: `scale(${isHovering ? 1.15 : 0.85})`,
                transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
            {displayCoord.index % 3 !== 0 && (
              <text
                x={0}
                y={-12}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="12"
                fontWeight="600"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPointVal(displayCoord.val)}
              </text>
            )}
          </g>
        </svg>
      </div>

      {/* Bottom 12-Hour Time Labels */}
      <div className="flex justify-between px-1 sm:px-2 pt-1.5 border-t border-white/[0.08] text-[10px] sm:text-[11px] text-white/55 tabular-nums select-none">
        {labelIndices.map((c) => (
          <span key={`time-${c.index}`}>{formatHourLabel(c.raw.time, c.index)}</span>
        ))}
      </div>
    </div>
  );
}

export default React.memo(HourlyTimelineCard);
