import React, { useState, useEffect } from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';
import { convertSpeed } from '../utils/units';

function WindVectorWidget({
  wind,
  unit,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const [hasShown, setHasShown] = useState(tileVisible);
  useEffect(() => {
    if (tileVisible) setHasShown(true);
  }, [tileVisible]);
  const dialShown = tileVisible || hasShown;
  const speed = wind?.wind_speed ?? 0;
  const gusts = wind?.wind_gusts ?? speed;
  const direction = Number(wind?.wind_direction ?? 0);
  const cardinal = wind?.wind_cardinal ?? 'N';
  const beaufort = wind?.beaufort_label ?? 'Calm';

  const speedVal = convertSpeed(speed, unit) ?? 0;
  const gustVal = convertSpeed(gusts, unit) ?? 0;
  const unitLabel = unit === 'F' ? 'mph' : 'km/h';

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-sky-200/80">Wind & Gusts</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('wind', anchorEl)} title="About wind" />
      </div>

      <div className="relative flex items-center justify-center my-auto">
        <svg
          viewBox="0 0 120 120"
          className="w-[110px] h-[110px] overflow-visible select-none"
          style={{
            opacity: dialShown ? 1 : 0,
            transition: `opacity 550ms ease ${dialShown ? tileDelay : 0}ms`,
          }}
        >
          <defs>
            <filter id="windGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <circle cx="60" cy="60" r="38" fill="none" stroke="rgba(56, 189, 248, 0.22)" strokeWidth="1.3" />

          <line x1="60" y1="19" x2="60" y2="24" stroke="rgba(56, 189, 248, 0.6)" strokeWidth="1.5" />
          <line x1="101" y1="60" x2="96" y2="60" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
          <line x1="60" y1="101" x2="60" y2="96" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
          <line x1="19" y1="60" x2="24" y2="60" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />

          <text x="60" y="11" fill="#7DD3FC" fontSize="9" fontWeight="600" textAnchor="middle">N</text>
          <text x="110" y="63" fill="rgba(255,255,255,0.5)" fontSize="8.5" fontWeight="500" textAnchor="middle">E</text>
          <text x="60" y="115" fill="rgba(255,255,255,0.5)" fontSize="8.5" fontWeight="500" textAnchor="middle">S</text>
          <text x="10" y="63" fill="rgba(255,255,255,0.5)" fontSize="8.5" fontWeight="500" textAnchor="middle">W</text>

          <g
            filter="url(#windGlow)"
            style={{
              transform: `rotate(${dialShown ? direction : 0}deg)`,
              transformOrigin: '60px 60px',
              transition: `transform 850ms cubic-bezier(0.22, 1, 0.36, 1) ${dialShown ? tileDelay + 70 : 0}ms`,
            }}
          >
            <g className={dialShown ? 'atmos-vane-sway' : ''}>
              <polygon points="60,15 65,26 60,23.5 55,26" fill="#38BDF8" />
              <circle cx="60" cy="98" r="2.4" fill="rgba(56, 189, 248, 0.55)" />
            </g>
          </g>
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <AnimatedNumber
            value={speedVal}
            delay={tileDelay + 50}
            className="text-xl font-light text-white leading-none"
          />
          <span className="text-[10px] text-sky-300/80 mt-0.5">{unitLabel}</span>
        </div>
      </div>

      <StaggerRow
        index={0}
        visible={tileVisible}
        delayBase={tileDelay + 90}
        className="flex items-center justify-between gap-2 text-xs tabular-nums"
      >
        <span className="text-white/85">{beaufort}</span>
        <span className="text-white/60">
          {cardinal} · Gusts <AnimatedNumber value={gustVal} delay={tileDelay + 110} /> {unitLabel}
        </span>
      </StaggerRow>
    </div>
  );
}

export default React.memo(WindVectorWidget);
