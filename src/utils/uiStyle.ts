/**
 * Hiyori Multi-Style UI Engine
 *
 * Drives full visual personality switches (typography, paper textures, button geometry & tactile
 * shadows, photo matting/grading, map palette, and brand emblem) via `html[data-ui-style]`.
 * Extra display fonts are injected lazily ONLY when a non-minimal style is selected.
 */

export type UiStyleId = 'minimal' | 'kawaii' | 'pastel' | 'zine';

export interface UiStyleOption {
  id: UiStyleId;
  labelZh: string;
  labelEn: string;
  taglineZh: string;
  taglineEn: string;
  lightCanvas: string;
  darkCanvas: string;
  lightSurface: string;
  darkSurface: string;
  lightAccent: string;
  darkAccent: string;
  lightBorder: string;
  darkBorder: string;
  lightInk: string;
  darkInk: string;
}

export const UI_STYLE_OPTIONS: UiStyleOption[] = [
  {
    id: 'minimal',
    labelZh: '極簡日和',
    labelEn: 'Minimal',
    taglineZh: '碳墨留白・純淨印刷',
    taglineEn: 'Crisp carbon monochrome',
    lightCanvas: '#FFFFFF',
    darkCanvas: '#0A0A0B',
    lightSurface: '#FFFFFF',
    darkSurface: '#141416',
    lightAccent: '#18181B',
    darkAccent: '#FAFAFA',
    lightBorder: '#E4E4E7',
    darkBorder: '#27272A',
    lightInk: '#18181B',
    darkInk: '#F4F4F5',
  },
  {
    id: 'kawaii',
    labelZh: '奶油手帳',
    labelEn: 'Cream Sticker',
    taglineZh: '奶油鵝黃・深棕手繪框',
    taglineEn: 'Butter-cream & espresso outlines',
    lightCanvas: '#FAF7F0',
    darkCanvas: '#1D1916',
    lightSurface: '#FFFDF9',
    darkSurface: '#27221E',
    lightAccent: '#F4D37E',
    darkAccent: '#EBC870',
    lightBorder: '#3D342E',
    darkBorder: '#6B5E54',
    lightInk: '#3D342E',
    darkInk: '#F5EFE6',
  },
  {
    id: 'pastel',
    labelZh: '棉花糖粉彩',
    labelEn: 'Soft Pastel',
    taglineZh: '軟萌雲霧・膠囊果凍感',
    taglineEn: 'Airy blush & pillowy pills',
    lightCanvas: '#FCF7FA',
    darkCanvas: '#17141D',
    lightSurface: '#FFFFFF',
    darkSurface: '#211C2A',
    lightAccent: '#D46B92',
    darkAccent: '#EC8EB2',
    lightBorder: '#EDD6E2',
    darkBorder: '#3B324A',
    lightInk: '#3B3046',
    darkInk: '#F5ECF6',
  },
  {
    id: 'zine',
    labelZh: '方格筆記',
    labelEn: 'Graph Zine',
    taglineZh: '5mm 方格紙・朱印活版感',
    taglineEn: '5mm grid & archival stamp red',
    lightCanvas: '#F4EFE4',
    darkCanvas: '#151412',
    lightSurface: '#FBF8F0',
    darkSurface: '#1E1D1A',
    lightAccent: '#A62C2B',
    darkAccent: '#DF6260',
    lightBorder: '#3A332D',
    darkBorder: '#574F46',
    lightInk: '#231F1C',
    darkInk: '#EFE9DD',
  },
];

export const UI_STYLE_STORAGE_KEY = 'hiyori_ui_style_v1';

const STYLE_FONT_HREFS: Partial<Record<UiStyleId, { id: string; href: string }>> = {
  kawaii: {
    id: 'hiyori-font-rounded',
    href: 'https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700&display=swap',
  },
  pastel: {
    id: 'hiyori-font-rounded',
    href: 'https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700&display=swap',
  },
  zine: {
    id: 'hiyori-font-serif',
    href: 'https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@500;600;700&display=swap',
  },
};

export function isValidUiStyle(raw: unknown): raw is UiStyleId {
  return raw === 'minimal' || raw === 'kawaii' || raw === 'pastel' || raw === 'zine';
}

export function getUiStyleOption(style: UiStyleId): UiStyleOption {
  return UI_STYLE_OPTIONS.find((o) => o.id === style) || UI_STYLE_OPTIONS[0];
}

export function getUiStyleCanvasColor(style: UiStyleId, isDark: boolean): string {
  const opt = getUiStyleOption(style);
  return isDark ? opt.darkCanvas : opt.lightCanvas;
}

export function getSavedUiStyle(): UiStyleId {
  if (typeof window === 'undefined') return 'minimal';
  try {
    const saved = localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (isValidUiStyle(saved)) return saved;
  } catch {
    // ignore storage access failure
  }
  return 'minimal';
}

function ensureStyleFontLoaded(style: UiStyleId): void {
  if (typeof document === 'undefined') return;
  const spec = STYLE_FONT_HREFS[style];
  if (!spec) return;
  if (document.getElementById(spec.id)) return;
  const link = document.createElement('link');
  link.id = spec.id;
  link.rel = 'stylesheet';
  link.href = spec.href;
  document.head.appendChild(link);
}

export function syncUiStyleChrome(style: UiStyleId, isDark: boolean): void {
  if (typeof document === 'undefined') return;
  const canvasColor = getUiStyleCanvasColor(style, isDark);
  const root = document.documentElement;
  const body = document.body;
  root.style.backgroundColor = canvasColor;
  if (body) {
    body.style.backgroundColor = canvasColor;
  }
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.removeAttribute('media');
    meta.setAttribute('content', canvasColor);
  });
}

export function applyUiStyle(style: UiStyleId): void {
  const safeStyle: UiStyleId = isValidUiStyle(style) ? style : 'minimal';
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(UI_STYLE_STORAGE_KEY, safeStyle);
    } catch {
      // ignore storage quota failure
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-ui-style', safeStyle);
    ensureStyleFontLoaded(safeStyle);
    const isDark = document.documentElement.classList.contains('dark');
    syncUiStyleChrome(safeStyle, isDark);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hiyori_ui_style_changed', { detail: { style: safeStyle } }));
  }
}

export function initUiStyle(): UiStyleId {
  const style = getSavedUiStyle();
  applyUiStyle(style);
  return style;
}
