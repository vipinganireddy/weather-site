import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Globe } from 'lucide-react';
import LocationSearch from './LocationSearch';
import LiveClock from './LiveClock';
import MinimalWeatherIcon from './MinimalWeatherIcon';
import { formatTemp } from '../utils/units';
import { formatRegionSubtitle, getWeatherStoreKey } from '../utils/formatLocation';
import { getFavoriteSummaryTheme } from '../utils/weatherTheme';
import { EASE_OUT } from '../utils/motion';

function HomeView({
  favorites = [],
  weatherByKey = {},
  isLoadingFavorites = false,
  unit = 'C',
  onSelectLocation,
  onLocateMe,
  onRemoveFavorite,
  onEnterSatelliteView,
}) {
  return (
    <div className="relative">
      {/* Dead-Center Stage over Day/Night 3D Earth & Pure Black Starfield */}
      <div className="min-h-[calc(100dvh-88px)] w-full flex flex-col items-center justify-center px-4 sm:px-6 md:px-10 pt-[max(1.25rem,env(safe-area-inset-top))] sm:pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:pb-10 relative z-30">
        <main className="w-full max-w-4xl mx-auto flex flex-col items-center gap-6 sm:gap-8">
          <div className="w-full max-w-2xl mx-auto flex flex-col items-center gap-4 sm:gap-5">
            <h1 className="text-[1.65rem] leading-[1.18] sm:text-4xl sm:leading-tight text-balance font-light tracking-tight text-white text-center drop-shadow-[0_2px_16px_rgba(0,0,0,0.85)]">
              Explore live weather anywhere on Earth.
            </h1>

            <div className="w-full max-w-2xl mx-auto flex flex-col sm:flex-row items-center justify-center gap-3">
              <LocationSearch
                variant="hero"
                className="flex-1 w-full"
                onSelectLocation={onSelectLocation}
                onLocateMe={onLocateMe}
                placeholder="Search city, neighborhood, landmark..."
              />

              <button
                type="button"
                onClick={onEnterSatelliteView}
                className="h-12 px-5 shrink-0 w-full sm:w-auto rounded-full atmos-glass flex items-center justify-center gap-2 text-sm font-medium text-white"
              >
                <Globe className="w-4 h-4 text-sky-300" />
                <span>Satellite</span>
              </button>
            </div>
          </div>

          <section className="w-full max-w-4xl mx-auto">
            <div className="flex items-center justify-between mb-3 px-1">
              <h2 className="text-xs font-medium text-white/65">Favorites</h2>
            </div>

            {isLoadingFavorites && favorites.length === 0 ? (
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 w-full">
                {[...Array(4)].map((_, idx) => (
                  <div
                    key={idx}
                    className="min-h-[132px] rounded-2xl atmos-glass p-4 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="w-20 h-3.5 bg-white/[0.10] rounded" />
                      <div className="w-28 h-2.5 bg-white/[0.06] rounded" />
                    </div>
                    <div className="flex items-end justify-between">
                      <div className="w-16 h-3 bg-white/[0.08] rounded" />
                      <div className="w-12 h-7 bg-white/[0.10] rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : favorites.length > 0 ? (
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 w-full items-stretch">
                <AnimatePresence initial={false}>
                  {favorites.map((fav) => {
                    const key = getWeatherStoreKey(fav.lat, fav.lon);
                    const sum = (key && weatherByKey[key]?.current) || fav.summary || {};
                    const hasTemp = sum.temp !== null && sum.temp !== undefined;
                    const displayTemp = hasTemp ? formatTemp(sum.temp, unit) : '--';
                    const tz = sum.timezone || fav.timezone || 'UTC';
                    const regionText = formatRegionSubtitle(fav, 2) || fav.country || '';
                    const condLabel = sum.condition || sum.weather_label || 'Loading';
                    const theme = getFavoriteSummaryTheme(sum);

                    return (
                      <motion.div
                        key={fav.id}
                        initial={{ opacity: 0, scale: 0.97, y: 6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 4 }}
                        transition={{ duration: 0.22, ease: EASE_OUT }}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectLocation(fav)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectLocation(fav);
                          }
                        }}
                        className="min-h-[132px] h-full rounded-2xl atmos-glass p-4 cursor-pointer relative group flex flex-col justify-between gap-3 text-left"
                      >
                        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
                          <div
                            className="absolute inset-x-0 top-0 h-[2px] opacity-80"
                            style={{ background: theme.rim }}
                          />
                          <div
                            className="absolute -top-12 -right-8 w-36 h-28 rounded-full opacity-45 group-hover:opacity-70 transition-opacity"
                            style={{
                              background: `radial-gradient(circle at center, ${theme.glow} 0%, transparent 72%)`,
                            }}
                          />
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFavorite(fav.id);
                          }}
                          title="Remove favorite"
                          aria-label={`Remove ${fav.name}`}
                          className="absolute top-0.5 right-0.5 lg:top-2.5 lg:right-2.5 z-10 w-11 h-11 lg:w-auto lg:h-auto lg:p-1 flex items-center justify-center rounded-full text-white/55 lg:text-white/45 hover:text-white hover:bg-white/10 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 focus:opacity-100 transition-opacity"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>

                        <div className="pr-7 lg:pr-5 relative z-[1] min-w-0">
                          <div
                            title={fav.name}
                            className="text-sm font-medium text-white leading-snug line-clamp-2 break-words"
                          >
                            {fav.name}
                          </div>
                          {regionText && (
                            <div
                              title={regionText}
                              className="text-[11px] text-white/55 leading-snug mt-0.5 truncate"
                            >
                              {regionText}
                            </div>
                          )}
                        </div>

                        <div className="flex items-end justify-between gap-2 relative z-[1]">
                          <div className="min-w-0">
                            <LiveClock
                              timezone={tz}
                              className="block text-[11px] text-white/60"
                            />
                            <span className="block text-xs text-white/80 mt-0.5 truncate">
                              {condLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <MinimalWeatherIcon
                              slug={sum.condition_slug || 'clear-day'}
                              isDay={sum.is_day ?? 1}
                              className="w-6 h-6 shrink-0"
                            />
                            <span className="text-3xl font-light text-white tracking-tight tabular-nums leading-none">
                              {displayTemp}°
                            </span>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            ) : (
              <div className="rounded-2xl atmos-glass p-6 text-center text-xs text-white/55">
                Search any city above and click Save to pin it here.
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

export default React.memo(HomeView);
