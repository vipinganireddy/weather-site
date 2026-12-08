import React, { useEffect, useRef, useState } from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';

function BarometricPressureWidget({
  atmosphere,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const rawMsl = Number(atmosphere?.pressure_msl);
  const msl = Number.isFinite(rawMsl) && rawMsl > 0 ? Math.round(rawMsl) : 1013;
  const rawSurface = Number(atmosphere?.surface_pressure);
  const surface = Number.isFinite(rawSurface) && rawSurface > 0 ? Math.round(rawSurface) : msl;
  const rawTrend = typeof atmosphere?.pressure_trend === 'string' ? atmosphere.pressure_trend.trim().toLowerCase() : '';

  let trendText = 'Steady → · Settled weather';
  if (rawTrend === 'rising') {
    trendText = 'Rising ↑ · Clearing skies';
  } else if (rawTrend === 'falling') {
    trendText = 'Falling ↓ · Clouds ahead';
  }

  const clamped = Math.max(980, Math.min(1040, msl));
  const frac = (clamped - 980) / 60;
  const angle = Math.PI * (1 - frac);

  const cx = 90;
  const cy = 74;
  const r = 64;
  const dotX = cx + Math.cos(angle) * r;
  const dotY = cy - Math.sin(angle) * r;

  const glowDotRef = useRef(null);
  const tipDotRef = useRef(null);
  const currentFracRef = useRef(0);
  const hasAnimatedRef = useRef(false);
  const [hasShown, setHasShown] = useState(tileVisible);
  useEffect(() => {
    if (tileVisible) setHasShown(true);
  }, [tileVisible]);
  const arcDrawn = tileVisible || hasShown;

  useEffect(() => {
    const glow = glowDotRef.current;
    const dot = tipDotRef.current;
    if (!glow || !dot) return;

    const setAnglePos = (f) => {
      const a = Math.PI * (1 - f);
      const x = cx + Math.cos(a) * r;
      const y = cy - Math.sin(a) * r;
      glow.setAttribute('cx', x.toFixed(2));
      glow.setAttribute('cy', y.toFixed(2));
      dot.setAttribute('cx', x.toFixed(2));
      dot.setAttribute('cy', y.toFixed(2));
    };

    if (!arcDrawn) {
      hasAnimatedRef.current = false;
      currentFracRef.current = 0;
      setAnglePos(0);
      return;
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      currentFracRef.current = frac;
      setAnglePos(frac);
      return;
    }

    const fromF = currentFracRef.current;
    const delayMs = !hasAnimatedRef.current ? tileDelay + 70 : 0;
    hasAnimatedRef.current = true;
    let rafId = null;

    const startSweep = () => {
      const t0 = performance.now();
      const dur = 850;
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        const f = fromF + (frac - fromF) * eased;
        currentFracRef.current = f;
        setAnglePos(f);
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
  }, [arcDrawn, tileDelay, frac]);

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-indigo-200/80">Pressure & Trend</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('pressure', anchorEl)} title="About pressure" />
      </div>

      <div className="relative flex items-center justify-center my-auto">
        <svg viewBox="0 0 180 80" className="w-[164px] h-[74px] overflow-visible select-none">
          <defs>
            <linearGradient id="pressureGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#818CF8" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="rgba(255, 255, 255, 0.12)"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${dotX.toFixed(1)} ${dotY.toFixed(1)}`}
            pathLength={1}
            fill="none"
            stroke="url(#pressureGrad)"
            strokeWidth="5"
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
            ref={glowDotRef}
            cx={dotX}
            cy={dotY}
            r="7.5"
            fill="rgba(56, 189, 248, 0.30)"
            style={{ opacity: arcDrawn ? 1 : 0, transition: 'opacity 300ms ease' }}
          />
          <circle
            ref={tipDotRef}
            cx={dotX}
            cy={dotY}
            r="4"
            fill="#ffffff"
            stroke="#0B0C0F"
            strokeWidth="1.5"
            style={{ opacity: arcDrawn ? 1 : 0, transition: 'opacity 300ms ease' }}
          />
        </svg>

        <div className="absolute bottom-0 inset-x-0 flex items-baseline justify-center gap-1 pointer-events-none">
          <AnimatedNumber
            value={msl}
            initialValue={msl - 16}
            delay={tileDelay + 50}
            className="text-3xl font-light text-white tracking-tight leading-none"
          />
          <span className="text-xs text-indigo-200/75">hPa</span>
        </div>
      </div>

      <div className="space-y-0.5 text-center text-xs tabular-nums">
        <StaggerRow index={0} visible={tileVisible} delayBase={tileDelay + 100} className="text-white/80">
          {trendText}
        </StaggerRow>
        <StaggerRow index={1} visible={tileVisible} delayBase={tileDelay + 100} className="text-[11px] text-white/55">
          Surface <AnimatedNumber value={surface} initialValue={surface - 16} suffix=" hPa" delay={tileDelay + 120} />
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(BarometricPressureWidget);
