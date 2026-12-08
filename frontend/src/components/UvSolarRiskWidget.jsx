import React from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, AnimatedBar, StaggerRow } from './SmoothPrimitives';

function UvSolarRiskWidget({
  solar,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const uv = Number(solar?.uv_index ?? 0);
  const uvClear = Number(solar?.uv_clear_sky ?? uv);
  const uvMax = Number(solar?.uv_max ?? uv);
  const radiation = Math.round(solar?.shortwave_radiation ?? 0);
  const sunshineHours = Number(solar?.sunshine_hours ?? 0);

  let level = 'Low';
  let color = '#10B981';
  if (uv > 10) {
    level = 'Extreme';
    color = '#A855F7';
  } else if (uv >= 8) {
    level = 'Very High';
    color = '#EC4899';
  } else if (uv >= 6) {
    level = 'High';
    color = '#F97316';
  } else if (uv >= 3) {
    level = 'Moderate';
    color = '#FACC15';
  }

  const dotPercent = Math.max(2, Math.min(98, (uv / 11) * 100));

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-amber-200/80">UV & Sun Energy</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('uv', anchorEl)} title="About UV and sun energy" />
      </div>

      <div className="my-auto space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <AnimatedNumber
              value={uv}
              decimals={1}
              delay={tileDelay + 40}
              className="text-4xl font-light text-white tracking-tight"
            />
            <span className="text-sm font-medium transition-colors duration-300" style={{ color }}>
              {level}
            </span>
          </div>
          <span className="text-[11px] text-white/55 tabular-nums">
            Clear-sky <AnimatedNumber value={uvClear} decimals={1} delay={tileDelay + 60} />
          </span>
        </div>

        <AnimatedBar
          mode="dot"
          percent={dotPercent}
          active={tileVisible}
          delay={tileDelay + 120}
          barStyle={{
            background: 'linear-gradient(to right, #10B981, #FACC15 30%, #F97316 55%, #EC4899 80%, #A855F7)',
          }}
        />
      </div>

      <div className="space-y-1 text-xs text-white/60 tabular-nums">
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 90}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Peak UV Today</span>
          <AnimatedNumber value={uvMax} decimals={1} delay={tileDelay + 90} className="text-white/95 font-medium" />
        </StaggerRow>
        <StaggerRow
          index={1}
          visible={tileVisible}
          delayBase={tileDelay + 90}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Solar / Sunshine</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={radiation} suffix=" W/m²" delay={tileDelay + 125} /> ·{' '}
            <AnimatedNumber value={sunshineHours} decimals={1} suffix="h" delay={tileDelay + 145} />
          </span>
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(UvSolarRiskWidget);
