import React from 'react';
import { Check } from 'lucide-react';
import { Language } from '../../utils/i18n';
import { UI_STYLE_OPTIONS, UiStyleId, UiStyleOption } from '../../utils/uiStyle';

interface UiStylePickerProps {
  value: UiStyleId;
  onChange: (next: UiStyleId) => void;
  lang: Language;
  compact?: boolean;
}

function renderMiniPreview(opt: UiStyleOption) {
  if (opt.id === 'kawaii') {
    return (
      <div
        className="w-full h-14 rounded-xl p-2 flex flex-col justify-between overflow-hidden relative"
        style={{
          backgroundColor: '#FAF7F0',
          border: '1.5px solid #3D342E',
          boxShadow: '1.5px 2px 0 #3D342E',
        }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <span
              className="h-3.5 px-2 rounded-full text-[7px] font-bold flex items-center"
              style={{
                backgroundColor: '#F4D37E',
                color: '#3D342E',
                border: '1.2px solid #3D342E',
                boxShadow: '0 1.5px 0 #3D342E',
              }}
            >
              ●
            </span>
            <span
              className="h-3.5 px-2 rounded-full"
              style={{
                backgroundColor: '#FFFDF9',
                border: '1.2px solid #3D342E',
                boxShadow: '0 1.5px 0 #3D342E',
              }}
            />
          </div>
          <span
            className="w-3.5 h-3.5 rounded-full shrink-0"
            style={{
              backgroundColor: '#A3CB8A',
              border: '1.2px solid #3D342E',
            }}
          />
        </div>
        <div
          className="h-5 rounded-[9px] px-2 flex items-center justify-between"
          style={{
            backgroundColor: '#FFFDF9',
            border: '1.25px solid #3D342E',
            boxShadow: '1.5px 2px 0 rgba(61, 52, 46, 0.22)',
          }}
        >
          <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: '#3D342E', opacity: 0.65 }} />
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#F29A86', border: '1px solid #3D342E' }} />
        </div>
      </div>
    );
  }

  if (opt.id === 'pastel') {
    return (
      <div
        className="w-full h-14 rounded-2xl p-2 flex flex-col justify-between overflow-hidden relative"
        style={{
          backgroundColor: '#FBF5F8',
          backgroundImage:
            'radial-gradient(circle at 18% 15%, rgba(250, 206, 226, 0.72), transparent 55%), radial-gradient(circle at 85% 20%, rgba(202, 222, 255, 0.68), transparent 55%)',
          border: '1px solid #F0DFEA',
        }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span
            className="w-4 h-4 rounded-full shrink-0"
            style={{
              background: 'linear-gradient(135deg, #F7B8CD, #C8B4F8)',
              boxShadow: '0 2px 6px rgba(212, 107, 146, 0.35)',
            }}
          />
          <span
            className="h-3.5 px-2.5 rounded-full"
            style={{
              background: 'linear-gradient(135deg, #E27A9F, #B987D8)',
              boxShadow: '0 3px 8px rgba(212, 107, 146, 0.38)',
            }}
          />
        </div>
        <div
          className="h-5 rounded-full px-2.5 flex items-center justify-between"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid #F3E4EE',
            boxShadow: '0 4px 10px -4px rgba(154, 114, 158, 0.28)',
          }}
        >
          <span className="h-1.5 w-11 rounded-full" style={{ backgroundColor: '#988AA8', opacity: 0.5 }} />
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#E27A9F' }} />
        </div>
      </div>
    );
  }

  if (opt.id === 'zine') {
    return (
      <div
        className="w-full h-14 rounded-[6px] p-2 flex flex-col justify-between overflow-hidden relative"
        style={{
          backgroundColor: '#F4EFE4',
          backgroundImage:
            'linear-gradient(to right, rgba(120, 108, 92, 0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(120, 108, 92, 0.18) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
          border: '1.25px solid #3A332D',
        }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span
            className="w-4 h-4 rounded-[2px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: '#A62C2B',
              boxShadow: '1px 1px 0 #231F1C',
            }}
          >
            <span className="w-2 h-2 border border-[#FBF8F0]/80 rounded-[1px]" />
          </span>
          <span
            className="h-3.5 px-2 rounded-[3px]"
            style={{
              backgroundColor: '#A62C2B',
              border: '1px solid #231F1C',
              boxShadow: '1.5px 1.5px 0 #231F1C',
            }}
          />
        </div>
        <div
          className="h-5 rounded-[4px] px-2 flex items-center justify-between"
          style={{
            backgroundColor: '#FBF8F0',
            border: '1px solid #5C5248',
            boxShadow: '1.5px 1.5px 0 rgba(35, 31, 28, 0.18)',
          }}
        >
          <span className="h-1.5 w-10 rounded-[1px]" style={{ backgroundColor: '#3E3731', opacity: 0.7 }} />
          <span className="w-2 h-2 rounded-[1px]" style={{ backgroundColor: '#A62C2B' }} />
        </div>
      </div>
    );
  }

  // Default Minimal
  return (
    <div
      className="w-full h-14 rounded-lg p-2 flex flex-col justify-between overflow-hidden relative"
      style={{
        backgroundColor: '#FFFFFF',
        border: '1px solid #E4E4E7',
      }}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span
          className="w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0"
          style={{ backgroundColor: '#18181B' }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: '#FFFFFF' }} />
        </span>
        <span className="h-3.5 px-2 rounded-[5px]" style={{ backgroundColor: '#18181B' }} />
      </div>
      <div
        className="h-5 rounded-md px-2 flex items-center justify-between"
        style={{
          backgroundColor: '#FAFAFA',
          border: '1px solid #E4E4E7',
        }}
      >
        <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: '#52525B', opacity: 0.6 }} />
        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#A1A1AA' }} />
      </div>
    </div>
  );
}

export const UiStylePicker: React.FC<UiStylePickerProps> = ({
  value,
  onChange,
  lang,
  compact = false,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';

  return (
    <div
      className={`grid grid-cols-2 ${compact ? 'gap-2 p-2.5' : 'gap-2.5 p-3'}`}
      role="radiogroup"
      aria-label={isZh ? '介面風格' : 'UI Style'}
    >
      {UI_STYLE_OPTIONS.map((opt) => {
        const selected = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.id)}
            className={`hiyori-style-card text-left rounded-xl p-2 transition cursor-pointer flex flex-col gap-2 border ${
              selected
                ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-50/90 dark:bg-zinc-800/70 ring-1 ring-zinc-900/20 dark:ring-zinc-100/25'
                : 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-zinc-400 dark:hover:border-zinc-600'
            }`}
          >
            {renderMiniPreview(opt)}

            <div className="flex items-start justify-between gap-1 px-0.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate leading-tight">
                  {isZh ? opt.labelZh : opt.labelEn}
                </div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {isZh ? opt.taglineZh : opt.taglineEn}
                </div>
              </div>
              {selected && (
                <span className="w-4 h-4 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};
