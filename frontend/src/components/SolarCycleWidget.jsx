import React, { useEffect, useRef, useState } from 'react';
import { Moon } from 'lucide-react';
import InfoButton from './InfoButton';
import { formatTime12h } from '../utils/timeFormat';
import { StaggerRow } from './SmoothPrimitives';

function SolarCycleWidget({
  solar,
  diurnal,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const sunrise = formatTime12h(solar?.sunrise || '06:30', true);
  const sunset = formatTime12h(solar?.sunset || '18:00', true);
  const goldenHour = formatTime12h(solar?.golden_hour_start || '17:00', true);
  const daylight = solar?.daylight_duration_text || '11h 30m';
  const progress = Math.min(Math.max(diurnal?.solar_progress ?? 0.5, 0.0), 1.0);
  const moonName = diurnal?.lunar_name || 'Waxing Gibbous';
  const moonIllum = diurnal?.lunar_illumination ?? 50;
  const isDaylight = progress > 0.0 && progress < 1.0;

  const xStart = 12;
  const xEnd = 228;
  const horizonY = 56;
  const arcAmplitude = 42;
  const steps = 32;

  let arcPath = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = xStart + t * (xEnd - xStart);
    const y = horizonY - Math.sin(t * Math.PI) * arcAmplitude;
    arcPath += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }

  const sunGlowRef = useRef(null);
  const sunDotRef = useRef(null);
  const currentProgRef = useRef(0);
  const hasAnimatedRef = useRef(false);
  const [hasShown, setHasShown] = useState(tileVisible);
  useEffect(() => {
    if (tileVisible) setHasShown(true);
  }, [tileVisible]);
  const arcDrawn = tileVisible || hasShown;

  const sunX = xStart + progress * (xEnd - xStart);
  const sunY = horizonY - Math.sin(progress * Math.PI) * arcAmplitude;

  useEffect(() => {
    const glow = sunGlowRef.current;
    const dot = sunDotRef.current;
    if (!glow || !dot) return;

    const setPos = (p) => {
      const px = xStart + p * (xEnd - xStart);
      const py = horizonY - Math.sin(p * Math.PI) * arcAmplitude;
      glow.setAttribute('cx', px.toFixed(2));
      glow.setAttribute('cy', py.toFixed(2));
      dot.setAttribute('cx', px.toFixed(2));
      dot.setAttribute('cy', py.toFixed(2));
    };

    if (!arcDrawn) {
      hasAnimatedRef.current = false;
      currentProgRef.current = 0;
      setPos(0);
      return;
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      currentProgRef.current = progress;
      setPos(progress);
      return;
    }

    const fromP = currentProgRef.current;
    const delayMs = !hasAnimatedRef.current ? tileDelay + 70 : 0;
    hasAnimatedRef.current = true;
    let rafId = null;

    const startSweep = () => {
      const t0 = performance.now();
      const dur = 850;
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        const p = fromP + (progress - fromP) * eased;
        currentProgRef.current = p;
        setPos(p);
        if (t < 1) rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    };

    const timer = delayMs > 0 ? setTimeout(startSweep, delayMs) : null;
    if (delayMs === 0) startSweep();

    return () => {
      if (timer) clearTimeout(timer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [arcDrawn, tileDelay, progress]);

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-amber-200/85">Sun, Moon & Daylight</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('sun_moon', anchorEl)} title="About sun, moon, and daylight" />
      </div>

      <div className="w-full my-auto">
        <svg viewBox="0 0 240 68" className="w-full h-[62px] overflow-visible select-none">
          <defs>
            <linearGradient id="sunArcStroke3" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#FBBF24" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#FB7185" />
            </linearGradient>
          </defs>

          <line
            x1="6"
            y1={horizonY}
            x2="234"
            y2={horizonY}
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          <path
            d={arcPath}
            fill="none"
            stroke="rgba(255, 255, 255, 0.1)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          <path
            d={arcPath}
            pathLength={1}
            fill="none"
            stroke="url(#sunArcStroke3)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray="1 1"
            style={{
              strokeDashoffset: arcDrawn ? 0 : 1,
              opacity: arcDrawn ? 1 : 0,
              transition: `stroke-dashoffset 850ms cubic-bezier(0.22, 1, 0.36, 1) ${
                arcDrawn ? tileDelay + 70 : 0
              }ms, opacity 220ms ease ${arcDrawn ? tileDelay + 70 : 0}ms`,
            }}
          />

          <circle
            ref={sunGlowRef}
            cx={sunX}
            cy={sunY}
            r="10"
            fill={isDaylight ? 'rgba(251, 191, 36, 0.34)' : 'rgba(165, 180, 252, 0.28)'}
            style={{ opacity: arcDrawn ? 1 : 0, transition: 'opacity 300ms ease' }}
          />
          <circle
            ref={sunDotRef}
            cx={sunX}
            cy={sunY}
            r="4.4"
            fill={isDaylight ? '#FDE047' : '#C7D2FE'}
            stroke="#0B0C0F"
            strokeWidth="1.5"
            style={{ opacity: arcDrawn ? 1 : 0, transition: 'opacity 300ms ease' }}
          />
        </svg>
      </div>

      <div className="space-y-1 text-[11px] tabular-nums">
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 110}
          className="flex items-center justify-between text-white/65"
        >
          <span>
            Rise <strong className="text-white font-medium">{sunrise}</strong> · Set{' '}
            <strong className="text-white font-medium">{sunset}</strong>
          </span>
          <span className="text-amber-200 font-medium">{daylight}</span>
        </StaggerRow>
        <StaggerRow
          index={1}
          visible={tileVisible}
          delayBase={tileDelay + 110}
          className="flex items-center justify-between text-white/55"
        >
          <span className="flex items-center gap-1">
            <Moon className="w-3 h-3 text-indigo-300" />
            <span>{moonName} · {moonIllum}%</span>
          </span>
          <span className="text-rose-200/80">Golden {goldenHour}</span>
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(SolarCycleWidget);
