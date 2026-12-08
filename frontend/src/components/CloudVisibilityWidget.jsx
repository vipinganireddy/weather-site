import React from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, AnimatedBar, StaggerRow } from './SmoothPrimitives';

function CloudVisibilityWidget({
  atmosphere,
  precipitation,
  unit,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const visKm = Number(atmosphere?.visibility ?? 10);
  const visVal = unit === 'F' ? visKm * 0.621371 : visKm;
  const visSuffix = unit === 'F' ? ' mi' : ' km';
  const et0 = Number(atmosphere?.evapotranspiration ?? 0);
  const total = Math.round(precipitation?.cloud_cover ?? 0);
  const low = Math.round(precipitation?.cloud_low ?? 0);
  const mid = Math.round(precipitation?.cloud_mid ?? 0);
  const high = Math.round(precipitation?.cloud_high ?? 0);

  const viewLabel = visKm >= 15 ? 'Clear sight' : visKm >= 8 ? 'Good sight' : 'Hazy sight';

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-sky-200/80">Visibility & Clouds</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('visibility', anchorEl)} title="About visibility and clouds" />
      </div>

      <div className="flex items-baseline justify-between gap-2 my-auto">
        <div>
          <AnimatedNumber
            value={visVal}
            suffix={visSuffix}
            delay={tileDelay + 40}
            className="text-3xl sm:text-4xl font-light text-white tracking-tight"
          />
          <div className="text-[11px] text-white/55 mt-0.5">{viewLabel}</div>
        </div>

        <div className="text-right">
          <AnimatedNumber
            value={total}
            suffix="%"
            delay={tileDelay + 60}
            className="text-2xl font-light text-sky-300 tracking-tight"
          />
          <div className="text-[11px] text-white/55 mt-0.5">Cloud cover</div>
        </div>
      </div>

      <div className="space-y-1.5 tabular-nums">
        <div className="grid grid-cols-3 gap-1.5 h-1.5">
          <AnimatedBar
            mode="fill"
            percent={low}
            active={tileVisible}
            delay={tileDelay + 90}
            className="h-full"
            barClassName="bg-cyan-300"
          />
          <AnimatedBar
            mode="fill"
            percent={mid}
            active={tileVisible}
            delay={tileDelay + 150}
            className="h-full"
            barClassName="bg-sky-400"
          />
          <AnimatedBar
            mode="fill"
            percent={high}
            active={tileVisible}
            delay={tileDelay + 210}
            className="h-full"
            barClassName="bg-indigo-400"
          />
        </div>
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 100}
          className="flex items-center justify-between text-[11px] text-white/60"
        >
          <span>Low {low}% · Mid {mid}% · High {high}%</span>
        </StaggerRow>
        <StaggerRow
          index={1}
          visible={tileVisible}
          delayBase={tileDelay + 100}
          className="flex items-center justify-between text-[11px] text-white/60 px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Evapotranspiration</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={et0} decimals={1} suffix=" mm/day" delay={tileDelay + 140} />
          </span>
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(CloudVisibilityWidget);
