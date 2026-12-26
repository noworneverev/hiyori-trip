import React, { useEffect, useState } from 'react';
import { getSavedUiStyle, UiStyleId } from '../../utils/uiStyle';

interface HiyoriLogoProps {
  className?: string;
  size?: number | string;
  showText?: boolean;
}

/**
 * Hiyori Adaptive Brand Mark (日和 Hiyori)
 * Automatically adapts badge shape, framing, and sun artwork to the active UI style:
 * - minimal: crisp monochrome rising sun
 * - kawaii: tactile sticker badge with smiling sunlit face & warm cocoa outline
 * - pastel: soft blush-lavender pill badge with dreamy sunlit sparkle
 * - zine: traditional Japanese vermilion square hanko seal
 */
export const HiyoriLogo: React.FC<HiyoriLogoProps> = ({
  className = 'w-7 h-7',
  size,
  showText = false,
}) => {
  const [uiStyle, setUiStyle] = useState<UiStyleId>(() => getSavedUiStyle());

  useEffect(() => {
    const onStyleChange = (e: Event) => {
      const detail = (e as CustomEvent<{ style?: UiStyleId }>).detail;
      setUiStyle(detail?.style || getSavedUiStyle());
    };
    window.addEventListener('hiyori_ui_style_changed', onStyleChange);
    return () => window.removeEventListener('hiyori_ui_style_changed', onStyleChange);
  }, []);

  const badgeClass =
    uiStyle === 'kawaii'
      ? 'rounded-[12px] bg-[#FFF4DF] dark:bg-[#3A2821] text-[#D96B52] dark:text-[#F49A82] border-[1.75px] border-[#5B4338] dark:border-[#9B7A69] shadow-[0_2px_0_#5B4338] dark:shadow-[0_2px_0_#0F0A08]'
      : uiStyle === 'pastel'
        ? 'rounded-full bg-gradient-to-br from-[#F7B8CD] via-[#E5C1F6] to-[#BBD8FA] dark:from-[#9F5378] dark:via-[#6E5699] dark:to-[#4A6B9C] text-white border border-white/70 dark:border-white/20 shadow-[0_4px_12px_rgba(212,107,146,0.28)]'
        : uiStyle === 'zine'
          ? 'rounded-[4px] bg-[#A62C2B] dark:bg-[#B83B39] text-[#FBF8F0] border border-[#6E1A19] dark:border-[#E28583]/45 shadow-[1.5px_1.5px_0_#231F1C] dark:shadow-[1.5px_1.5px_0_#000]'
          : 'rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white dark:text-zinc-100 border border-transparent dark:border-zinc-700/80';

  return (
    <div className={`inline-flex items-center gap-2 select-none ${showText ? '' : className}`}>
      <span
        style={size ? { width: size, height: size } : undefined}
        className={`${showText ? className : 'w-full h-full'} hiyori-brand-mark shrink-0 flex items-center justify-center transition-all duration-200 ${badgeClass}`}
        aria-hidden="true"
      >
        {uiStyle === 'kawaii' ? (
          /* Cute hand-drawn smiling sun sticker */
          <svg viewBox="0 0 32 32" className="w-[78%] h-[78%]" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="15.5" r="7.2" fill="#F8B562" stroke="#5B4338" strokeWidth="1.7" />
            <path d="M16 4.2V6.3M16 24.7V26.8M4.8 15.5H6.9M25.1 15.5H27.2M8.1 7.6L9.6 9.1M22.4 21.9L23.9 23.4M23.9 7.6L22.4 9.1M9.6 21.9L8.1 23.4" stroke="#D96B52" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="13.5" cy="14.8" r="1.05" fill="#433027" />
            <circle cx="18.5" cy="14.8" r="1.05" fill="#433027" />
            <circle cx="11.6" cy="16.4" r="1.15" fill="#F08A7B" opacity="0.8" />
            <circle cx="20.4" cy="16.4" r="1.15" fill="#F08A7B" opacity="0.8" />
            <path d="M14.3 17.2C15 18.2 17 18.2 17.7 17.2" stroke="#433027" strokeWidth="1.35" strokeLinecap="round" />
          </svg>
        ) : uiStyle === 'pastel' ? (
          /* Dreamy pastel sun & cloud */
          <svg viewBox="0 0 32 32" className="w-[74%] h-[74%]" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="19.5" cy="11.5" r="4.5" fill="currentColor" opacity="0.95" />
            <path
              d="M9.5 23.5H22.2C24.4 23.5 26 21.9 26 19.8C26 17.9 24.6 16.4 22.8 16.2C22.2 13.7 20 12 17.4 12C14.5 12 12.1 14.2 11.9 17C9.6 17.2 7.8 19 7.8 21.2C7.8 22.5 8.5 23.5 9.5 23.5Z"
              fill="currentColor"
            />
            <circle cx="9.2" cy="9.5" r="1.2" fill="currentColor" opacity="0.85" />
          </svg>
        ) : uiStyle === 'zine' ? (
          /* Traditional Japanese archival hanko stamp frame */
          <svg viewBox="0 0 32 32" className="w-[78%] h-[78%]" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="3.5" y="3.5" width="25" height="25" rx="2" stroke="currentColor" strokeWidth="1.3" opacity="0.85" />
            <circle cx="16" cy="12" r="3.4" fill="currentColor" />
            <path
              d="M7.5 23.2C10.8 19.2 13.6 17.8 16 17.8C18.4 17.8 21.2 19.2 24.5 23.2"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          /* Default Minimalist Monochrome Mark */
          <svg viewBox="0 0 32 32" className="w-[68%] h-[68%]" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="11" r="3.6" fill="currentColor" />
            <path
              d="M5 24.5C9.4 19.6 12.8 18 16 18C19.2 18 22.6 19.6 27 24.5"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        )}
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
