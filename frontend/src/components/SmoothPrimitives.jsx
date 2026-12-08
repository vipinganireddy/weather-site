import React, { useEffect, useRef } from 'react';

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Smoothly interpolates numeric text inside a single DOM span via cubic ease-out rAF
 * (zero React re-renders during roll, always tabular-nums).
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  duration = 520,
  delay = 0,
  initialValue = undefined,
  className = '',
  style = undefined,
}) {
  const numVal = Number(value);
  const isValid = value !== undefined && value !== null && value !== '' && Number.isFinite(numVal);

  const spanRef = useRef(null);
  const hasMountedRef = useRef(false);
  const currentValRef = useRef(null);
  const rafRef = useRef(null);
  const delayTimerRef = useRef(null);

  const formatNum = (v) => {
    const fixed = decimals > 0 ? Number(v.toFixed(decimals)) : Math.round(v);
    const clean = Math.abs(fixed) < 1e-9 ? 0 : fixed;
    return `${prefix}${decimals > 0 ? clean.toFixed(decimals) : clean}${suffix}`;
  };

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const formatDisplay = (v) => {
      const fixed = decimals > 0 ? Number(v.toFixed(decimals)) : Math.round(v);
      const clean = Math.abs(fixed) < 1e-9 ? 0 : fixed;
      return `${prefix}${decimals > 0 ? clean.toFixed(decimals) : clean}${suffix}`;
    };

    if (delayTimerRef.current !== null) {
      clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!isValid) {
      currentValRef.current = null;
      el.textContent = `${prefix}--${suffix}`;
      return;
    }

    const target = numVal;

    if (prefersReducedMotion()) {
      currentValRef.current = target;
      hasMountedRef.current = true;
      el.textContent = formatDisplay(target);
      return;
    }

    const isFirstMount = !hasMountedRef.current;
    const startFrom =
      currentValRef.current !== null
        ? currentValRef.current
        : initialValue !== undefined && Number.isFinite(Number(initialValue))
        ? Number(initialValue)
        : target >= 500
        ? target - 16
        : 0;

    hasMountedRef.current = true;

    if (Math.abs(target - startFrom) < (decimals > 0 ? 0.01 : 0.05)) {
      currentValRef.current = target;
      el.textContent = formatDisplay(target);
      return;
    }

    const dur = Math.max(120, Number(duration) || 520);
    const startDelay = isFirstMount ? Math.max(0, Number(delay) || 0) : 0;

    const runRoll = () => {
      const startTime = performance.now();
      const step = (now) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        const cur = startFrom + (target - startFrom) * eased;
        currentValRef.current = cur;
        if (spanRef.current) {
          spanRef.current.textContent = formatDisplay(cur);
        }
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          currentValRef.current = target;
          rafRef.current = null;
          if (spanRef.current) {
            spanRef.current.textContent = formatDisplay(target);
          }
        }
      };
      rafRef.current = requestAnimationFrame(step);
    };

    currentValRef.current = startFrom;
    el.textContent = formatDisplay(startFrom);
    if (startDelay > 0) {
      delayTimerRef.current = setTimeout(() => {
        delayTimerRef.current = null;
        runRoll();
      }, startDelay);
    } else {
      runRoll();
    }

    return () => {
      if (delayTimerRef.current !== null) {
        clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isValid, numVal, decimals, prefix, suffix, duration, delay, initialValue]);

  const initialDisplay = isValid ? formatNum(numVal) : `${prefix}--${suffix}`;

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`} style={style}>
      {initialDisplay}
    </span>
  );
}

/**
 * Pure GPU-composited bar fill (`scaleX`) or track-gliding spectrum dot (`translate3d`).
 */
export function AnimatedBar({
  percent = 0,
  leftPercent = 0,
  delay = 0,
  active = true,
  mode = 'fill',
  className = '',
  barClassName = '',
  barStyle = undefined,
  dotClassName = '',
  dotStyle = undefined,
}) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const clampedLeft = Math.max(0, Math.min(100, Number(leftPercent) || 0));

  if (mode === 'dot') {
    const pos = active ? Math.max(2, Math.min(98, clamped)) : 0;
    return (
      <div
        className={`relative w-full h-1.5 rounded-full ${className}`}
        style={barStyle}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            transform: `translate3d(${pos}%, 0, 0)`,
            transition: `transform 750ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
          }}
        >
          <div
            className={`absolute top-1/2 left-0 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.95)] border-2 border-[#0B0C0F] ${dotClassName}`}
            style={dotStyle}
          />
        </div>
      </div>
    );
  }

  if (mode === 'range') {
    const scale = active ? Math.max(0.08, clamped / 100) : 0;
    const xPos = active ? clampedLeft : 0;
    return (
      <div className={`relative h-1.5 bg-white/[0.10] rounded-full overflow-hidden ${className}`}>
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            transform: `translate3d(${xPos}%, 0, 0)`,
            transition: `transform 650ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
          }}
        >
          <div
            className={`h-full w-full origin-left rounded-full ${barClassName}`}
            style={{
              ...barStyle,
              transform: `scaleX(${scale})`,
              transition: `transform 650ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-full bg-white/[0.10] overflow-hidden ${className}`}>
      <div
        className={`h-full w-full origin-left rounded-full ${barClassName}`}
        style={{
          ...barStyle,
          transform: `scaleX(${active ? clamped / 100 : 0})`,
          transition: `transform 700ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
        }}
      />
    </div>
  );
}

/**
 * Lightweight CSS-driven inner fade-slide with tight 35ms stagger inside cards.
 */
export function StaggerRow({
  index = 0,
  visible = true,
  delayBase = 0,
  stepMs = 35,
  className = '',
  style = undefined,
  children,
}) {
  return (
    <div
      className={`atmos-stagger-row ${visible ? 'atmos-stagger-row--visible' : ''} ${className}`}
      style={
        /** @type {import('react').CSSProperties} */ ({
          ...style,
          '--stagger-delay': visible ? `${delayBase + index * stepMs}ms` : '0ms',
        })
      }
    >
      {children}
    </div>
  );
}
