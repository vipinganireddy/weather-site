import React from 'react';

const SKELETON_SURFACE = 'rounded-2xl atmos-glass';

export default function MinimalSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-4">
      <div className={`col-span-12 lg:col-span-5 h-[280px] p-5 flex flex-col justify-between ${SKELETON_SURFACE}`}>
        <div className="space-y-2 animate-pulse">
          <div className="w-36 h-7 bg-white/[0.08] rounded-md" />
          <div className="w-48 h-4 bg-white/[0.05] rounded-md" />
        </div>
        <div className="w-40 h-16 bg-white/[0.08] rounded-xl animate-pulse" />
        <div className="h-4 bg-white/[0.05] rounded animate-pulse" />
      </div>

      <div className={`col-span-12 lg:col-span-7 h-[280px] p-5 flex flex-col justify-between ${SKELETON_SURFACE}`}>
        <div className="flex items-center justify-between animate-pulse">
          <div className="w-28 h-4 bg-white/[0.08] rounded-md" />
          <div className="w-44 h-6 bg-white/[0.05] rounded-full" />
        </div>
        <div className="h-36 bg-white/[0.04] rounded-xl animate-pulse" />
        <div className="w-full h-3 bg-white/[0.05] rounded animate-pulse" />
      </div>

      <div className={`col-span-12 h-[54px] ${SKELETON_SURFACE}`} />

      <div className="col-span-12 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={`r2-${i}`} className={`h-[220px] ${SKELETON_SURFACE}`} />
        ))}
      </div>

      <div className="col-span-12 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={`r3-${i}`} className={`h-[220px] ${SKELETON_SURFACE}`} />
        ))}
      </div>

      <div className="col-span-12 grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5">
        {[...Array(10)].map((_, i) => (
          <div key={i} className={`h-[200px] ${SKELETON_SURFACE}`} />
        ))}
      </div>

      <div className={`col-span-12 h-[420px] ${SKELETON_SURFACE}`} />
    </div>
  );
}
