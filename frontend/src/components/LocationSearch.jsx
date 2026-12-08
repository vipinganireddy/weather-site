import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Navigation,
  X,
  MapPin,
  Landmark,
  Building2,
  Home,
  Globe,
  Compass,
} from 'lucide-react';
import { EASE_OUT } from '../utils/motion';
import { apiUrl, fetchJsonWithResilience } from '../utils/api';
import { formatRegionSubtitle } from '../utils/formatLocation';

const RECENT_SEARCHES_KEY = 'atmos_recent_searches_v1';
const MAX_RECENT = 5;
const MAX_RESULTS = 10;

const BADGE_LABELS = {
  poi: 'Landmark',
  building: 'Building',
  campus: 'Campus',
  address: 'Address',
  street: 'Street',
  neighborhood: 'Neighborhood',
  village: 'Village',
  locality: 'Locality',
  postal: 'Postal',
  city: 'City',
  town: 'Town',
  region: 'Region',
  state: 'State',
  country: 'Country',
  coordinate: 'Coordinates',
};

function getPlaceIcon(item) {
  const p = String(item?.placeType || '').toLowerCase();
  const legacy = String(item?.type || '').toLowerCase();

  if (p === 'coordinate' || legacy === 'coordinates') return Compass;
  if (p === 'campus' || p === 'building') return Building2;
  if (p === 'poi' || legacy === 'landmark') return Landmark;
  if (p === 'address' || p === 'street') return MapPin;
  if (['neighborhood', 'village', 'locality', 'postal'].includes(p) || legacy === 'neighborhood') {
    return Home;
  }
  if (['city', 'town', 'region', 'state', 'country'].includes(p) || ['city', 'state', 'country'].includes(legacy)) {
    return Globe;
  }
  return MapPin;
}

function getPlaceBadge(item) {
  if (item?.categoryLabel) return item.categoryLabel;
  const p = String(item?.placeType || '').toLowerCase();
  if (BADGE_LABELS[p]) return BADGE_LABELS[p];
  if (item?.type) return item.type;
  return 'Place';
}

function sanitizeStoredLocation(item) {
  const lat = Number(item?.lat);
  const lon = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  // Never store mutable/stale temperatures or weather summaries in localStorage
  return {
    id: item?.id,
    name: item?.name,
    subtitle: formatRegionSubtitle(item, 3) || item?.subtitle || '',
    district: item?.district || null,
    state: item?.state || null,
    country: item?.country || '',
    country_code: item?.country_code || '',
    lat,
    lon,
    timezone: item?.timezone || 'auto',
    type: item?.type || undefined,
    placeType: item?.placeType || undefined,
    categoryLabel: item?.categoryLabel || undefined,
    targetZoom: Number.isFinite(Number(item?.targetZoom)) ? Number(item.targetZoom) : undefined,
    targetPitch: Number.isFinite(Number(item?.targetPitch)) ? Number(item.targetPitch) : undefined,
  };
}

function loadRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeStoredLocation).filter(Boolean).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecentSearch(item) {
  try {
    const clean = sanitizeStoredLocation({
      ...item,
      // Keep full unrounded float in returned list if caller relies on item, while persisting 6+ decimals cleanly
      lat: Number(item.lat),
      lon: Number(item.lon),
    });
    if (!clean) return loadRecentSearches();
    const existing = loadRecentSearches();
    const filtered = existing.filter(
      (r) =>
        !(
          (r.id && clean.id && r.id === clean.id) ||
          (r.name?.toLowerCase() === clean.name?.toLowerCase() &&
            Math.abs(Number(r.lat) - Number(clean.lat)) < 0.002 &&
            Math.abs(Number(r.lon) - Number(clean.lon)) < 0.002)
        )
    );
    const updated = [clean, ...filtered].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

function HighlightedName({ name, query }) {
  const q = (query || '').trim();
  if (!q) return <span className="font-semibold text-white">{name}</span>;
  const idx = name.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <span className="font-semibold text-white/95">{name}</span>;
  return (
    <span className="text-white/75 font-medium">
      {name.slice(0, idx)}
      <span className="font-semibold text-white">{name.slice(idx, idx + q.length)}</span>
      {name.slice(idx + q.length)}
    </span>
  );
}

export default function LocationSearch({
  onSelectLocation,
  onLocateMe,
  variant = 'compact',
  className = '',
  placeholder = 'Search city, landmark, campus, village or lat, lon...',
  tileClassName = '',
  tileStyle = undefined,
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [recent, setRecent] = useState(() => loadRecentSearches());
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dropdownRect, setDropdownRect] = useState(null);

  const containerRef = useRef(null);
  const pillRef = useRef(null);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);

  // Global Cmd+K / Ctrl+K shortcut to focus search from anywhere
  useEffect(() => {
    const onGlobalKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  // 220ms debounced search with AbortController (up to 10 results)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const data = await fetchJsonWithResilience(
          apiUrl(`/api/search?q=${encodeURIComponent(trimmed)}`),
          {
            signal: controller.signal,
            timeoutMs: 15000,
            retryDelays: [600],
          }
        );
        if (!controller.signal.aborted) {
          setResults(Array.isArray(data) ? data.slice(0, MAX_RESULTS) : []);
          setActiveIndex(-1);
          setIsOpen(true);
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && !controller.signal.aborted) {
          console.error('Search failed:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // Outside click detection across BOTH search pill AND portaled dropdown
  useEffect(() => {
    const onOutside = (e) => {
      const inContainer = containerRef.current && containerRef.current.contains(e.target);
      const inDropdown = dropdownRef.current && dropdownRef.current.contains(e.target);
      if (!inContainer && !inDropdown) {
        setIsOpen(false);
        setIsFocused(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, []);

  const showRecent = !query.trim() && recent.length > 0;
  const visibleItems = showRecent ? recent.slice(0, MAX_RECENT) : results;
  const showDropdown = isOpen && (showRecent || query.trim().length >= 2);

  const updateDropdownPosition = useCallback(() => {
    if (!pillRef.current) return;
    const rect = pillRef.current.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvOffsetTop = vv ? vv.offsetTop : 0;
    const availableBelow = vvHeight + vvOffsetTop - rect.bottom - 14;
    const maxHeight = Math.max(140, Math.min(340, Math.round(vvHeight * 0.55), availableBelow));
    const width = Math.min(rect.width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setDropdownRect({
      top: rect.bottom + 8,
      left,
      width,
      maxHeight,
    });
  }, []);

  useLayoutEffect(() => {
    if (!showDropdown) return;
    updateDropdownPosition();
  }, [showDropdown, query, visibleItems.length, updateDropdownPosition]);

  useEffect(() => {
    if (!showDropdown) return;
    const vv = window.visualViewport;
    window.addEventListener('resize', updateDropdownPosition);
    window.addEventListener('scroll', updateDropdownPosition, { capture: true, passive: true });
    vv?.addEventListener('resize', updateDropdownPosition);
    vv?.addEventListener('scroll', updateDropdownPosition);
    return () => {
      window.removeEventListener('resize', updateDropdownPosition);
      window.removeEventListener('scroll', updateDropdownPosition, { capture: true });
      vv?.removeEventListener('resize', updateDropdownPosition);
      vv?.removeEventListener('scroll', updateDropdownPosition);
    };
  }, [showDropdown, updateDropdownPosition]);

  const handleSelect = (item) => {
    setRecent(saveRecentSearch(item));
    setQuery('');
    setResults([]);
    setIsOpen(false);
    setIsFocused(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    onSelectLocation(item);
  };

  const handleClearInput = () => {
    setQuery('');
    setResults([]);
    setActiveIndex(-1);
    setIsOpen(recent.length > 0);
    inputRef.current?.focus();
  };

  const handleClearRecent = (e) => {
    e.stopPropagation();
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Ignore storage errors
    }
    setRecent([]);
    setIsOpen(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      if (visibleItems.length > 0) setIsOpen(true);
      return;
    }
    if (e.key === 'Escape') {
      setIsOpen(false);
      setActiveIndex(-1);
      inputRef.current?.blur();
      return;
    }
    if (!isOpen || visibleItems.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? visibleItems.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = activeIndex >= 0 ? visibleItems[activeIndex] : visibleItems[0];
      if (target) handleSelect(target);
    }
  };

  const isHero = variant === 'hero';

  const dropdownPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {showDropdown && dropdownRect && dropdownRect.width > 0 && (
              <motion.div
                key="location-search-portal"
                ref={dropdownRef}
                initial={{ opacity: 0, y: -8, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.985 }}
                transition={{ duration: 0.22, ease: EASE_OUT }}
                style={{
                  position: 'fixed',
                  top: `${dropdownRect.top}px`,
                  left: `${dropdownRect.left}px`,
                  width: `${dropdownRect.width}px`,
                  maxHeight: `${dropdownRect.maxHeight}px`,
                }}
                className="z-[9999] max-h-[55dvh] rounded-2xl atmos-glass p-1.5 overflow-y-auto"
              >
                <AnimatePresence>
                  {showRecent && (
                    <motion.div
                      key="recent-header"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16, ease: EASE_OUT }}
                      className="flex items-center justify-between px-3 pt-1 pb-1.5"
                    >
                      <span className="text-[10px] font-medium uppercase tracking-wider text-white/40">
                        Recent
                      </span>
                      <button
                        type="button"
                        onClick={handleClearRecent}
                        className="text-[11px] text-white/45 hover:text-white/85 transition-colors"
                      >
                        Clear
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                {visibleItems.length > 0 ? (
                  visibleItems.map((item, idx) => {
                    const isActive = idx === activeIndex;
                    const Icon = getPlaceIcon(item);
                    const badge = getPlaceBadge(item);
                    const subLine =
                      formatRegionSubtitle(item, 3) ||
                      item.subtitle ||
                      [item.district, item.state, item.country].filter(Boolean).join(', ');
                    return (
                      <motion.button
                        key={item.id || `${item.name}-${idx}`}
                        type="button"
                        ref={(el) => {
                          if (isActive && el) {
                            el.scrollIntoView({ block: 'nearest' });
                          }
                        }}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.14,
                          delay: Math.min(idx * 0.015, 0.1),
                          ease: EASE_OUT,
                        }}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelect(item)}
                        className={`relative w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                          isActive ? 'bg-white/[0.12]' : 'hover:bg-white/[0.07]'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-sky-300' : showRecent ? 'text-white/40' : 'text-white/60'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] leading-snug truncate">
                            <HighlightedName name={item.name} query={showRecent ? '' : query} />
                          </div>
                          {subLine && (
                            <div className="text-[11px] text-white/50 leading-snug mt-0.5 truncate">
                              {subLine}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium text-white/55 bg-white/[0.06] border border-white/[0.08]">
                          {badge}
                        </span>
                      </motion.button>
                    );
                  })
                ) : !isSearching ? (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.15, ease: EASE_OUT }}
                    className="p-3 text-center text-xs text-white/50"
                  >
                    No matching places found
                  </motion.div>
                ) : null}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative w-full ${className || (isHero ? 'max-w-xl mx-auto' : 'max-w-md mx-auto')}`}>
      <div
        ref={pillRef}
        style={tileStyle}
        className={`h-12 px-4 rounded-full atmos-glass focus-within:border-white/[0.28] flex items-center gap-2.5 ${tileClassName}`}
      >
        <Search className="w-4 h-4 text-white/50 shrink-0 pointer-events-none" />

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            const nextVal = e.target.value;
            setQuery(nextVal);
            if (nextVal.trim().length < 2) {
              setResults([]);
              setIsSearching(false);
              setActiveIndex(-1);
            }
            if (!isOpen) {
              updateDropdownPosition();
              setIsOpen(true);
            }
          }}
          onFocus={() => {
            setIsFocused(true);
            if (query.trim().length >= 2 || recent.length > 0) {
              updateDropdownPosition();
              setIsOpen(true);
            }
          }}
          onBlur={() => setIsFocused(false)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Search locations"
          aria-expanded={showDropdown}
          className={`w-full bg-transparent text-white placeholder:text-white/45 focus:outline-none appearance-none ${
            isHero ? 'text-base sm:text-sm' : 'text-base sm:text-[13px]'
          }`}
        />

        <div className="flex items-center gap-1.5 shrink-0">
          <AnimatePresence mode="popLayout">
            {isSearching && (
              <motion.div
                key="spinner"
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ duration: 0.15, ease: EASE_OUT }}
                className="w-3.5 h-3.5 border-[1.5px] border-white/65 border-t-transparent rounded-full animate-spin"
              />
            )}

            {query.length > 0 && !isSearching && (
              <motion.button
                key="clear-btn"
                initial={{ opacity: 0, scale: 0.75 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.75 }}
                whileTap={{ scale: 0.9 }}
                transition={{ duration: 0.15, ease: EASE_OUT }}
                type="button"
                onClick={handleClearInput}
                aria-label="Clear search"
                className="min-w-[44px] min-h-[44px] -my-1.5 -mx-1 md:min-w-0 md:min-h-0 md:m-0 md:p-1 flex items-center justify-center rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </motion.button>
            )}
          </AnimatePresence>

          {!isFocused && query.length === 0 && (
            <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded border border-white/[0.12] bg-white/[0.04] text-[10px] font-medium text-white/40 select-none">
              ⌘K
            </kbd>
          )}

          {onLocateMe && (
            <motion.button
              type="button"
              onClick={onLocateMe}
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              title="Use current location"
              aria-label="Use current location"
              className="min-w-[44px] min-h-[44px] -my-1.5 -mr-1.5 md:min-w-0 md:min-h-0 md:m-0 md:p-1.5 flex items-center justify-center rounded-full text-white/65 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
            </motion.button>
          )}
        </div>
      </div>

      {dropdownPortal}
    </div>
  );
}
