import { describe, expect, it } from 'vitest';
import { contrastRatio, palette, statusColors } from './theme';

describe('تباين الألوان (WCAG AA ≥ ٤٫٥ للنص)', () => {
  for (const mode of ['light', 'dark'] as const) {
    const c = palette[mode];
    it(mode, () => {
      expect(contrastRatio(c.ink, c.bg)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.ink, c.card)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.ink2, c.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.accent, c.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.accentInk, c.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.gold, c.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.heroInk, c.heroBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.heroInk2, c.heroBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.softInk, c.soft)).toBeGreaterThanOrEqual(4.5);
      for (const s of Object.values(statusColors[mode])) expect(contrastRatio(s.ink, s.bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
