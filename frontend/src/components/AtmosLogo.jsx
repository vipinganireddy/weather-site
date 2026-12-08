import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { EASE_OUT } from '../utils/motion';

function AtmosLogo({ showBack = false, onClick = undefined, className = '' }) {
  return (
    <motion.button
      layoutId="atmos-brand"
      type="button"
      onClick={showBack ? onClick : undefined}
      disabled={!showBack}
      whileHover={showBack ? { scale: 1.02 } : undefined}
      whileTap={showBack ? { scale: 0.96 } : undefined}
      transition={{
        layout: { type: 'spring', stiffness: 260, damping: 28, mass: 0.85 },
        duration: 0.2,
      }}
      className={`pointer-events-auto inline-flex items-center gap-2 rounded-full select-none ${
        showBack
          ? 'atmos-pill px-3.5 min-h-[44px] h-11 md:h-10 cursor-pointer text-white'
          : 'px-0.5 min-h-[44px] h-11 md:h-10 cursor-default text-white'
      } ${className}`}
      aria-label={showBack ? 'Back to Home' : 'Atmos Weather'}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {showBack && (
          <motion.span
            key="atmos-back-chevron"
            initial={{ opacity: 0, width: 0, x: -4 }}
            animate={{ opacity: 1, width: 'auto', x: 0 }}
            exit={{ opacity: 0, width: 0, x: -4 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="inline-flex items-center overflow-hidden text-white/85"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          </motion.span>
        )}
      </AnimatePresence>

      <motion.span
        layout="position"
        className={`leading-none font-medium text-white transition-colors duration-200 ${
          showBack ? 'text-xs' : 'text-lg tracking-tight'
        }`}
      >
        Atmos
      </motion.span>
    </motion.button>
  );
}

export default AtmosLogo;
