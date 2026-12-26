/**
 * Accessibility Utility: Typography & Display Scaling Engine
 * Supports 4 text scale tiers aligned strictly with src/index.css:
 * - normal (100%): Standard layout
 * - comfortable (115%): Slightly enlarged for comfortable reading
 * - senior (130%): Large text with enhanced contrast
 * - presbyopia (150%): Extra-large presbyopia-friendly text, high contrast, generous spacing
 */

export type AccessibilityScale = 'normal' | 'comfortable' | 'senior' | 'presbyopia';

export interface AccessibilityOption {
  id: AccessibilityScale;
  label: string;
  labelEn: string;
  badge: string;
  description: string;
  descriptionEn: string;
  multiplier: number;
}

export const ACCESSIBILITY_OPTIONS: AccessibilityOption[] = [
  {
    id: 'normal',
    label: '標準',
    labelEn: 'Standard',
    badge: '100%',
    description: '預設大小',
    descriptionEn: 'Default size',
    multiplier: 1.0,
  },
  {
    id: 'comfortable',
    label: '放大',
    labelEn: 'Large',
    badge: '115%',
    description: '字體略大',
    descriptionEn: 'Slightly larger text',
    multiplier: 1.15,
  },
  {
    id: 'senior',
    label: '特大',
    labelEn: 'XL',
    badge: '130%',
    description: '大字體與高對比',
    descriptionEn: 'Large text & high contrast',
    multiplier: 1.3,
  },
  {
    id: 'presbyopia',
    label: '超大',
    labelEn: 'XXL',
    badge: '150%',
    description: '最大字體與高對比',
    descriptionEn: 'Maximum legibility & contrast',
    multiplier: 1.5,
  },
];

const STORAGE_KEY = 'hiyori_accessibility_scale_v1';

export function getSavedAccessibilityScale(): AccessibilityScale {
  if (typeof window === 'undefined') return 'normal';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (
      saved === 'normal' ||
      saved === 'comfortable' ||
      saved === 'senior' ||
      saved === 'presbyopia'
    ) {
      return saved;
    }
  } catch (e) {
    console.warn('Failed to read accessibility scale:', e);
  }
  return 'normal';
}

export function applyAccessibilityScale(scale: AccessibilityScale): void {
  if (typeof document === 'undefined') return;

  try {
    localStorage.setItem(STORAGE_KEY, scale);
  } catch (e) {
    console.warn('Failed to save accessibility scale:', e);
  }

  document.documentElement.setAttribute('data-text-scale', scale);

  const option = ACCESSIBILITY_OPTIONS.find((o) => o.id === scale) || ACCESSIBILITY_OPTIONS[0];
  document.documentElement.style.setProperty('--app-font-multiplier', String(option.multiplier));

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('accessibility_scale_changed', { detail: { scale } })
    );
  }
}

export function initAccessibilityScale(): AccessibilityScale {
  const scale = getSavedAccessibilityScale();
  applyAccessibilityScale(scale);
  return scale;
}
