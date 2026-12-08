import React from 'react';
import { Info } from 'lucide-react';

export default function InfoButton({ onClick, title = 'Learn more', className = '' }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(e.currentTarget);
      }}
      title={title}
      aria-label={title}
      className={`atmos-info-trigger relative z-20 w-11 h-11 -m-2.5 lg:w-6 lg:h-6 lg:m-0 flex items-center justify-center rounded-full shrink-0 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-white/35 group ${className}`}
    >
      <span className="w-[18px] h-[18px] rounded-full border border-white/15 bg-white/[0.04] group-hover:border-white/30 group-hover:bg-white/[0.14] group-active:scale-95 text-white/50 group-hover:text-white flex items-center justify-center transition-[color,background-color,border-color,transform] duration-200">
        <Info className="w-3 h-3" />
      </span>
    </button>
  );
}
