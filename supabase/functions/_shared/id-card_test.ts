// deno test supabase/functions/_shared/id-card_test.ts
import { cleanName, decodeImage, DEFAULT_MODEL, jpegSize, modelChain, parseCardResponse, parseModelJson } from './id-card.ts';

function assertEquals(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
}

// أصغر JPEG: SOI + APP0 قصير + SOF0 بأبعاد ٦٤٠×٤٠٠
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x90, 0x02, 0x80, 0x03, 0, 0, 0, 0, 0, 0]);

Deno.test('jpegSize', () => {
  assertEquals(jpegSize(jpeg), { width: 640, height: 400 });
  assertEquals(jpegSize(new Uint8Array([1, 2, 3])), null);
});

Deno.test('الأسماء: حروف عربية فقط — الأرقام تُحذف', () => {
  assertEquals(cleanName('  محمد  '), 'محمد');
  assertEquals(cleanName('199012345678'), null);
  assertEquals(cleanName('علي 1234'), 'علي');
  assertEquals(cleanName(42), null);
});

Deno.test('لا يخرج إلا الحقول المسموحة', () => {
  const r = parseCardResponse({ is_id_card: true, first: 'سعدي', father: 'مهدي', grandfather: 'صالح', surname: 'البو عمر', national_id: '199912345', face_box: [100, 50, 600, 300] }, { width: 1000, height: 500 });
  assertEquals(r, { isIdCard: true, card: { first: 'سعدي', father: 'مهدي', grandfather: 'صالح', surname: 'البو عمر' }, faceBox: { x: 50, y: 50, w: 250, h: 250 } });
  assertEquals(JSON.stringify(r).includes('1999'), false);
});

Deno.test('ليست هوية / ناقصة / مربع غير صالح', () => {
  assertEquals(parseCardResponse({ is_id_card: false, first: 'x' }, null), { isIdCard: false, card: null, faceBox: null });
  assertEquals(parseCardResponse('nope', null), { isIdCard: false, card: null, faceBox: null });
  assertEquals(parseCardResponse({ is_id_card: true, first: 'علي', father: '', grandfather: 'حسن', face_box: [5, 5, 1, 1] }, { width: 10, height: 10 }), { isIdCard: true, card: null, faceBox: null });
});

Deno.test('decodeImage', () => {
  const b64 = btoa(String.fromCharCode(...jpeg));
  assertEquals(decodeImage(`data:image/jpeg;base64,${b64}`)?.length, jpeg.length);
  assertEquals(decodeImage(btoa('not a jpeg')), null);
  assertEquals(decodeImage(123), null);
});

Deno.test('رد النموذج: JSON خام أو داخل ```json، وغير ذلك null', () => {
  assertEquals(parseModelJson('{"is_id_card":true}'), { is_id_card: true });
  assertEquals(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  assertEquals(parseModelJson('ليس JSON'), null);
  assertEquals(parseModelJson(undefined), null);
});

Deno.test('النماذج: المضبوط أولاً ثم الاسم الثابت احتياطاً', () => {
  assertEquals(modelChain(undefined), [DEFAULT_MODEL]);
  assertEquals(modelChain('  '), [DEFAULT_MODEL]);
  assertEquals(modelChain('gemini-x-flash'), ['gemini-x-flash', DEFAULT_MODEL]);
  assertEquals(modelChain(DEFAULT_MODEL), [DEFAULT_MODEL]);
});
