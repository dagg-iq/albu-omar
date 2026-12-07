// قراءة الهوية الوطنية العراقية بـ Gemini Vision + تحقق صارم من الناتج.
// القاعدة: لا يخرج من هنا إلا الاسم والأب والجد واللقب (حروف عربية فقط) ومربع الوجه — أبداً الرقم الوطني
// ولا أي حقل آخر، حتى لو أعاده النموذج. الدوال النقية (parseCardResponse، jpegSize) مختبرة في id-card_test.ts.

export interface IdCardFields { first: string; father: string; grandfather: string; surname?: string }
export interface FaceBox { x: number; y: number; w: number; h: number }
export interface IdRead { isIdCard: boolean; card: IdCardFields | null; faceBox: FaceBox | null }

/** أبعاد صورة JPEG من ترويسة SOF (بلا مكتبات) */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    // SOF0..SOF15 عدا DHT(C4) وJPG(C8) وDAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (b[i + 5]! << 8) | b[i + 6]!;
      const width = (b[i + 7]! << 8) | b[i + 8]!;
      return width && height ? { width, height } : null;
    }
    i += 2 + len;
  }
  return null;
}

/** اسم عربي فقط: يُحذف كل ما ليس حرفاً عربياً أو حركة أو مسافة (الأرقام خصوصاً)، وحد أقصى ٤٠ حرفاً */
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[^ء-يً-ْٱ-ۓ\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return s && s.length <= 40 ? s : null;
}

/**
 * يتحقق من ناتج النموذج: {is_id_card, first, father, grandfather, surname, face_box:[ymin,xmin,ymax,xmax] (٠–١٠٠٠)}
 * ويحوّل مربع الوجه إلى بكسلات الصورة المرسلة. أي شيء غير متوقع ← null.
 */
export function parseCardResponse(raw: unknown, size: { width: number; height: number } | null): IdRead {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!o || o.is_id_card !== true) return { isIdCard: false, card: null, faceBox: null };
  const first = cleanName(o.first);
  const father = cleanName(o.father);
  const grandfather = cleanName(o.grandfather);
  const surname = cleanName(o.surname);
  const card = first && father && grandfather ? { first, father, grandfather, ...(surname ? { surname } : {}) } : null;
  let faceBox: FaceBox | null = null;
  const fb = o.face_box;
  if (size && Array.isArray(fb) && fb.length === 4 && fb.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1000)) {
    const [ymin, xmin, ymax, xmax] = fb as [number, number, number, number];
    if (ymax > ymin && xmax > xmin) {
      const x = Math.round((xmin / 1000) * size.width);
      const y = Math.round((ymin / 1000) * size.height);
      faceBox = { x, y, w: Math.round((xmax / 1000) * size.width) - x, h: Math.round((ymax / 1000) * size.height) - y };
    }
  }
  return { isIdCard: true, card, faceBox };
}

const PROMPT = `أنت تقرأ صورة الوجه الأمامي للبطاقة الوطنية العراقية الموحدة.
أعد JSON فقط بهذه الحقول:
- is_id_card: true إن كانت الصورة فعلاً الوجه الأمامي لبطاقة وطنية عراقية، وإلا false.
- first: الاسم، father: اسم الأب، grandfather: اسم الجد، surname: اللقب — كما هي مكتوبة بالعربية على البطاقة، بلا ألقاب إضافية.
- face_box: مربع صورة الوجه المطبوعة على البطاقة [ymin, xmin, ymax, xmax] بمقياس ٠–١٠٠٠.
ممنوع منعاً باتاً قراءة أو إعادة الرقم الوطني أو أي رقم أو تاريخ أو حقل آخر. إن لم تستطع قراءة حقل اتركه نصاً فارغاً.`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    is_id_card: { type: 'BOOLEAN' },
    first: { type: 'STRING' },
    father: { type: 'STRING' },
    grandfather: { type: 'STRING' },
    surname: { type: 'STRING' },
    face_box: { type: 'ARRAY', items: { type: 'NUMBER' } },
  },
  required: ['is_id_card', 'first', 'father', 'grandfather'],
};

/** النموذج الافتراضي: اسم Google الثابت لأحدث Flash — لا يتوقف حين تُسحب نسخة قديمة (سُحب gemini-2.5-flash في ١ ديسمبر ٢٠٢٦) */
export const DEFAULT_MODEL = 'gemini-flash-latest';

/** نص الرد ← JSON (يتحمل غلاف ```json إن أعاده النموذج) */
export function parseModelJson(text: string | undefined): unknown {
  if (!text) return null;
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

/** النماذج بالترتيب: المضبوط في GEMINI_MODEL ثم الاسم الثابت احتياطاً */
export function modelChain(configured: string | undefined): string[] {
  const first = configured?.trim();
  return [...new Set([first || DEFAULT_MODEL, DEFAULT_MODEL])];
}

class ModelGone extends Error {}

async function callGemini(model: string, b64: string, key: string): Promise<unknown> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: b64 } }, { text: PROMPT }] }],
      // بلا إعداد «تفكير»: حقوله تختلف بين أجيال النماذج (thinkingBudget/thinkingLevel) وقد تُرفض.
      // التفكير يُحسب من حد الإخراج، فالحد واسع حتى لا ينقطع JSON.
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 8192 },
    }),
    signal: AbortSignal.timeout(40_000),
  });
  if (res.status === 404) throw new ModelGone(`Gemini ${model} غير متاح`);
  if (!res.ok) throw new Error(`Gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const out = await res.json();
  const text: string | undefined = out?.candidates?.[0]?.content?.parts
    ?.filter((p: { text?: string; thought?: boolean }) => typeof p.text === 'string' && !p.thought)
    .map((p: { text: string }) => p.text)
    .join('');
  return parseModelJson(text);
}

/** يستدعي Gemini (المفتاح من السر GEMINI_API_KEY، والنموذج من GEMINI_MODEL أو الافتراضي) */
export async function readWithGemini(jpeg: Uint8Array, key: string): Promise<IdRead> {
  let bin = '';
  for (let i = 0; i < jpeg.length; i += 0x8000) bin += String.fromCharCode(...jpeg.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  let lastError: unknown = null;
  for (const model of modelChain(Deno.env.get('GEMINI_MODEL'))) {
    try {
      return parseCardResponse(await callGemini(model, b64, key), jpegSize(jpeg));
    } catch (e) {
      lastError = e;
      if (!(e instanceof ModelGone)) break; // خطأ آخر (مفتاح، حصة، مهلة): لا داعي لتجربة نموذج آخر
      console.error(String(e));
    }
  }
  throw lastError;
}

/** data URL أو base64 خام ← بايتات JPEG (أو null) */
export function decodeImage(input: unknown, maxBytes = 4 * 1024 * 1024): Uint8Array | null {
  if (typeof input !== 'string' || !input) return null;
  const b64 = input.startsWith('data:') ? input.slice(input.indexOf(',') + 1) : input;
  if (b64.length > Math.ceil((maxBytes * 4) / 3) + 4) return null;
  try {
    const bin = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out[0] === 0xff && out[1] === 0xd8 ? out : null;
  } catch {
    return null;
  }
}
