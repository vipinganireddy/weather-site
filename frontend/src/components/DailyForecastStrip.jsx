import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Droplets, X, Wind, Sun, Sunrise, Thermometer } from 'lucide-react';
import MinimalWeatherIcon from './MinimalWeatherIcon';
import { convertTemp, formatTemp, convertSpeed, formatSpeed, getWindCardinal } from '../utils/units';
import { formatTime12h } from '../utils/timeFormat';
import { EASE_OUT } from '../utils/motion';
import { AnimatedNumber, AnimatedBar } from './SmoothPrimitives';

function shortCondition(label, slug) {
  if (!label) return 'Clear';
  const lower = label.toLowerCase();
  if (lower.includes('thunderstorm')) return 'Storms';
  if (lower.includes('snow')) return 'Snow';
  if (lower.includes('drizzle')) return 'Drizzle';
  if (lower.includes('shower')) return 'Showers';
  if (lower.includes('heavy rain')) return 'Heavy Rain';
  if (lower.includes('rain')) return 'Rain';
  if (lower.includes('fog') || lower.includes('mist')) return 'Fog';
  if (lower.includes('overcast')) return 'Overcast';
  if (lower.includes('partly cloudy')) return 'Partly Cloudy';
  if (lower.includes('mostly clear') || lower.includes('mainly clear')) return 'Mostly Clear';
  if (lower.includes('clear') || lower === 'sunny') return lower === 'sunny' ? 'Sunny' : 'Clear';
  if (slug === 'cloudy') return 'Cloudy';
  return label.split(' ').slice(0, 2).join(' ');
}

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  try {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return dateStr;
  }
}

function uvBadgeStyle(uv) {
  const val = Number(uv || 0);
  if (val >= 8) return 'bg-rose-400/15 text-rose-200 border-rose-300/20';
  if (val >= 6) return 'bg-orange-400/15 text-orange-200 border-orange-300/20';
  if (val >= 3) return 'bg-amber-400/15 text-amber-200 border-amber-300/20';
  return 'bg-white/[0.06] text-white/70 border-white/[0.10]';
}

function DailyForecastStrip({
  daily = [],
  unit,
  tileClassName = '',
  tileStyle,
  tileVisible = true,
  tileDelay = 420,
}) {
  const [selectedDateKey, setSelectedDateKey] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && selectedDateKey) {
        setSelectedDateKey(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDateKey]);

  if (!daily || daily.length === 0) return null;

  const days = daily.slice(0, 10);
  const allMins = days.map((d) => convertTemp(d.temp_min, unit) ?? 10);
  const allMaxs = days.map((d) => convertTemp(d.temp_max, unit) ?? 25);
  const weekMin = Math.min(...allMins);
  const weekMax = Math.max(...allMaxs);
  const weekRange = Math.max(weekMax - weekMin, 1);

  const selectedDay =
    selectedDateKey !== null
      ? days.find((d, idx) => (d.date || String(idx)) === selectedDateKey) || null
      : null;

  const speedUnit = unit === 'F' ? 'mph' : 'km/h';

  return (
    <div className="col-span-12 pt-1">
      <div className="mb-3 px-1 flex items-center justify-between gap-2">
        <h2 style={tileStyle} className={`text-xs font-medium text-white/75 ${tileClassName}`}>
          10-Day Forecast
        </h2>
        <span style={tileStyle} className={`text-[11px] text-white/45 ${tileClassName}`}>
          <span className="hidden lg:inline">Click any day for full conditions breakdown</span>
          <span className="lg:hidden">Tap any day for conditions</span>
        </span>
      </div>

      {/* Responsive 10-Day Grid (5x2 on desktop, 3-col tablet, 2-col standard phones, 1-col ultra-narrow) */}
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5 items-stretch">
        {days.map((d, idx) => {
          const isToday = idx === 0 || d.day === 'Today';
          const dayKey = d.date || String(idx);
          const isSelected = selectedDateKey === dayKey;
          const dayMin = convertTemp(d.temp_min, unit) ?? 15;
          const dayMax = convertTemp(d.temp_max, unit) ?? 22;
          const precipProb = Math.round(d.precip_prob_max ?? 0);
          const precipSum = Number(d.precip_sum ?? 0);
          const windMaxVal = Math.round(convertSpeed(d.wind_max ?? 0, unit) ?? 0);
          const uvPeak = Number(d.uv_max ?? 0);
          const humidityPct =
            d.humidity !== undefined && d.humidity !== null ? Math.round(Number(d.humidity)) : null;

          const rawLeft = Math.max(0, Math.min(88, ((dayMin - weekMin) / weekRange) * 100));
          const rawRight = Math.max(0, Math.min(88, ((weekMax - dayMax) / weekRange) * 100));
          const barWidthPercent = Math.max(12, Math.min(100, 100 - rawLeft - rawRight));
          const leftPercent = Math.min(rawLeft, 100 - barWidthPercent);
          const dateLabel = d.displayDate || formatShortDate(d.date);

          const cardStyle = tileStyle
            ? {
                ...tileStyle,
                '--tile-delay': tileVisible ? `${tileDelay + idx * 25}ms` : '0ms',
              }
            : undefined;

          return (
            <button
              key={dayKey}
              type="button"
              aria-expanded={isSelected}
              onClick={() => setSelectedDateKey((prev) => (prev === dayKey ? null : dayKey))}
              style={cardStyle}
              className={`group min-h-[188px] sm:min-h-[200px] h-full rounded-2xl atmos-glass p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 text-left cursor-pointer hover:bg-white/[0.08] ${
                isSelected
                  ? 'border-sky-300/45 bg-white/[0.10]'
                  : isToday
                  ? 'border-white/25'
                  : ''
              } ${tileClassName}`}
            >
              {/* Top: Day + Date | Precip % + mm volume */}
              <div className="w-full flex items-start justify-between gap-1.5 text-xs">
                <div className="min-w-0">
                  <span
                    className={`block leading-tight ${
                      isToday ? 'font-semibold text-white' : 'font-medium text-white/85'
                    }`}
                  >
                    {isToday ? 'Today' : d.day}
                  </span>
                  {dateLabel && (
                    <span className="block text-[10px] text-white/45 mt-0.5 tabular-nums">
                      {dateLabel}
                    </span>
                  )}
                </div>

                {precipProb > 0 || precipSum > 0.05 ? (
                  <div className="flex flex-col items-end shrink-0 text-cyan-300 tabular-nums leading-tight">
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium">
                      <Droplets className="w-3 h-3" />
                      <span>{precipProb}%</span>
                    </span>
                    {precipSum > 0.05 && (
                      <span className="text-[10px] text-cyan-200/75 mt-0.5">
                        {precipSum.toFixed(1)} mm
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[10px] text-white/35 tabular-nums shrink-0">0% rain</span>
                )}
              </div>

              {/* Middle: Icon + Concise Condition */}
              <div className="flex flex-col items-center justify-center text-center py-0.5">
                <MinimalWeatherIcon
                  slug={d.condition_slug}
                  isDay={1}
                  className="w-7 h-7 transition-transform duration-200 group-hover:scale-110"
                />
                <span className="text-[11px] text-white/80 mt-1.5 truncate max-w-full">
                  {shortCondition(d.weather_label, d.condition_slug)}
                </span>
              </div>

              {/* Rich Decision Strip: Max Wind + Humidity / Peak UV */}
              <div className="w-full space-y-2">
                <div className="w-full flex items-center justify-between gap-1.5 text-[10px] tabular-nums text-white/65">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Wind className="w-3 h-3 text-sky-300/80 shrink-0" />
                    <span>
                      {windMaxVal} {speedUnit}
                    </span>
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap ${
                      humidityPct !== null && uvPeak < 3
                        ? 'bg-white/[0.06] text-cyan-200/85 border-white/[0.10]'
                        : uvBadgeStyle(uvPeak)
                    }`}
                  >
                    {humidityPct !== null && uvPeak < 3
                      ? `RH ${humidityPct}%`
                      : `UV ${uvPeak.toFixed(0)}${humidityPct !== null ? ` · ${humidityPct}%` : ''}`}
                  </span>
                </div>

                {/* Global-Scale Temperature Range Bar */}
                <div className="w-full flex items-center gap-1.5 text-xs tabular-nums">
                  <span className="text-sky-200/80 min-w-[1.85rem] text-right shrink-0">
                    <AnimatedNumber
                      value={dayMin}
                      suffix="°"
                      duration={440}
                      delay={tileDelay + idx * 25 + 60}
                    />
                  </span>
                  <AnimatedBar
                    mode="range"
                    leftPercent={leftPercent}
                    percent={barWidthPercent}
                    active={tileVisible}
                    delay={tileDelay + idx * 25 + 100}
                    className="flex-1"
                    barStyle={{
                      background:
                        'linear-gradient(to right, #38BDF8, #34D399 40%, #FBBF24 72%, #FB7185)',
                    }}
                  />
                  <span className="text-white font-medium min-w-[1.85rem] text-left shrink-0">
                    <AnimatedNumber
                      value={dayMax}
                      suffix="°"
                      duration={440}
                      delay={tileDelay + idx * 25 + 80}
                    />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Expandable Inline Day Breakdown Strip */}
      <AnimatePresence initial={false}>
        {selectedDay && (
          <motion.div
            key={`day-breakdown-${selectedDay.date || selectedDay.day}`}
            initial={{ opacity: 0, height: 0, marginTop: 0 }}
            animate={{ opacity: 1, height: 'auto', marginTop: 14 }}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="rounded-2xl atmos-glass p-4 sm:p-5 text-white tabular-nums border border-sky-300/25">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/[0.08]">
                <div className="flex items-center gap-3 min-w-0">
                  <MinimalWeatherIcon
                    slug={selectedDay.condition_slug}
                    isDay={1}
                    className="w-6 h-6 shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {selectedDay.dayName || selectedDay.day} ·{' '}
                      {selectedDay.displayDate || formatShortDate(selectedDay.date)}
                    </h3>
                    <p className="text-xs text-white/65 truncate">
                      {selectedDay.weather_label} · High {formatTemp(selectedDay.temp_max, unit)}° / Low{' '}
                      {formatTemp(selectedDay.temp_min, unit)}°{unit}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedDateKey(null)}
                  aria-label="Close day breakdown"
                  className="min-w-[44px] min-h-[44px] -my-2 -mr-2 sm:min-w-0 sm:min-h-0 sm:m-0 sm:p-1.5 flex items-center justify-center rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-3.5 text-xs">
                <div className="flex items-start gap-2">
                  <Thermometer className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] text-white/50">Feels Like Range</span>
                    <span className="text-white font-medium">
                      {formatTemp(selectedDay.feels_min ?? selectedDay.temp_min, unit)}° –{' '}
                      {formatTemp(selectedDay.feels_max ?? selectedDay.temp_max, unit)}°{unit}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Droplets className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] text-white/50">Precipitation</span>
                    <span className="text-white font-medium">
                      {Math.round(selectedDay.precip_prob_max ?? 0)}% · {selectedDay.precip_sum ?? 0} mm
                    </span>
                    {Number(selectedDay.precip_hours ?? 0) > 0 && (
                      <span className="block text-[10px] text-white/45">
                        ~{selectedDay.precip_hours}h wet window
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Wind className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] text-white/50">Wind & Gusts</span>
                    <span className="text-white font-medium">
                      {formatSpeed(selectedDay.wind_max, unit)} / Gusts{' '}
                      {formatSpeed(selectedDay.wind_gusts_max ?? selectedDay.wind_max, unit)} {speedUnit}
                    </span>
                    <span className="block text-[10px] text-white/45">
                      Direction {getWindCardinal(selectedDay.wind_direction_dominant)}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Sun className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] text-white/50">UV Peak & Humidity</span>
                    <span className="text-white font-medium">
                      UV {Number(selectedDay.uv_max ?? 0).toFixed(1)}
                      {selectedDay.humidity != null ? ` · RH ${Math.round(selectedDay.humidity)}%` : ''}
                    </span>
                    {Number(selectedDay.sunshine_hours ?? 0) > 0 && (
                      <span className="block text-[10px] text-white/45">
                        {selectedDay.sunshine_hours}h direct sun
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2 col-span-2 sm:col-span-1">
                  <Sunrise className="w-4 h-4 text-orange-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] text-white/50">Sunrise / Sunset</span>
                    <span className="text-white font-medium">
                      {formatTime12h(selectedDay.sunrise, true)} / {formatTime12h(selectedDay.sunset, true)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default React.memo(DailyForecastStrip);
