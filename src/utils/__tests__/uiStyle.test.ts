import { describe, it, expect } from 'vitest';
import {
  getUiStyleCanvasColor,
  getUiStyleOption,
  isValidUiStyle,
  UI_STYLE_OPTIONS,
} from '../uiStyle';

describe('uiStyle engine', () => {
  it('exposes 4 distinct UI styles with valid hex light/dark palettes', () => {
    expect(UI_STYLE_OPTIONS.map((o) => o.id)).toEqual(['minimal', 'kawaii', 'pastel', 'zine']);
    for (const opt of UI_STYLE_OPTIONS) {
      expect(opt.lightCanvas).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(opt.darkCanvas).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(opt.lightAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(opt.darkAccent).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it('validates style ids strictly and resolves matching light/dark canvas colors', () => {
    expect(isValidUiStyle('kawaii')).toBe(true);
    expect(isValidUiStyle('pastel')).toBe(true);
    expect(isValidUiStyle('zine')).toBe(true);
    expect(isValidUiStyle('minimal')).toBe(true);
    expect(isValidUiStyle('invalid-theme')).toBe(false);
    expect(isValidUiStyle(null)).toBe(false);

    expect(getUiStyleCanvasColor('kawaii', false)).toBe('#FAF3E5');
    expect(getUiStyleCanvasColor('kawaii', true)).toBe('#1C1613');
    expect(getUiStyleCanvasColor('zine', false)).toBe('#F4EFE4');
    expect(getUiStyleOption('pastel').labelZh).toBe('棉花糖粉彩');
  });
});
