// يجب أن يطابق packages/shared/src/supabase-backend.ts حرفياً.
// الدخول: البريد الاصطناعي <07XXXXXXXXX>@albuomar.local وكلمة السر = بادئة ثابتة + الرمز (٦ أرقام).
// البادئة تتجاوز حد الطول الأدنى وفحص «كلمات السر المسرّبة» في Supabase Auth (لا تضيف أماناً، والأمان من حدّ المحاولات).
export const phoneToEmail = (phone: string) => `${phone}@albuomar.local`;
export const pinToPassword = (pin: string) => `albuomar-pin:${pin}`;

/** نفس pinProblem في packages/shared/src/model.ts */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return 'الرمز ٦ أرقام';
  if (/^(\d)\1{5}$/.test(pin)) return 'رمز سهل التخمين (أرقام متكررة)';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'رمز سهل التخمين (أرقام متسلسلة)';
  return null;
}

/** رمز عشوائي آمن (crypto) ليس سهل التخمين */
export function randomPin(): string {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 900000;
    const pin = String(100000 + n);
    if (!pinProblem(pin)) return pin;
  }
}

/** نفس normalizePhone في model.ts */
export function normalizePhone(input: string): string | null {
  const d = input.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[^\d+]/g, '');
  let n = d;
  if (n.startsWith('+964')) n = '0' + n.slice(4);
  else if (n.startsWith('00964')) n = '0' + n.slice(5);
  else if (n.startsWith('964')) n = '0' + n.slice(3);
  else if (n.startsWith('7') && n.length === 10) n = '0' + n;
  return /^07[3-9]\d{8}$/.test(n) ? n : null;
}
