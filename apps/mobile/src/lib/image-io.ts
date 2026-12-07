import type { Img } from '@albuomar/shared';
import { Platform } from 'react-native';

/**
 * تحويل الصور بين ملف/رابط ومصفوفة RGBA (لتحليل الإطار وقص الهوية وتحسينها).
 * الويب: canvas. الهاتف: ImageManipulator لتصغير الصورة وحفظها JPEG ← jpeg-js للفك،
 * وللترميز نكتب BMP في الذاكرة المؤقتة ثم يحوّلها ImageManipulator إلى JPEG (jpeg-js يحتاج Buffer عند الترميز).
 */

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** يقرأ صورة مصغّرة إلى عرض maxW (أو أقل) */
export async function decodeImage(uri: string, maxW: number): Promise<Img> {
  if (Platform.OS === 'web') return decodeWeb(uri, maxW);
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize({ width: maxW });
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ base64: true, format: SaveFormat.JPEG, compress: 0.9 });
  const jpeg = await import('jpeg-js');
  const raw = jpeg.decode(b64ToBytes(saved.base64!), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
  return { width: raw.width, height: raw.height, data: new Uint8ClampedArray(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength) };
}

function decodeWeb(uri: string, maxW: number): Promise<Img> {
  return new Promise((resolve, reject) => {
    const im = new (globalThis as unknown as { Image: typeof Image }).Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      const s = Math.min(1, maxW / im.naturalWidth);
      const w = Math.max(1, Math.round(im.naturalWidth * s));
      const h = Math.max(1, Math.round(im.naturalHeight * s));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(im, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h);
      resolve({ width: w, height: h, data: d.data });
    };
    im.onerror = () => reject(new Error('تعذّر فتح الصورة'));
    im.src = uri;
  });
}

/** BMP ٢٤ بت (أسفل ← أعلى): أبسط صيغة تقرؤها أنظمة الهاتف بلا مكتبات */
export function toBmp(img: Img): Uint8Array {
  const { width: w, height: h, data } = img;
  const row = Math.ceil((w * 3) / 4) * 4;
  const size = 54 + row * h;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, row * h, true);
  for (let y = 0; y < h; y++) {
    let o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      out[o++] = data[i + 2]!;
      out[o++] = data[i + 1]!;
      out[o++] = data[i]!;
    }
  }
  return out;
}

let seq = 0;
/** يرمّز RGBA إلى data URL بصيغة JPEG */
export async function encodeJpeg(img: Img, quality = 0.88): Promise<string> {
  if (Platform.OS === 'web') {
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d')!;
    g.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    return cv.toDataURL('image/jpeg', quality);
  }
  const { File, Paths } = await import('expo-file-system');
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const f = new File(Paths.cache, `albuomar-${Date.now()}-${seq++}.bmp`);
  f.create({ overwrite: true });
  f.write(toBmp(img));
  try {
    const ref = await ImageManipulator.manipulate(f.uri).renderAsync();
    const saved = await ref.saveAsync({ base64: true, format: SaveFormat.JPEG, compress: quality });
    return `data:image/jpeg;base64,${saved.base64}`;
  } finally {
    try { f.delete(); } catch { /* ملف مؤقت */ }
  }
}
