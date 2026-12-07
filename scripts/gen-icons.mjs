// يولّد صور أيقونات التطبيق من شعار brand/ (يحتاج Playwright): node scripts/gen-icons.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'apps/mobile/assets/images');
mkdirSync(out, { recursive: true });

const mark = (color, dot) => `
  <path d="M20 106V66Q20 28 60 12Q100 28 100 66V106" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M40 106V72Q40 46 60 36Q80 46 80 72V106" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <circle cx="60" cy="86" r="9" fill="${dot}"/>`;

// العلامة في وسط مربع ١٢٠، بمقياس يجعلها تشغل نسبة من الصورة
const svg = (size, { bg, color, dot, scale, radius = 0 }) => {
  const s = (size * scale) / 120;
  const off = (size - 120 * s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${bg ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${bg}"/>` : ''}
    <g transform="translate(${off} ${off - size * 0.01}) scale(${s})">${mark(color, dot)}</g></svg>`;
};

const jobs = [
  ['icon.png', 1024, { bg: '#0F4C3A', color: '#FFFFFF', dot: '#C9A24A', scale: 0.56 }],
  // أندرويد: المنطقة الآمنة ٦٦٪ من الوسط
  ['android-icon-foreground.png', 1024, { color: '#FFFFFF', dot: '#C9A24A', scale: 0.42 }],
  ['android-icon-monochrome.png', 1024, { color: '#FFFFFF', dot: '#FFFFFF', scale: 0.42 }],
  ['favicon.png', 96, { bg: '#0F4C3A', color: '#FFFFFF', dot: '#C9A24A', scale: 0.64, radius: 22 }],
  ['splash-icon.png', 512, { color: '#0F4C3A', dot: '#C9A24A', scale: 0.8 }],
  ['splash-blank.png', 64, {}],
  ['pwa-192.png', 192, { bg: '#0F4C3A', color: '#FFFFFF', dot: '#C9A24A', scale: 0.56 }],
  ['pwa-512.png', 512, { bg: '#0F4C3A', color: '#FFFFFF', dot: '#C9A24A', scale: 0.56 }],
  ['notification.png', 96, { color: '#FFFFFF', dot: '#FFFFFF', scale: 0.8 }],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, opts] of jobs) {
  const body = name === 'splash-blank.png' ? '' : svg(size, opts);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  await page.screenshot({ path: join(out, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  console.log('✓', name);
}
await browser.close();
