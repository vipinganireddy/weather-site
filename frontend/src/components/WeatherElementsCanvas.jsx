import React, { useEffect, useRef } from 'react';

const VALID_EFFECTS = new Set([
  'clear_day',
  'clear_night',
  'cloudy',
  'fog',
  'rain',
  'storm',
  'snow',
]);

const ACTIVE_ANIMATED_EFFECTS = new Set(['rain', 'storm', 'snow', 'fog']);
const TARGET_FRAME_INTERVAL_MS = 1000 / 30;

function resolveWeatherState(weather) {
  if (!weather) {
    return null;
  }

  const c = weather.current || {};
  const w = weather.wind || {};
  const p = weather.precipitation || {};
  const dust = weather.aqi?.dust ?? 10;

  const windSpeed = Number(c.wind_speed ?? w.wind_speed ?? 10);
  const windDirection = Number(c.wind_direction ?? w.wind_direction ?? 180);
  const precipMm = Number(c.precip_mm ?? p.precipitation ?? 0);
  const cloudCover = Number(c.cloud_cover ?? p.cloud_cover ?? 15);
  const isDay = Number(c.is_day ?? 1) === 1;

  // Drive animation STRICTLY from canonical backend current.atmosphere_effect
  let effect = c.atmosphere_effect;
  if (!VALID_EFFECTS.has(effect)) {
    const code = Number(c.weather_code ?? 0);
    if (code === 95 || code === 96 || code === 99) effect = 'storm';
    else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || precipMm >= 0.2) effect = 'rain';
    else if ((code >= 71 && code <= 77) || code === 85 || code === 86) effect = 'snow';
    else if (code === 45 || code === 48) effect = 'fog';
    else if (code === 2 || code === 3) effect = 'cloudy';
    else effect = isDay ? 'clear_day' : 'clear_night';
  }

  return {
    effect,
    windSpeed,
    windDirection,
    precipMm,
    cloudCover,
    dust,
    isDay,
  };
}

function buildBranchingBolt(width, height) {
  const startX = width * (0.18 + Math.random() * 0.64);
  const endY = height * (0.42 + Math.random() * 0.25);
  const segments = [];
  let cx = startX;
  let cy = 0;
  const steps = 11;

  for (let i = 0; i < steps; i++) {
    const nx = cx + (Math.random() - 0.5) * 68;
    const ny = ((i + 1) / steps) * endY;
    segments.push({ x1: cx, y1: cy, x2: nx, y2: ny, isBranch: false });

    // Occasional delicate branching fork
    if (i >= 2 && i <= 8 && Math.random() > 0.45) {
      let bx = nx;
      let by = ny;
      const dir = Math.random() > 0.5 ? 1 : -1;
      for (let b = 0; b < 3; b++) {
        const bnx = bx + dir * (18 + Math.random() * 28);
        const bny = by + 20 + Math.random() * 24;
        segments.push({ x1: bx, y1: by, x2: bnx, y2: bny, isBranch: true });
        bx = bnx;
        by = bny;
      }
    }
    cx = nx;
    cy = ny;
  }

  return segments;
}

function WeatherElementsCanvas({ weather, active = false, isDiving = false }) {
  const canvasRef = useRef(null);
  const nextState = resolveWeatherState(weather);
  const stateRef = useRef(nextState);

  const isAnimatedEffect = Boolean(nextState && ACTIVE_ANIMATED_EFFECTS.has(nextState.effect));
  const shouldRender = Boolean(active && !isDiving && isAnimatedEffect);

  const activeRef = useRef(shouldRender);
  const startRafRef = useRef(null);
  const stopAndClearRef = useRef(null);

  useEffect(() => {
    stateRef.current = nextState;
    activeRef.current = shouldRender;
    if (shouldRender && nextState && ACTIVE_ANIMATED_EFFECTS.has(nextState.effect)) {
      startRafRef.current?.();
    } else {
      stopAndClearRef.current?.();
    }
  }, [shouldRender, nextState]);

  useEffect(() => {
    if (!shouldRender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    let width = window.innerWidth;
    let height = window.innerHeight;

    // Pre-allocated particle & horizon ripple pools (zero per-frame allocations)
    const rainPool = Array.from({ length: 185 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      depth: Math.random(),
      len: 14 + Math.random() * 18,
      speed: 580 + Math.random() * 440,
    }));

    const ripplePool = Array.from({ length: 18 }, (_, i) => ({
      x: Math.random() * width,
      y: height * (0.86 + Math.random() * 0.12),
      age: (i / 18) * 0.9,
      duration: 0.75 + Math.random() * 0.45,
      maxRx: 14 + Math.random() * 14,
    }));

    const snowPool = Array.from({ length: 110 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      depth: Math.random(),
      r: 1.2 + Math.random() * 2.4,
      speedY: 32 + Math.random() * 48,
      phase: Math.random() * Math.PI * 2,
    }));

    const mistPool = Array.from({ length: 8 }, () => ({
      x: Math.random() * (width + 400) - 200,
      y: height * (0.14 + Math.random() * 0.72),
      rx: 240 + Math.random() * 260,
      ry: 58 + Math.random() * 72,
      speed: 9 + Math.random() * 11,
      alpha: 0.035 + Math.random() * 0.045,
    }));

    const stormLightning = {
      flashAlpha: 0,
      boltAlpha: 0,
      segments: [],
      cx: 0.5,
      nextAt: performance.now() + 3500 + Math.random() * 5500,
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let rafId = null;
    let lastTime = performance.now();
    let lastFrameDrawMs = 0;

    const clearCanvas = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    };

    const stopAndClear = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearCanvas();
    };
    stopAndClearRef.current = stopAndClear;

    const render = (now) => {
      const ws = stateRef.current;
      if (!activeRef.current || document.hidden || !ws || !ACTIVE_ANIMATED_EFFECTS.has(ws.effect)) {
        rafId = null;
        clearCanvas();
        return;
      }

      rafId = requestAnimationFrame(render);
      if (now - lastFrameDrawMs < TARGET_FRAME_INTERVAL_MS) {
        return;
      }
      lastFrameDrawMs = now;

      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.08);
      lastTime = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const windTowards = ((ws.windDirection + 180) % 360) * (Math.PI / 180);
      const windDirX = Math.sin(windTowards);

      if (ws.effect === 'rain' || ws.effect === 'storm') {
        const isStorm = ws.effect === 'storm';
        const rainCount = isStorm
          ? 185
          : Math.min(170, Math.max(85, Math.round((ws.precipMm + 1.4) * 38)));
        const windVx = windDirX * Math.max(38, ws.windSpeed * 10.5);

        ctx.lineCap = 'round';
        for (let i = 0; i < rainCount; i++) {
          const r = rainPool[i];
          const vx = windVx * (0.72 + r.depth * 0.55);
          const vy = r.speed * (isStorm ? 1.15 : 1);
          const streakDx = (vx / vy) * r.len;

          ctx.strokeStyle = isStorm
            ? `rgba(210, 224, 255, ${0.18 + r.depth * 0.30})`
            : `rgba(196, 226, 252, ${0.15 + r.depth * 0.28})`;
          ctx.lineWidth = 0.75 + r.depth * 0.8;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x + streakDx, r.y + r.len);
          ctx.stroke();

          r.x += vx * dt;
          r.y += vy * dt;
          if (r.y > height + 20) {
            r.y = -20;
            r.x = Math.random() * width;
          }
          if (r.x < -120) r.x = width + 120;
          if (r.x > width + 120) r.x = -120;
        }

        // Soft perspective horizon rain ripple impacts
        const rippleCount = isStorm ? 18 : 12;
        ctx.lineWidth = 0.85;
        for (let i = 0; i < rippleCount; i++) {
          const rp = ripplePool[i];
          rp.age += dt;
          if (rp.age >= rp.duration) {
            rp.age = 0;
            rp.x = Math.random() * width;
            rp.y = height * (0.86 + Math.random() * 0.12);
          }
          const prog = rp.age / rp.duration;
          const rx = 2 + prog * rp.maxRx;
          const ry = rx * 0.28;
          const alpha = (1 - prog) * 0.24;
          ctx.strokeStyle = `rgba(205, 232, 255, ${alpha})`;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Branching white-violet lightning bolts + subtle <= 0.18 sky illumination flash
        if (isStorm) {
          if (now >= stormLightning.nextAt) {
            stormLightning.flashAlpha = 0.12 + Math.random() * 0.06; // Strictly <= 0.18
            stormLightning.boltAlpha = 0.92;
            stormLightning.segments = buildBranchingBolt(width, height);
            stormLightning.cx =
              stormLightning.segments.length > 0
                ? stormLightning.segments[0].x1 / width
                : 0.5;
            stormLightning.nextAt = now + 4500 + Math.random() * 7500;
          }

          if (stormLightning.flashAlpha > 0.004) {
            const lx = width * stormLightning.cx;
            const ly = height * 0.14;
            const fg = ctx.createRadialGradient(lx, ly, 20, lx, ly, Math.max(width, height) * 0.85);
            fg.addColorStop(0, `rgba(221, 214, 254, ${stormLightning.flashAlpha})`);
            fg.addColorStop(1, `rgba(196, 181, 253, ${stormLightning.flashAlpha * 0.25})`);
            ctx.fillStyle = fg;
            ctx.fillRect(0, 0, width, height);
            stormLightning.flashAlpha *= Math.pow(0.03, dt);
          }

          if (stormLightning.boltAlpha > 0.02 && stormLightning.segments.length > 0) {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (let s = 0; s < stormLightning.segments.length; s++) {
              const seg = stormLightning.segments[s];
              ctx.strokeStyle = seg.isBranch
                ? `rgba(221, 214, 254, ${stormLightning.boltAlpha * 0.65})`
                : `rgba(255, 255, 255, ${stormLightning.boltAlpha})`;
              ctx.lineWidth = seg.isBranch ? 1.0 : 1.9;
              ctx.beginPath();
              ctx.moveTo(seg.x1, seg.y1);
              ctx.lineTo(seg.x2, seg.y2);
              ctx.stroke();
            }
            stormLightning.boltAlpha *= Math.pow(0.004, dt);
          }
        }
      } else if (ws.effect === 'snow') {
        const windVx = windDirX * (ws.windSpeed * 4.2);
        for (let i = 0; i < snowPool.length; i++) {
          const sf = snowPool[i];
          sf.phase += 1.4 * dt;
          const sway = Math.sin(sf.phase) * (16 + sf.depth * 18);

          sf.x += (windVx + sway) * dt;
          sf.y += sf.speedY * dt;
          if (sf.y > height + 10) {
            sf.y = -10;
            sf.x = Math.random() * width;
          }
          if (sf.x < -20) sf.x = width + 20;
          if (sf.x > width + 20) sf.x = -20;

          ctx.fillStyle = `rgba(244, 248, 255, ${0.24 + sf.depth * 0.48})`;
          ctx.beginPath();
          ctx.arc(sf.x, sf.y, sf.r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ws.effect === 'fog') {
        const isDust = ws.dust > 60;
        const tint = isDust ? 'rgba(224, 186, 134,' : 'rgba(198, 214, 232,';
        const driftDir = Math.abs(windDirX) < 0.15 ? 0.35 : windDirX;
        const mistDrift = driftDir * Math.max(0.55, ws.windSpeed / 14);

        for (let i = 0; i < mistPool.length; i++) {
          const m = mistPool[i];
          m.x += m.speed * mistDrift * dt;
          if (m.x - m.rx > width + 80) m.x = -m.rx - 80;
          if (m.x + m.rx < -80) m.x = width + m.rx + 80;

          ctx.save();
          ctx.translate(m.x, m.y);
          ctx.scale(1, m.ry / m.rx);
          const mg = ctx.createRadialGradient(0, 0, 10, 0, 0, m.rx);
          mg.addColorStop(0, `${tint} ${m.alpha})`);
          mg.addColorStop(1, `${tint} 0)`);
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(0, 0, m.rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    const startLoop = () => {
      const ws = stateRef.current;
      if (
        activeRef.current &&
        !document.hidden &&
        ws &&
        ACTIVE_ANIMATED_EFFECTS.has(ws.effect) &&
        rafId === null
      ) {
        lastTime = performance.now();
        lastFrameDrawMs = 0;
        rafId = requestAnimationFrame(render);
      }
    };
    startRafRef.current = startLoop;

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    startLoop();

    return () => {
      startRafRef.current = null;
      stopAndClearRef.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [shouldRender]);

  if (!shouldRender) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-[5] pointer-events-none select-none opacity-100"
    />
  );
}

export default React.memo(WeatherElementsCanvas);
