/** ألوان هوية «المَضيف» — المصدر: system/05-brand.md (نسب التباين مفحوصة، انظر theme.test.ts) */
export const palette = {
  light: {
    bg: '#F6F3EC', // ورق دافئ
    card: '#FFFFFF',
    ink: '#141210',
    ink2: '#5E5A52',
    ink3: '#8C877C',
    line: '#E6E0D3',
    accent: '#0F4C3A', // أخضر المضيف
    accentInk: '#FFFFFF',
    soft: '#E7F0EC',
    softInk: '#0B3A2C',
    gold: '#8A6418', // ذهبي غامق للنص على الفاتح
    goldBright: '#C9A24A', // للشعار والزخرفة فقط
    heroBg: '#0F4C3A',
    heroInk: '#FFFFFF',
    heroInk2: '#E9C46A',
    bubbleMine: '#0F4C3A',
    bubbleMineInk: '#FFFFFF',
    bubbleOther: '#FFFFFF',
  },
  dark: {
    bg: '#0E0E0C',
    card: '#181816',
    ink: '#F3F0E8',
    ink2: '#A7A196',
    ink3: '#6F6A60',
    line: '#2A2925',
    accent: '#5FC9A0',
    accentInk: '#0E0E0C',
    soft: '#13261F',
    softInk: '#BFE8D7',
    gold: '#D9B45C',
    goldBright: '#D9B45C',
    heroBg: '#0F4C3A',
    heroInk: '#FFFFFF',
    heroInk2: '#E9C46A',
    bubbleMine: '#0F4C3A',
    bubbleMineInk: '#FFFFFF',
    bubbleOther: '#181816',
  },
} as const;

export type ThemeColors = { [K in keyof typeof palette.light]: string };

/** ألوان حالات الدفع فقط (شريحة: خلفية + نص) */
export const statusColors = {
  light: {
    paid: { bg: '#E3F2EA', ink: '#1E6B47' },
    partial: { bg: '#FBEFDF', ink: '#8A4700' },
    unpaid: { bg: '#FBE6E4', ink: '#A82620' },
    exempt: { bg: '#EFEDE6', ink: '#5E5A52' },
  },
  dark: {
    paid: { bg: '#123327', ink: '#6FD3A8' },
    partial: { bg: '#3A2A12', ink: '#F2B66B' },
    unpaid: { bg: '#3A1715', ink: '#F59A93' },
    exempt: { bg: '#232320', ink: '#A7A196' },
  },
} as const;

export const radius = { sm: 12, md: 16, lg: 22, xl: 28, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

/** نسبة التباين حسب WCAG 2 */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const h = hex.replace('#', '');
    const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
