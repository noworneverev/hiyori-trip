import React from 'react';

interface HiyoriLogoProps {
  className?: string;
  size?: number | string;
  showText?: boolean;
}

/**
 * Hiyori Minimalist Monochrome Mark (日和 Hiyori)
 */
export const HiyoriLogo: React.FC<HiyoriLogoProps> = ({
  className = 'w-7 h-7',
  size,
  showText = false,
}) => {
  return (
    <div className={`inline-flex items-center gap-2 select-none ${showText ? '' : className}`}>
      <span
        style={size ? { width: size, height: size } : undefined}
        className={`${showText ? className : 'w-full h-full'} shrink-0 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white dark:text-zinc-100 border border-transparent dark:border-zinc-700/80 flex items-center justify-center`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 32 32" className="w-[68%] h-[68%]" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="16" cy="11" r="3.6" fill="currentColor" />
          <path
            d="M5 24.5C9.4 19.6 12.8 18 16 18C19.2 18 22.6 19.6 27 24.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </span>

      {showText && (
        <div className="flex flex-col leading-tight">
          <span className="font-semibold text-sm tracking-tight text-zinc-900 dark:text-zinc-100">
            日和 <span className="font-normal text-xs text-zinc-500 dark:text-zinc-400">Hiyori</span>
          </span>
        </div>
      )}
    </div>
  );
};
