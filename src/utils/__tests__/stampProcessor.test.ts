import { describe, it, expect } from 'vitest';
import { applyStampPixelFilter } from '../stampProcessor';

describe('stampProcessor pixel filter', () => {
  it('knocks out warm yellowish notebook paper background to full transparency while preserving vermilion stamp ink', () => {
    // 10 pixels: 8 warm cream paper pixels RGB(230, 216, 188) + 2 vermilion ink pixels RGB(175, 42, 36)
    const pixels = new Uint8ClampedArray(10 * 4);
    for (let i = 0; i < 8; i++) {
      pixels[i * 4] = 230;
      pixels[i * 4 + 1] = 216;
      pixels[i * 4 + 2] = 188;
      pixels[i * 4 + 3] = 255;
    }
    for (let i = 8; i < 10; i++) {
      pixels[i * 4] = 175;
      pixels[i * 4 + 1] = 42;
      pixels[i * 4 + 2] = 36;
      pixels[i * 4 + 3] = 255;
    }

    applyStampPixelFilter(pixels, 'ink', 62, 45);

    // Paper background pixels must become completely transparent (alpha === 0)
    expect(pixels[3]).toBe(0);

    // Vermilion ink pixels must remain opaque, vividly red, and darkened for crisp archival contrast
    const inkR = pixels[8 * 4];
    const inkG = pixels[8 * 4 + 1];
    const inkB = pixels[8 * 4 + 2];
    const inkA = pixels[8 * 4 + 3];
    expect(inkA).toBe(255);
    expect(inkR).toBeGreaterThan(inkG + 80);
    expect(inkR).toBeGreaterThan(inkB + 80);
    expect(inkG).toBeLessThan(60);
  });

  it('preserves original pixels untouched in original mode when sliders are zero', () => {
    const pixels = new Uint8ClampedArray([220, 200, 175, 255, 60, 80, 120, 255]);
    const copy = new Uint8ClampedArray(pixels);
    applyStampPixelFilter(pixels, 'original', 0, 0);
    expect(Array.from(pixels)).toEqual(Array.from(copy));
  });
});
