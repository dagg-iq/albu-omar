import { amountInWords, arDigits, formatIQD, PAYMENT_METHOD_TEXT, type PaymentRow } from '@albuomar/shared';
import { fullDate, clock } from './util';

/** الوصل بصيغة HTML (للطباعة ومشاركة PDF) — نفس تصميم الشاشة */
export function receiptHtml(p: PaymentRow, o: { member: string; event: string; receiver: string }) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>
  body{font-family:'Thmanyah Sans',Tahoma,sans-serif;background:#fff;color:#141210;margin:0;padding:32px}
  .r{max-width:520px;margin:auto;border:2px solid #0F4C3A;border-radius:20px;padding:28px}
  h1{margin:0;font-size:26px;color:#0F4C3A}.sub{color:#5E5A52;font-size:13px}
  .amt{font-size:40px;font-weight:900;margin:18px 0 4px}.words{color:#5E5A52;font-size:14px}
  table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:8px 0;border-top:1px solid #E6E0D3;font-size:14px}td:first-child{color:#5E5A52;width:34%}
  .void{color:#A82620;font-weight:900;font-size:20px;border:2px solid #A82620;border-radius:10px;padding:6px 12px;display:inline-block;margin-top:12px}
  .foot{margin-top:18px;font-size:11px;color:#8C877C;text-align:center}
  </style></head><body><div class="r">
  <h1>البو عمر — وصل استلام</h1><div class="sub">رقم الوصل <bdi>${arDigits(p.receiptNo)}</bdi> · ${fullDate(p.createdAt)} · ${clock(p.createdAt)}</div>
  ${p.reversesId ? '<div class="void">قيد إلغاء لوصل سابق</div>' : ''}
  <div class="amt"><bdi>${formatIQD(p.amount)}</bdi></div><div class="words">${amountInWords(p.amount)}</div>
  <table><tr><td>استلمنا من</td><td>${esc(o.member)}</td></tr><tr><td>عن</td><td>${esc(o.event)}</td></tr>
  <tr><td>طريقة الدفع</td><td>${PAYMENT_METHOD_TEXT[p.method]}</td></tr><tr><td>المستلم</td><td>${esc(o.receiver)}</td></tr>
  ${p.note ? `<tr><td>ملاحظة</td><td>${esc(p.note)}</td></tr>` : ''}</table>
  <div class="foot">وصل رقمي صادر من تطبيق البو عمر — لا يُعدّل ولا يُحذف؛ أي تصحيح يكون بقيد إلغاء ظاهر.</div>
  </div></body></html>`;
}
