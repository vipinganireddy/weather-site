import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { EASE_OUT } from '../utils/motion';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import HeroCard from './HeroCard';
import HourlyTimelineCard from './HourlyTimelineCard';
import ActivityComfortStrip from './ActivityComfortStrip';
import HumidityDewPointWidget from './HumidityDewPointWidget';
import WindVectorWidget from './WindVectorWidget';
import StormPrecipitationWidget from './StormPrecipitationWidget';
import UvSolarRiskWidget from './UvSolarRiskWidget';
import SolarCycleWidget from './SolarCycleWidget';
import AirQualityWidget from './AirQualityWidget';
import BarometricPressureWidget from './BarometricPressureWidget';
import CloudVisibilityWidget from './CloudVisibilityWidget';
import DailyForecastStrip from './DailyForecastStrip';
import Past10DaysExplorer from './Past10DaysExplorer';
import MinimalSkeleton from './MinimalSkeleton';
import { getWeatherTheme } from '../utils/weatherTheme';
import { formatTemp } from '../utils/units';
import { getWeatherStoreKey } from '../utils/formatLocation';

function LocationDashboard({
  location,
  favorites = [],
  weatherByKey = {},
  weather,
  isFetchingWeather,
  isRefreshing,
  errorMsg,
  unit,
  tilesVisible = false,
  isExitingTiles = false,
  onSelectLocation,
  onOpenExplainer,
  onRefresh,
  onRetry,
}) {
  const [expandedAlertId, setExpandedAlertId] = useState(null);
  const alerts = Array.isArray(weather?.alerts) ? weather.alerts : [];
  const theme = getWeatherTheme(weather);
  const locKey = getWeatherStoreKey(location?.lat, location?.lon);

  const getTileProps = (delayMs) => ({
    tileVisible: tilesVisible && !isExitingTiles,
    tileDelay: delayMs,
    tileClassName: isExitingTiles
      ? 'weather-tile weather-tile--exiting'
      : tilesVisible
      ? 'weather-tile weather-tile--visible'
      : 'weather-tile',
    tileStyle: /** @type {import('react').CSSProperties} */ ({
      '--tile-delay': isExitingTiles ? '0ms' : `${delayMs}ms`,
    }),
  });
  const headerTile = getTileProps(0);

  return (
    <div
      className="max-w-[1440px] mx-auto w-full px-3.5 sm:px-6 md:px-10 pt-2 sm:pt-3 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:pb-12 relative z-30 flex flex-col gap-3.5 sm:gap-4"
      style={
        /** @type {import('react').CSSProperties} */ ({
          '--accent-1': theme.accent1,
          '--accent-2': theme.accent2,
          '--glow-color': theme.glowColor,
          '--card-border-hover': theme.cardBorderHover,
        })
      }
    >
      {/* Quick-Jump Places Bar: Horizontally scrollable on phones, centered multi-row wrap on tablet+ */}
      {favorites.length > 0 && (
        <div key="quick-jump-places" className="w-full flex items-center justify-center">
          <div className="w-full sm:w-auto max-w-full sm:max-w-3xl mx-auto overflow-x-auto sm:overflow-visible scrollbar-none [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-12px),transparent)] sm:[mask-image:none]">
            <div className="flex sm:flex-wrap items-center justify-start sm:justify-center gap-2 px-3 sm:px-0 py-0.5 w-max sm:w-auto">
              {favorites.map((fav) => {
                const isCurrent =
                  (fav.id && location?.id && fav.id === location.id) ||
                  ((fav.name || '').toLowerCase() === (location?.name || '').toLowerCase() &&
                    Math.abs(Number(fav.lat) - Number(location?.lat)) < 0.002 &&
                    Math.abs(Number(fav.lon) - Number(location?.lon)) < 0.002);
                const favKey = getWeatherStoreKey(fav.lat, fav.lon);
                const rawTemp =
                  (favKey && weatherByKey[favKey]?.current?.temp) ?? fav.summary?.temp;
                const favTemp =
                  rawTemp !== null && rawTemp !== undefined
                    ? `${formatTemp(rawTemp, unit)}°`
                    : '';

                return (
                  <button
                    key={fav.id}
                    type="button"
                    title={fav.name}
                    onClick={() => onSelectLocation(fav)}
                    style={headerTile.tileStyle}
                    className={`relative shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:py-1 min-h-[36px] sm:min-h-0 rounded-full text-[11px] atmos-pill ${
                      isCurrent ? 'text-white font-medium border-white/30' : 'text-white/75 hover:text-white'
                    } ${headerTile.tileClassName}`}
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="active-place-pill"
                        transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-white/[0.16]"
                      />
                    )}
                    {isCurrent && (
                      <span
                        className="relative z-[1] w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: 'var(--accent-1)',
                          boxShadow: '0 0 8px var(--accent-1)',
                        }}
                      />
                    )}
                    <span className="relative z-[1] max-w-[145px] sm:max-w-[155px] truncate">{fav.name}</span>
                    {favTemp && (
                      <span className="relative z-[1] text-white/60 tabular-nums shrink-0">{favTemp}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          key="dashboard-error-banner"
          style={headerTile.tileStyle}
          className={`px-4 py-2.5 rounded-2xl atmos-glass border-rose-400/30 text-rose-200 text-xs flex items-center justify-between ${headerTile.tileClassName}`}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={onRetry}
            className="text-white hover:underline text-xs font-medium shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Conditional Severe Weather Banner */}
      {alerts.length > 0 && (
        <div key="dashboard-alerts-list" className="flex flex-col gap-2">
          {alerts.map((alert) => {
            const isDanger = alert.level === 'danger';
            const isOpen = expandedAlertId === alert.id;
            return (
              <button
                key={alert.id}
                type="button"
                onClick={() => setExpandedAlertId(isOpen ? null : alert.id)}
                style={headerTile.tileStyle}
                className={`w-full text-left px-4 py-2.5 rounded-2xl atmos-glass ${
                  isDanger ? 'border-rose-400/35 text-rose-100' : 'border-amber-400/35 text-amber-100'
                } ${headerTile.tileClassName}`}
              >
                <div className="flex items-center justify-between gap-3 text-xs font-medium">
                  <span className="flex items-center gap-2">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isDanger ? 'text-rose-300' : 'text-amber-300'
                      }`}
                    />
                    <span>{alert.title}</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.p
                      key="alert-tip"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2, ease: EASE_OUT }}
                      className="text-[11px] text-white/80 mt-1.5 pl-5 overflow-hidden"
                    >
                      {alert.tip}
                    </motion.p>
                  )}
                </AnimatePresence>
              </button>
            );
          })}
        </div>
      )}

      {/* Plain static Bento Grid: ZERO opacity / transform / isolation Backdrop Roots above tiles */}
      {!weather && isFetchingWeather ? (
        <MinimalSkeleton key="weather-skeleton" />
      ) : weather ? (
        <div key="weather-bento-grid" className="grid grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
          {/* Row 1 (auto-stretches cleanly from min-h-[280px] when long street titles wrap) */}
          <div key="hero-card" className="col-span-12 lg:col-span-5">
            <HeroCard
              location={location}
              weather={weather}
              unit={unit}
              isRefreshing={isRefreshing}
              onRefresh={onRefresh}
              onOpenExplainer={onOpenExplainer}
              {...getTileProps(40)}
            />
          </div>

          <div key="hourly-card" className="col-span-12 lg:col-span-7">
            <HourlyTimelineCard
              hourly={weather.hourly}
              minutely15={weather.minutely15}
              unit={unit}
              onOpenExplainer={onOpenExplainer}
              {...getTileProps(80)}
            />
          </div>

          {/* Live Activity & Comfort Index Strip */}
          <div key="activity-strip" className="col-span-12">
            <ActivityComfortStrip
              weather={weather}
              onOpenExplainer={onOpenExplainer}
              {...getTileProps(110)}
            />
          </div>

          {/* Row 2: 4 Core Cards */}
          <div key="bento-row-2" className="col-span-12 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
            <div key="humidity-card">
              <HumidityDewPointWidget
                current={weather.current}
                unit={unit}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(140)}
              />
            </div>
            <div key="wind-card">
              <WindVectorWidget
                wind={weather.wind}
                unit={unit}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(175)}
              />
            </div>
            <div key="storm-card">
              <StormPrecipitationWidget
                precipitation={weather.precipitation}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(210)}
              />
            </div>
            <div key="uv-card">
              <UvSolarRiskWidget
                solar={weather.solar}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(245)}
              />
            </div>
          </div>

          {/* Row 3: 4 Sky, Air & Earth Cards */}
          <div key="bento-row-3" className="col-span-12 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
            <div key="solar-card">
              <SolarCycleWidget
                solar={weather.solar}
                diurnal={weather.diurnal_phase}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(280)}
              />
            </div>
            <div key="aqi-card">
              <AirQualityWidget
                aqi={weather.aqi}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(315)}
              />
            </div>
            <div key="pressure-card">
              <BarometricPressureWidget
                atmosphere={weather.atmosphere}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(350)}
              />
            </div>
            <div key="cloud-card">
              <CloudVisibilityWidget
                atmosphere={weather.atmosphere}
                precipitation={weather.precipitation}
                unit={unit}
                onOpenExplainer={onOpenExplainer}
                {...getTileProps(385)}
              />
            </div>
          </div>

          {/* Row 4: 10-Day Forecast */}
          <div key="daily-card" className="col-span-12">
            <DailyForecastStrip
              key={`daily-${locKey}`}
              daily={weather.forecast10Days || weather.daily}
              unit={unit}
              {...getTileProps(420)}
            />
          </div>

          {/* Row 5: Past 10 Days Full 24h Date/Day/Time Explorer */}
          <div key="past10-card" className="col-span-12">
            <Past10DaysExplorer
              key={`past10-${locKey}`}
              past10Days={weather.past10Days}
              unit={unit}
              onOpenExplainer={onOpenExplainer}
              {...getTileProps(420)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default React.memo(LocationDashboard);
