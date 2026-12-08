import React from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';

function StormPrecipitationWidget({
  precipitation,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const currentMm = Number(precipitation?.precipitation ?? 0);
  const total24hMm = Number(precipitation?.precip_24h_total ?? currentMm);
  const rainProb = Math.round(precipitation?.precip_prob ?? 0);
  const snowCm = Number(precipitation?.snow_depth_cm ?? 0);
  const cape = precipitation?.cape ?? 0;
  const freezing = Math.round(precipitation?.freezing_level_height ?? 3000);

  let stormBadge = 'Calm';
  let stormColor = 'text-teal-300 bg-teal-400/15 shadow-[0_0_12px_rgba(45,212,191,0.16)]';
  if (cape > 2500) {
    stormBadge = 'High Storm Risk';
    stormColor = 'text-rose-300 bg-rose-400/15 shadow-[0_0_12px_rgba(251,113,133,0.2)]';
  } else if (cape > 1000) {
    stormBadge = 'Storm Risk';
    stormColor = 'text-violet-300 bg-violet-400/15 shadow-[0_0_12px_rgba(167,139,250,0.2)]';
  } else if (cape > 300) {
    stormBadge = 'Low Risk';
    stormColor = 'text-sky-300 bg-sky-400/15 shadow-[0_0_12px_rgba(56,189,248,0.18)]';
  }

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-teal-200/80">Rain, Snow & Storms</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('rain_storms', anchorEl)} title="About rain and storms" />
      </div>

      <div className="flex items-baseline justify-between gap-2 my-auto">
        <div>
          <AnimatedNumber
            value={rainProb}
            suffix="%"
            delay={tileDelay + 40}
            className="text-4xl font-light text-sky-300 tracking-tight"
          />
          <span className="block text-[11px] text-white/55 mt-0.5">Rain chance</span>
        </div>

        <StaggerRow index={0} visible={tileVisible} delayBase={tileDelay + 60}>
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors duration-300 ${stormColor}`}>
            {stormBadge}
          </span>
        </StaggerRow>
      </div>

      <div className="space-y-1 text-xs text-white/60 tabular-nums">
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 85}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Now / 24h Total</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={currentMm} decimals={1} delay={tileDelay + 85} /> /{' '}
            <AnimatedNumber value={total24hMm} decimals={1} suffix=" mm" delay={tileDelay + 110} />
          </span>
        </StaggerRow>
        {snowCm > 0 ? (
          <StaggerRow
            index={1}
            visible={tileVisible}
            delayBase={tileDelay + 85}
            className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
          >
            <span>Snow Depth</span>
            <AnimatedNumber
              value={snowCm}
              decimals={1}
              suffix=" cm"
              delay={tileDelay + 120}
              className="text-cyan-200 font-medium"
            />
          </StaggerRow>
        ) : (
          <StaggerRow
            index={1}
            visible={tileVisible}
            delayBase={tileDelay + 85}
            className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
          >
            <span>Freezing Level</span>
            <AnimatedNumber
              value={freezing}
              suffix=" m"
              delay={tileDelay + 120}
              className="text-white/95 font-medium"
            />
          </StaggerRow>
        )}
      </div>
    </div>
  );
}

export default React.memo(StormPrecipitationWidget);
