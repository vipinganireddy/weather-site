import React, { useEffect, useRef } from 'react';

const BG_STAR_COUNT = 300;
const MID_STAR_COUNT = 140;
const ANCHOR_STAR_COUNT = 22;
const TOTAL_STAR_COUNT = BG_STAR_COUNT + MID_STAR_COUNT + ANCHOR_STAR_COUNT;

const MAX_RIPPLES = 5;
const PUSH_RADIUS = 148;
const MAX_PUSH_DIST = 30;
const SPRING_K = 52; // Critically-damped spring constant -> damping = 2 * sqrt(52)
const SPRING_DAMPING = 2 * Math.sqrt(SPRING_K);

// Subtle cursor-local filaments (max 2 neighbors per star, skip < 26px)
const LINK_MIN_DIST = 26;
const LINK_MAX_DIST = 128;
const LINK_MAX_Z_DIFF = 0.36;
const MAX_NODE_DEGREE = 2;
const REVEAL_RADIUS = 215;
const REVEAL_INNER_RADIUS = 38;
const IDLE_FADE_MS = 2800;

const HALO_SPRITE_SIZE = 64;
const SPECTRAL_RGB = [
  '255,255,255', // Pure crisp astronomical white
  '255,244,224', // Warm ivory #FFF4E0
  '207,230,255', // Soft ice blue #CFE6FF
];

function smoothstepRange(edge0, edge1, x) {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

function computeStarfieldOpacity(zoom) {
  const z = Number.isFinite(zoom) ? zoom : 2.05;
  if (z <= 3.5) return 1;
  if (z >= 6.2) return 0;
  const t = (6.2 - z) / 2.7;
  return t * t * (3 - 2 * t);
}

function createHaloSprites() {
  if (typeof document === 'undefined') return [];
  return SPECTRAL_RGB.map((rgb) => {
    const c = document.createElement('canvas');
    c.width = HALO_SPRITE_SIZE;
    c.height = HALO_SPRITE_SIZE;
    const gctx = c.getContext('2d');
    if (gctx) {
      const half = HALO_SPRITE_SIZE * 0.5;
      const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, `rgba(${rgb}, 0.50)`);
      grad.addColorStop(0.28, `rgba(${rgb}, 0.16)`);
      grad.addColorStop(0.65, `rgba(${rgb}, 0.035)`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, HALO_SPRITE_SIZE, HALO_SPRITE_SIZE);
    }
    return c;
  });
}

/**
 * ASMR-Grade 60/120fps Deep-Space Starfield Canvas.
 * Combines 3 astronomical depth tiers, critically-damped velocity spring physics,
 * smooth parallax wake around cursor, click ripples, and cursor-local filaments (0.45px, max 2 neighbors, >= 26px min gap).
 */
function StarfieldCanvas({ zoomRef = null, onRegisterZoomSync = null }) {
  const canvasRef = useRef(null);
  const fallbackZoomRef = useRef(2.05);
  const zoomValRef = zoomRef || fallbackZoomRef;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const haloSprites = createHaloSprites();
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let bgCount = BG_STAR_COUNT;
    let midCount = MID_STAR_COUNT;
    let anchorCount = ANCHOR_STAR_COUNT;
    let interactiveStartIdx = BG_STAR_COUNT;
    let activeStarCount = TOTAL_STAR_COUNT;

    const stars = new Array(TOTAL_STAR_COUNT);
    const candidateIndices = new Int16Array(TOTAL_STAR_COUNT);
    const frameDegree = new Uint8Array(TOTAL_STAR_COUNT);
    let candidateCount = 0;
    const edgeMap = new Map();
    let frameStamp = 0;

    const ripples = Array.from({ length: MAX_RIPPLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 320,
      age: 0,
      duration: 1.0,
    }));
    let rippleCursor = 0;

    const pointer = {
      x: -2000,
      y: -2000,
      smx: width * 0.5,
      smy: height * 0.5,
      vx: 0,
      vy: 0,
      parallaxX: 0,
      parallaxY: 0,
      active: false,
      lastMoveMs: 0,
      revealAlpha: 0,
      downX: 0,
      downY: 0,
    };

    const meteor = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      duration: 0.78,
      len: 145,
      nextAt: performance.now() + 4500 + Math.random() * 5500,
    };

    const pickSpectralType = () => {
      const r = Math.random();
      if (r < 0.7) return 0; // Pure white
      if (r < 0.86) return 1; // Warm ivory #FFF4E0
      return 2; // Soft ice blue #CFE6FF
    };

    const generateSpacedPosition = (placed, minSep) => {
      const minSepSq = minSep * minSep;
      let bestX = Math.random() * width;
      let bestY = Math.random() * height;
      for (let attempt = 0; attempt < 18; attempt++) {
        const cx = Math.random() * width;
        const cy = Math.random() * height;
        let ok = true;
        for (let k = 0; k < placed.length; k++) {
          const dx = placed[k].homeX - cx;
          const dy = placed[k].homeY - cy;
          if (dx * dx + dy * dy < minSepSq) {
            ok = false;
            break;
          }
        }
        if (ok) return { x: cx, y: cy };
        bestX = cx;
        bestY = cy;
      }
      return { x: bestX, y: bestY };
    };

    const initScene = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const parentRect = canvas.parentElement?.getBoundingClientRect();
      width = Math.max(1, Math.round(parentRect?.width || window.innerWidth || 1280));
      height = Math.max(1, Math.round(parentRect?.height || window.innerHeight || 720));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const areaScale = Math.min(1, Math.max(0.38, (width * height) / (1440 * 900)));
      bgCount = Math.min(BG_STAR_COUNT, Math.max(100, Math.round(BG_STAR_COUNT * areaScale)));
      midCount = Math.min(MID_STAR_COUNT, Math.max(48, Math.round(MID_STAR_COUNT * areaScale)));
      anchorCount = Math.min(ANCHOR_STAR_COUNT, Math.max(8, Math.round(ANCHOR_STAR_COUNT * areaScale)));
      interactiveStartIdx = bgCount;
      activeStarCount = Math.min(TOTAL_STAR_COUNT, bgCount + midCount + anchorCount);

      edgeMap.clear();
      const spacedForeground = [];

      for (let i = 0; i < activeStarCount; i++) {
        const isBg = i < bgCount;
        const isAnchor = i >= bgCount + midCount;
        const hueType = pickSpectralType();
        const driftAngle = Math.random() * Math.PI * 2;

        let z;
        let baseRadius;
        let baseAlpha;
        let x;
        let y;

        if (isBg) {
          z = 0.14 + Math.random() * 0.24;
          baseRadius = 0.4 + Math.random() * 0.45; // 0.40px - 0.85px crisp micro-stars
          baseAlpha = 0.22 + Math.random() * 0.40;
          x = Math.random() * width;
          y = Math.random() * height;
        } else if (isAnchor) {
          z = 0.8 + Math.random() * 0.2;
          baseRadius = 1.6 + Math.random() * 0.6; // 1.6px - 2.2px anchor stars with soft radial bloom
          baseAlpha = 0.78 + Math.random() * 0.2;
          const pos = generateSpacedPosition(spacedForeground, 58);
          x = pos.x;
          y = pos.y;
          spacedForeground.push({ homeX: x, homeY: y });
        } else {
          z = 0.42 + Math.random() * 0.34;
          baseRadius = 1.0 + Math.random() * 0.4; // 1.0px - 1.4px mid-depth stars
          baseAlpha = 0.48 + Math.random() * 0.34;
          const pos = generateSpacedPosition(spacedForeground, 28);
          x = pos.x;
          y = pos.y;
          spacedForeground.push({ homeX: x, homeY: y });
        }

        const driftMag = (0.28 + Math.random() * 0.9) * (0.3 + z * 0.6);

        stars[i] = {
          id: i,
          x,
          y,
          vx: 0,
          vy: 0,
          homeX: x,
          homeY: y,
          driftVx: Math.cos(driftAngle) * driftMag,
          driftVy: Math.sin(driftAngle) * driftMag,
          z,
          isBg,
          hasHalo: isAnchor,
          baseRadius,
          baseAlpha,
          hueType,
          colorRgb: SPECTRAL_RGB[hueType],
          twinklePhase: Math.random() * Math.PI * 2,
          twinkleFreq: 0.3 + Math.random() * 0.65, // Gentle organic shimmer, never harsh strobing
          glowBoost: 0,
          linkEnergy: 0,
        };
      }
    };

    const isAnimationAllowed = () => {
      if (document.hidden) return false;
      const z = Number.isFinite(zoomValRef.current) ? zoomValRef.current : 2.05;
      return computeStarfieldOpacity(z) > 0.001;
    };

    const spawnRipple = (x, y) => {
      const slot = ripples[rippleCursor];
      rippleCursor = (rippleCursor + 1) % MAX_RIPPLES;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.radius = 0;
      slot.maxRadius = 320;
      slot.age = 0;
      slot.duration = 1.0;
    };

    const onPointerMove = (e) => {
      if (!pointer.active) {
        pointer.smx = e.clientX;
        pointer.smy = e.clientY;
        pointer.vx = 0;
        pointer.vy = 0;
      } else {
        pointer.vx = Math.max(-900, Math.min(900, (e.clientX - pointer.x) * 18));
        pointer.vy = Math.max(-900, Math.min(900, (e.clientY - pointer.y) * 18));
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
      pointer.lastMoveMs = performance.now();
    };

    const onPointerDown = (e) => {
      pointer.downX = e.clientX;
      pointer.downY = e.clientY;
    };

    const onWindowClick = (e) => {
      if (!isAnimationAllowed()) return;
      if (Math.hypot(e.clientX - pointer.downX, e.clientY - pointer.downY) > 6) return;
      if (
        e.target &&
        typeof e.target.closest === 'function' &&
        e.target.closest('button, input, a, [role="button"], select, textarea')
      ) {
        return;
      }
      spawnRipple(e.clientX, e.clientY);
    };

    const onMouseLeave = () => {
      pointer.active = false;
      pointer.x = -2000;
      pointer.y = -2000;
      pointer.vx = 0;
      pointer.vy = 0;
    };

    const onTouchMove = (e) => {
      const touch = e.touches?.[0];
      if (!touch) return;
      onPointerMove({ clientX: touch.clientX, clientY: touch.clientY });
    };

    const onTouchEnd = () => {
      pointer.active = false;
      pointer.vx = 0;
      pointer.vy = 0;
    };

    const drawStaticReducedFrame = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
      for (let i = 0; i < activeStarCount; i++) {
        const s = stars[i];
        if (!s) continue;
        ctx.fillStyle = `rgba(${s.colorRgb}, ${s.baseAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.homeX, s.homeY, Math.max(0.4, s.baseRadius), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    initScene();

    let resizeTimer = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        initScene();
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          drawStaticReducedFrame();
        }
      }, 90);
    };

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      resizeObserver = new ResizeObserver(() => handleResize());
      resizeObserver.observe(canvas.parentElement);
    }

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('click', onWindowClick, { passive: true });
    window.addEventListener('mouseleave', onMouseLeave, { passive: true });

    let rafId = null;
    let lastTime = performance.now();

    const recordEdgeTarget = (aIdx, bIdx, targetAlpha) => {
      const minId = aIdx < bIdx ? aIdx : bIdx;
      const maxId = aIdx < bIdx ? bIdx : aIdx;
      const key = minId * 10000 + maxId;
      let entry = edgeMap.get(key);
      if (entry) {
        if (entry.seenStamp !== frameStamp) {
          entry.seenStamp = frameStamp;
          entry.target = targetAlpha;
        } else if (targetAlpha > entry.target) {
          entry.target = targetAlpha;
        }
      } else if (targetAlpha > 0.004) {
        edgeMap.set(key, {
          a: minId,
          b: maxId,
          target: targetAlpha,
          alpha: 0,
          seenStamp: frameStamp,
        });
      }
    };

    const render = (now) => {
      const targetOpacity = computeStarfieldOpacity(zoomValRef.current);
      if (targetOpacity <= 0.001 || document.hidden) {
        canvas.style.opacity = '0';
        canvas.style.visibility = 'hidden';
        rafId = null;
        return;
      }

      canvas.style.opacity = String(targetOpacity);
      canvas.style.visibility = 'visible';

      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        drawStaticReducedFrame();
        rafId = null;
        return;
      }

      rafId = requestAnimationFrame(render);

      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.033);
      lastTime = now;
      const tSec = now * 0.001;
      const halfW = width * 0.5;
      const halfH = height * 0.5;

      // Smoothed cursor & parallax tracking
      const ptrVelDecay = Math.exp(-8 * dt);
      pointer.vx *= ptrVelDecay;
      pointer.vy *= ptrVelDecay;

      if (pointer.active) {
        const ptrEase = 1 - Math.exp(-15 * dt);
        pointer.smx += (pointer.x - pointer.smx) * ptrEase;
        pointer.smy += (pointer.y - pointer.smy) * ptrEase;
      }
      const targetParX = pointer.active ? ((pointer.smx - halfW) / Math.max(1, halfW)) * -14 : 0;
      const targetParY = pointer.active ? ((pointer.smy - halfH) / Math.max(1, halfH)) * -10 : 0;
      const parEase = 1 - Math.exp(-3.8 * dt);
      pointer.parallaxX += (targetParX - pointer.parallaxX) * parEase;
      pointer.parallaxY += (targetParY - pointer.parallaxY) * parEase;

      const pointerAwake = pointer.active && now - pointer.lastMoveMs <= IDLE_FADE_MS;
      const targetReveal = pointerAwake ? 1 : 0;
      const revealRate = pointerAwake ? 1 - Math.exp(-7 * dt) : 1 - Math.exp(-2.8 * dt);
      pointer.revealAlpha += (targetReveal - pointer.revealAlpha) * revealRate;
      if (pointer.revealAlpha < 0.002 && !pointerAwake) pointer.revealAlpha = 0;

      // Advance click ripples
      let hasActiveRipple = false;
      for (let r = 0; r < MAX_RIPPLES; r++) {
        const rp = ripples[r];
        if (!rp.active) continue;
        rp.age += dt;
        rp.radius = (rp.age / rp.duration) * rp.maxRadius;
        if (rp.age >= rp.duration) {
          rp.active = false;
        } else {
          hasActiveRipple = true;
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      // Step 1: Velvet-smooth ASMR critically-damped spring physics + multi-layer parallax
      candidateCount = 0;
      const checkRevealBbox = pointer.revealAlpha > 0.004;
      const smx = pointer.smx;
      const smy = pointer.smy;
      const subSteps = dt > 0.018 ? 2 : 1;
      const subDt = dt / subSteps;

      for (let i = 0; i < activeStarCount; i++) {
        const s = stars[i];
        s.linkEnergy = 0;

        s.homeX += s.driftVx * dt;
        s.homeY += s.driftVy * dt;
        if (s.homeX < 0) {
          s.homeX += width;
          s.x += width;
        } else if (s.homeX >= width) {
          s.homeX -= width;
          s.x -= width;
        }
        if (s.homeY < 0) {
          s.homeY += height;
          s.y += height;
        } else if (s.homeY >= height) {
          s.homeY -= height;
          s.y -= height;
        }

        let targetX = s.homeX + pointer.parallaxX * s.z;
        let targetY = s.homeY + pointer.parallaxY * s.z;
        let targetBoost = 0;

        if (pointer.active && !s.isBg) {
          const dx = targetX - smx;
          const dy = targetY - smy;
          const r2 = dx * dx + dy * dy;
          if (r2 < PUSH_RADIUS * PUSH_RADIUS && r2 > 0.5) {
            const r = Math.sqrt(r2);
            const falloff = smoothstepRange(PUSH_RADIUS, 16, r);
            const pushDist = falloff * MAX_PUSH_DIST * s.z;
            targetX += (dx / r) * pushDist + pointer.vx * falloff * 0.018 * s.z;
            targetY += (dy / r) * pushDist + pointer.vy * falloff * 0.018 * s.z;
            targetBoost = Math.max(targetBoost, falloff * 0.34);
          }
        }

        if (hasActiveRipple && !s.isBg) {
          for (let r = 0; r < MAX_RIPPLES; r++) {
            const rp = ripples[r];
            if (!rp.active) continue;
            const progress = rp.age / rp.duration;
            const dx = targetX - rp.x;
            const dy = targetY - rp.y;
            const dist = Math.hypot(dx, dy);
            const bandDist = Math.abs(dist - rp.radius);
            if (bandDist < 42 && dist > 1) {
              const bandFactor = (1 - bandDist / 42) * (1 - progress);
              const push = bandFactor * 22 * s.z;
              targetX += (dx / dist) * push;
              targetY += (dy / dist) * push;
              targetBoost = Math.max(targetBoost, bandFactor * 0.42);
            }
          }
        }

        // Critically-damped spring integration (zero overshoot, zero jitter)
        for (let step = 0; step < subSteps; step++) {
          const ax = (targetX - s.x) * SPRING_K - s.vx * SPRING_DAMPING;
          const ay = (targetY - s.y) * SPRING_K - s.vy * SPRING_DAMPING;
          s.vx += ax * subDt;
          s.vy += ay * subDt;
          s.x += s.vx * subDt;
          s.y += s.vy * subDt;
        }

        const boostRate = targetBoost > s.glowBoost ? 1 - Math.exp(-12 * dt) : 1 - Math.exp(-5 * dt);
        s.glowBoost += (targetBoost - s.glowBoost) * boostRate;

        if (i >= interactiveStartIdx && (checkRevealBbox || hasActiveRipple)) {
          let isCandidate =
            checkRevealBbox &&
            Math.abs(s.x - smx) <= REVEAL_RADIUS + 40 &&
            Math.abs(s.y - smy) <= REVEAL_RADIUS + 40;

          if (!isCandidate && hasActiveRipple) {
            for (let r = 0; r < MAX_RIPPLES; r++) {
              const rp = ripples[r];
              if (!rp.active) continue;
              const d = Math.hypot(s.x - rp.x, s.y - rp.y);
              if (Math.abs(d - rp.radius) <= LINK_MAX_DIST) {
                isCandidate = true;
                break;
              }
            }
          }

          if (isCandidate) {
            candidateIndices[candidateCount++] = i;
          }
        }
      }

      // Step 2: Cursor-local geometric filaments ONLY (skip < 26px, cap 2 neighbors per star, 0.45px whisper-thin)
      frameStamp++;
      if (candidateCount > 1) {
        frameDegree.fill(0);
        const minDistSq = LINK_MIN_DIST * LINK_MIN_DIST;
        const maxDistSq = LINK_MAX_DIST * LINK_MAX_DIST;
        for (let ci = 0; ci < candidateCount; ci++) {
          const aIdx = candidateIndices[ci];
          if (frameDegree[aIdx] >= MAX_NODE_DEGREE) continue;
          const a = stars[aIdx];

          let b0 = -1, d0 = Infinity;
          let b1 = -1, d1 = Infinity;

          for (let cj = ci + 1; cj < candidateCount; cj++) {
            const bIdx = candidateIndices[cj];
            if (frameDegree[bIdx] >= MAX_NODE_DEGREE) continue;
            const b = stars[bIdx];
            if (Math.abs(a.z - b.z) > LINK_MAX_Z_DIFF) continue;

            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < minDistSq || distSq > maxDistSq) continue;

            const dist = Math.sqrt(distSq);
            if (dist < d0) {
              b1 = b0; d1 = d0;
              b0 = bIdx; d0 = dist;
            } else if (dist < d1) {
              b1 = bIdx; d1 = dist;
            }
          }

          for (let slot = 0; slot < MAX_NODE_DEGREE; slot++) {
            if (frameDegree[aIdx] >= MAX_NODE_DEGREE) break;
            const bIdx = slot === 0 ? b0 : b1;
            if (bIdx < 0 || frameDegree[bIdx] >= MAX_NODE_DEGREE) continue;
            const distAB = slot === 0 ? d0 : d1;
            const b = stars[bIdx];

            const distFactor = smoothstepRange(LINK_MAX_DIST, LINK_MIN_DIST + 12, distAB);
            if (distFactor <= 0.002) continue;

            const midX = (a.x + b.x) * 0.5;
            const midY = (a.y + b.y) * 0.5;

            let cursorAlpha = 0;
            if (checkRevealBbox) {
              const distMid = Math.hypot(midX - smx, midY - smy);
              cursorAlpha =
                pointer.revealAlpha *
                smoothstepRange(REVEAL_RADIUS, REVEAL_INNER_RADIUS, distMid) *
                0.28;
            }

            let ripplePulse = 0;
            if (hasActiveRipple) {
              for (let r = 0; r < MAX_RIPPLES; r++) {
                const rp = ripples[r];
                if (!rp.active) continue;
                const progress = rp.age / rp.duration;
                const dMidWave = Math.hypot(midX - rp.x, midY - rp.y);
                const bandDist = Math.abs(dMidWave - rp.radius);
                if (bandDist < 48) {
                  const env =
                    0.5 *
                    (1 + Math.cos((Math.PI * bandDist) / 48)) *
                    (1 - progress);
                  ripplePulse = Math.max(ripplePulse, env * 0.22);
                }
              }
            }

            const targetAlpha = Math.min(0.30, distFactor * (cursorAlpha + ripplePulse));
            if (targetAlpha > 0.004) {
              frameDegree[aIdx]++;
              frameDegree[bIdx]++;
              recordEdgeTarget(aIdx, bIdx, targetAlpha);
            }
          }
        }
      }

      // Step 3: Draw whisper-thin (0.45px) cursor-local filaments (ZERO static webs across sky)
      const edgeEase = 1 - Math.exp(-8.5 * dt);
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.45;
      for (const [key, edge] of edgeMap) {
        if (edge.seenStamp !== frameStamp) {
          edge.target = 0;
        }
        edge.alpha += (edge.target - edge.alpha) * edgeEase;
        if (edge.alpha < 0.004 && edge.target === 0) {
          edgeMap.delete(key);
          continue;
        }

        const sa = stars[edge.a];
        const sb = stars[edge.b];
        const dx = sb.x - sa.x;
        const dy = sb.y - sa.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < LINK_MIN_DIST * LINK_MIN_DIST || d2 > 165 * 165) continue;

        const normI = Math.min(1, edge.alpha / 0.28);
        sa.linkEnergy = Math.min(1, sa.linkEnergy + normI * 0.45);
        sb.linkEnergy = Math.min(1, sb.linkEnergy + normI * 0.45);

        const grad = ctx.createLinearGradient(sa.x, sa.y, sb.x, sb.y);
        const aEdge = (edge.alpha * 0.92).toFixed(3);
        grad.addColorStop(0, `rgba(${sa.colorRgb}, ${aEdge})`);
        grad.addColorStop(0.5, `rgba(235, 244, 255, ${(edge.alpha * 0.65).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${sb.colorRgb}, ${aEdge})`);
        ctx.strokeStyle = grad;
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.stroke();
      }

      // Step 4: Render multi-layer pinpoint + luminous anchor stars
      for (let i = 0; i < activeStarCount; i++) {
        const s = stars[i];
        const twinkle =
          0.78 + 0.22 * Math.sin(tSec * s.twinkleFreq + s.twinklePhase);
        const linkBoost = s.linkEnergy * 0.28;
        const alpha = Math.min(1, s.baseAlpha * twinkle + s.glowBoost + linkBoost);
        const radius = Math.max(0.4, s.baseRadius + s.glowBoost * 0.35 + s.linkEnergy * 0.2);

        if (s.hasHalo && haloSprites[s.hueType]) {
          const haloSpan = radius * 9.5;
          ctx.globalAlpha = Math.min(0.75, alpha * (0.48 + s.glowBoost * 0.35));
          ctx.drawImage(
            haloSprites[s.hueType],
            s.x - haloSpan * 0.5,
            s.y - haloSpan * 0.5,
            haloSpan,
            haloSpan
          );
          ctx.globalAlpha = 1;
        }

        ctx.fillStyle = `rgba(${s.colorRgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Step 5: Subtle click ripple rings
      if (hasActiveRipple) {
        for (let r = 0; r < MAX_RIPPLES; r++) {
          const rp = ripples[r];
          if (!rp.active) continue;
          const progress = rp.age / rp.duration;
          const ringAlpha = (1 - progress) * 0.16;
          if (ringAlpha > 0.005) {
            ctx.strokeStyle = `rgba(207, 230, 255, ${ringAlpha.toFixed(3)})`;
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      // Step 6: Rare distant shooting star
      if (!meteor.active && now >= meteor.nextAt) {
        meteor.active = true;
        meteor.age = 0;
        meteor.duration = 0.72 + Math.random() * 0.24;
        const topEdge = Math.random() > 0.45;
        meteor.x = topEdge
          ? width * (0.1 + Math.random() * 0.8)
          : width * (0.04 + Math.random() * 0.14);
        meteor.y = topEdge
          ? height * (0.04 + Math.random() * 0.14)
          : height * (0.12 + Math.random() * 0.28);
        const toRight = meteor.x < width * 0.5;
        const angle = toRight
          ? 0.34 + Math.random() * 0.2
          : Math.PI - (0.34 + Math.random() * 0.2);
        const speed = 820 + Math.random() * 220;
        meteor.vx = Math.cos(angle) * speed;
        meteor.vy = Math.sin(angle) * speed;
        meteor.len = 135 + Math.random() * 55;
      }

      if (meteor.active) {
        meteor.age += dt;
        if (meteor.age >= meteor.duration) {
          meteor.active = false;
          meteor.nextAt = now + 5500 + Math.random() * 3500;
        } else {
          meteor.x += meteor.vx * dt;
          meteor.y += meteor.vy * dt;
          const env = Math.sin((meteor.age / meteor.duration) * Math.PI);
          const mag = Math.hypot(meteor.vx, meteor.vy) || 1;
          const tx = meteor.x - (meteor.vx / mag) * meteor.len;
          const ty = meteor.y - (meteor.vy / mag) * meteor.len;

          const mg = ctx.createLinearGradient(tx, ty, meteor.x, meteor.y);
          mg.addColorStop(0, 'rgba(255, 255, 255, 0)');
          mg.addColorStop(0.55, `rgba(207, 230, 255, ${(0.38 * env).toFixed(3)})`);
          mg.addColorStop(1, `rgba(255, 255, 255, ${(0.88 * env).toFixed(3)})`);

          ctx.strokeStyle = mg;
          ctx.lineWidth = 1.25;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(meteor.x, meteor.y);
          ctx.stroke();

          ctx.fillStyle = `rgba(255, 255, 255, ${(0.9 * env).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(meteor.x, meteor.y, 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const syncVisibilityAndLoop = (nextZoom) => {
      const z = Number.isFinite(nextZoom) ? nextZoom : zoomValRef.current;
      const targetOpacity = computeStarfieldOpacity(z);
      const visible = targetOpacity > 0.001;
      canvas.style.opacity = visible ? String(targetOpacity) : '0';
      canvas.style.visibility = visible ? 'visible' : 'hidden';

      if (!document.hidden && visible) {
        if (rafId === null) {
          lastTime = performance.now();
          rafId = requestAnimationFrame(render);
        }
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    onRegisterZoomSync?.(syncVisibilityAndLoop);

    const onVisibility = () => {
      syncVisibilityAndLoop(zoomValRef.current);
    };

    document.addEventListener('visibilitychange', onVisibility);
    syncVisibilityAndLoop(zoomValRef.current);

    return () => {
      onRegisterZoomSync?.(null);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('click', onWindowClick);
      window.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [zoomValRef, onRegisterZoomSync]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        opacity: 1,
        visibility: 'visible',
      }}
      className="fixed inset-0 z-0 pointer-events-none select-none transition-opacity duration-300"
    />
  );
}

export default React.memo(StarfieldCanvas);
