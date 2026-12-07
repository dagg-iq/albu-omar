// قراءة صورة الهوية (قبل إنشاء الحساب — بلا جلسة، بمفتاح anon فقط).
// الطلب:  POST {image: "data:image/jpeg;base64,…"}
// الرد:   {isIdCard, card: {first, father, grandfather, surname?} | null, faceBox: {x,y,w,h} | null, readToken: uuid | null}
// - بلا السر GEMINI_API_KEY: {isIdCard: true, card: null, faceBox: null, readToken: null} ← التسجيل يذهب لمراجعة المسؤول.
// - القراءة تُحفظ في الخادم (private.id_reads) ويعود «رمز قراءة» يرسله التطبيق مع register_profile؛
//   القرار الآلي يعتمد على المحفوظ هنا لا على ما يرسله التطبيق. لا يُحفظ ولا يُعاد الرقم الوطني أبداً، ولا تُحفظ الصورة.
// - حدّ الطلبات: ١٠ كل ١٠ دقائق لكل عنوان IP، و٥٠٠ يومياً للكل (يحمي حصة Gemini).
import { clientIp, handler, HttpError, json } from '../_shared/cors.ts';
import { decodeImage, readWithGemini } from '../_shared/id-card.ts';
import { admin } from '../_shared/supabase.ts';

async function allowed(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await admin.rpc('hit_rate_limit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
  if (error) {
    console.error('rate limit', error.message);
    return true; // عطل الحدّ لا يمنع التسجيل
  }
  return data === true;
}

Deno.serve(handler(async (req) => {
  const body = await req.json().catch(() => null) as { image?: unknown } | null;
  const jpeg = decodeImage(body?.image);
  if (!jpeg) throw new HttpError(400, 'الصورة غير صالحة (JPEG حتى ٤ ميغا)', 'invalid');

  const key = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!key) return json({ isIdCard: true, card: null, faceBox: null, readToken: null });

  if (!(await allowed(`id-read:${clientIp(req)}`, 10, 600)) || !(await allowed('id-read:*', 500, 86400))) {
    throw new HttpError(429, 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.', 'invalid');
  }

  let read;
  try {
    read = await readWithGemini(jpeg, key);
  } catch (e) {
    console.error('id-read', e);
    // تعذّرت القراءة: لا نوقف التسجيل — يراجع المسؤول الصورة بنفسه
    return json({ isIdCard: true, card: null, faceBox: null, readToken: null });
  }
  let readToken: string | null = null;
  if (read.isIdCard && read.card) {
    const { data, error } = await admin.rpc('save_id_read', { p_card: read.card });
    if (error) console.error('save_id_read', error.message);
    else readToken = data as string;
  }
  return json({ ...read, readToken });
}));
