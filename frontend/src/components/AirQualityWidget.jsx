import React from 'react';
import InfoButton from './InfoButton';
import { AnimatedNumber, AnimatedBar, StaggerRow } from './SmoothPrimitives';

function getOneWordAqiBadge(aqiVal) {
  const v = Number(aqiVal) || 0;
  if (v <= 50) return { label: 'Good', color: '#34D399' };
  if (v <= 100) return { label: 'Fair', color: '#FBBF24' };
  if (v <= 150) return { label: 'Moderate', color: '#FB923C' };
  if (v <= 200) return { label: 'Poor', color: '#FB7185' };
  return { label: 'Hazardous', color: '#C084FC' };
}

function AirQualityWidget({
  aqi,
  onOpenExplainer,
  tileVisible = true,
  tileDelay = 0,
  tileClassName = '',
  tileStyle,
}) {
  const usAqi = Math.round(aqi?.us_aqi ?? 38);
  const euAqi = Math.round(aqi?.european_aqi ?? 26);
  const pm25 = Math.round(aqi?.pm2_5 ?? 10);
  const pm10 = Math.round(aqi?.pm10 ?? 20);
  const o3 = Math.round(aqi?.o3 ?? 40);
  const no2 = Math.round(aqi?.no2 ?? 12);
  const co = Math.round(aqi?.co ?? 220);
  const so2 = Math.round(aqi?.so2 ?? 4);
  const dust = Math.round(aqi?.dust ?? 8);
  const pollenLabel = aqi?.pollen?.label || 'Unavailable in region';
  const aqiSource = aqi?.source || 'Model Estimate';
  const stationName = aqi?.station_name;

  const badge = getOneWordAqiBadge(usAqi);
  const dotPercent = Math.max(2, Math.min(98, (usAqi / 250) * 100));

  return (
    <div
      style={tileStyle}
      className={`min-h-[220px] h-full rounded-2xl atmos-glass p-4 sm:p-5 flex flex-col justify-between ${tileClassName}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-emerald-200/80">Air Quality & Allergens</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors duration-300"
            style={{
              backgroundColor: `${badge.color}26`,
              color: badge.color,
            }}
          >
            {badge.label}
          </span>
          <InfoButton onClick={(anchorEl) => onOpenExplainer('aqi', anchorEl)} title="About air quality and pollen" />
        </div>
      </div>

      <div className="my-auto space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <AnimatedNumber
              value={usAqi}
              delay={tileDelay + 40}
              className="text-4xl font-light text-white tracking-tight"
            />
            <span className="text-[11px] text-white/55 tabular-nums">
              US AQI · EU <AnimatedNumber value={euAqi} delay={tileDelay + 60} />
            </span>
          </div>
          <span
            className="text-[10px] text-white/45 transition-opacity duration-200"
            title={stationName ? `Station: ${stationName}` : aqiSource}
          >
            {aqiSource}
          </span>
        </div>

        <AnimatedBar
          mode="dot"
          percent={dotPercent}
          active={tileVisible}
          delay={tileDelay + 120}
          barStyle={{
            background: 'linear-gradient(to right, #34D399, #FBBF24 35%, #FB923C 65%, #FB7185 85%, #C084FC)',
          }}
        />
      </div>

      <div className="space-y-1 tabular-nums">
        <StaggerRow
          index={0}
          visible={tileVisible}
          delayBase={tileDelay + 90}
          className="text-[10px] text-white/60 leading-snug"
        >
          PM2.5 {pm25} · PM10 {pm10} · O₃ {o3} · NO₂ {no2} · CO {co} · SO₂ {so2} · Dust {dust}
        </StaggerRow>
        <StaggerRow
          index={1}
          visible={tileVisible}
          delayBase={tileDelay + 90}
          className="text-[11px] text-white/75"
        >
          Pollen: {pollenLabel}
        </StaggerRow>
      </div>
    </div>
  );
}

export default React.memo(AirQualityWidget);
