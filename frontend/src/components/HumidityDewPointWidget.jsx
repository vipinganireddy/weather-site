import React from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, StaggerRow } from './SmoothPrimitives';
import { convertTemp } from '../utils/units';

function HumidityDewPointWidget({
  current,
  unit,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const rh = Math.round(current?.humidity ?? 50);
  const dp = current?.dew_point ?? 12;
  const wb = current?.wet_bulb_temp ?? 15;
  const vpd = Number(current?.vapour_pressure_deficit ?? 0.8);

  let verdict = 'Comfortable';
  let verdictColor = 'text-emerald-300';
  if (dp < 10) {
    verdict = 'Crisp';
    verdictColor = 'text-cyan-300';
  } else if (dp <= 16) {
    verdict = 'Comfortable';
    verdictColor = 'text-emerald-300';
  } else if (dp <= 20) {
    verdict = 'Humid';
    verdictColor = 'text-amber-300';
  } else {
    verdict = 'Muggy';
    verdictColor = 'text-orange-300';
  }

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between relative overflow-hidden ${tileClassName}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-cyan-200/80">Humidity & Comfort</span>
        <InfoButton onClick={(anchorEl) => onOpenExplainer('humidity', anchorEl)} title="About humidity" />
      </div>

      <div className="flex items-baseline justify-between gap-2 my-auto">
        <AnimatedNumber
          value={rh}
          suffix="%"
          delay={tileDelay + 40}
          className="text-4xl font-light text-cyan-300 tracking-tight"
        />
        <StaggerRow index={0} visible={tileVisible} delayBase={tileDelay + 60}>
          <span className={`text-sm font-medium transition-colors duration-300 ${verdictColor}`}>
            {verdict}
          </span>
        </StaggerRow>
      </div>

      <div className="space-y-1 text-xs text-white/60 tabular-nums">
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 80}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Dew Point</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={convertTemp(dp, unit)} suffix={`°${unit}`} delay={tileDelay + 80} />
          </span>
        </StaggerRow>
        <StaggerRow
          index={1}
          visible={tileVisible}
          delayBase={tileDelay + 80}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Wet-Bulb</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={convertTemp(wb, unit)} suffix={`°${unit}`} delay={tileDelay + 115} />
          </span>
        </StaggerRow>
        <StaggerRow
          index={2}
          visible={tileVisible}
          delayBase={tileDelay + 80}
          className="flex items-center justify-between px-1 -mx-1 py-0.5 rounded-md hover:bg-white/[0.06] transition-colors duration-150"
        >
          <span>Air Dryness</span>
          <span className="text-white/95 font-medium">
            <AnimatedNumber value={vpd} decimals={2} suffix=" kPa" delay={tileDelay + 150} />
          </span>
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(HumidityDewPointWidget);
