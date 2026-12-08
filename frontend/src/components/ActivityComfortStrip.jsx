import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Footprints, Activity, Car, Sparkles, Info } from 'lucide-react';
import { computeActivityComfort } from '../utils/weatherTheme';
import { EASE_OUT } from '../utils/motion';
import { StaggerRow } from './SmoothPrimitives';

function ActivityIcon({ id }) {
  if (id === 'outdoor') return <Footprints className="w-3.5 h-3.5 text-white/75 shrink-0" />;
  if (id === 'running') return <Activity className="w-3.5 h-3.5 text-white/75 shrink-0" />;
  if (id === 'driving') return <Car className="w-3.5 h-3.5 text-white/75 shrink-0" />;
  return <Sparkles className="w-3.5 h-3.5 text-white/75 shrink-0" />;
}

function ActivityComfortStrip({
  weather,
  onOpenExplainer,
  tileClassName = '',
  tileStyle,
  tileVisible = true,
  tileDelay = 0,
}) {
  const [hoveredId, setHoveredId] = useState(null);
  const clearHoverTimerRef = useRef(null);
  const items = computeActivityComfort(weather);
  const activeItem = items.find((i) => i.id === hoveredId) || null;

  const enterActivity = useCallback((id) => {
    if (clearHoverTimerRef.current) {
      clearTimeout(clearHoverTimerRef.current);
      clearHoverTimerRef.current = null;
    }
    setHoveredId(id);
  }, []);

  const scheduleLeaveActivity = useCallback(() => {
    if (clearHoverTimerRef.current) clearTimeout(clearHoverTimerRef.current);
    clearHoverTimerRef.current = setTimeout(() => {
      setHoveredId(null);
    }, 120);
  }, []);

  useEffect(() => {
    return () => {
      if (clearHoverTimerRef.current) clearTimeout(clearHoverTimerRef.current);
    };
  }, []);

  return (
    <div
      style={tileStyle}
      className={`col-span-12 min-h-[54px] rounded-2xl atmos-glass px-3.5 sm:px-4 py-3 ${tileClassName}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 md:grid-cols-4 gap-2 sm:gap-2.5 flex-1">
          {items.map((item, idx) => {
            const isSelected = hoveredId === item.id;
            return (
              <StaggerRow
                key={item.id}
                index={idx}
                visible={tileVisible}
                delayBase={tileDelay + 50}
                stepMs={35}
              >
                <button
                  type="button"
                  onMouseEnter={() => enterActivity(item.id)}
                  onMouseLeave={scheduleLeaveActivity}
                  onClick={() => setHoveredId((prev) => (prev === item.id ? null : item.id))}
                  className={`w-full min-h-[44px] sm:min-h-0 flex items-center justify-between gap-2 px-3 py-2 sm:py-1.5 rounded-xl transition-[background-color,transform,border-color] duration-200 cursor-pointer border text-left ${
                    isSelected
                      ? 'bg-white/[0.11] border-white/[0.18]'
                      : 'bg-white/[0.05] hover:bg-white/[0.09] border-transparent hover:-translate-y-0.5'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ActivityIcon id={item.id} />
                    <span className="text-xs text-white/90 font-medium truncate">{item.label}</span>
                  </div>
                  <span className={`flex items-center gap-1.5 text-[11px] font-medium shrink-0 transition-colors duration-300 ${item.text}`}>
                    <span
                      className="w-2 h-2 rounded-full atmos-live-pulse"
                      style={{
                        backgroundColor: item.dot,
                        boxShadow: `0 0 8px ${item.dot}`,
                      }}
                    />
                    <span>{item.status}</span>
                  </span>
                </button>
              </StaggerRow>
            );
          })}
        </div>

        <button
          type="button"
          onClick={(e) => {
            setHoveredId(null);
            onOpenExplainer('activities', e.currentTarget);
          }}
          title="About activity comfort"
          aria-label="About activity comfort"
          className="atmos-info-trigger relative z-20 flex items-center justify-between lg:justify-end gap-2 shrink-0 min-h-[40px] lg:min-h-0 px-2 py-1 rounded-full hover:bg-white/[0.08] transition-colors duration-200 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-white/30"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={activeItem ? activeItem.id : 'idle'}
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className={`text-[11px] text-left ${activeItem ? 'text-white/90 font-medium' : 'text-white/60'}`}
            >
              {activeItem ? (
                `${activeItem.label}: ${activeItem.reason}`
              ) : (
                <>
                  <span className="hidden lg:inline">Hover any activity for live condition reason</span>
                  <span className="lg:hidden">Tap any activity for live condition reason</span>
                </>
              )}
            </motion.span>
          </AnimatePresence>

          <span
            aria-hidden={Boolean(activeItem)}
            className={`w-[18px] h-[18px] rounded-full border border-white/15 bg-white/[0.04] hover:border-white/30 hover:bg-white/[0.14] flex items-center justify-center text-white/50 hover:text-white transition-[opacity,transform,color,background-color] duration-[180ms] ease-out shrink-0 ${
              activeItem ? 'opacity-0 scale-75 pointer-events-none' : 'opacity-100 scale-100'
            }`}
          >
            <Info className="w-3 h-3" />
          </span>
        </button>
      </div>
    </div>
  );
}

export default React.memo(ActivityComfortStrip);
