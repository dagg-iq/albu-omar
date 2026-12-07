import { arDigits, formatDate, formatIQD, groupThousands } from '@albuomar/shared';

/** «١٢ آذار ٢٠٢٦» من نص ISO */
export const fmtDate = (iso: string | null | undefined) => (iso ? formatDate(new Date(iso)) : '—');

/** «١٤:٠٥» */
export function fmtTime(iso: string) {
  const d = new Date(iso);
  return arDigits(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
}

/** «١٢ آذار ٢٠٢٦، ١٤:٠٥» */
export const fmtDateTime = (iso: string | null | undefined) => (iso ? `${fmtDate(iso)}، ${fmtTime(iso)}` : '—');

/** «اليوم ١٤:٠٥» / «أمس» / «منذ ٣ أيام» / تاريخ */
export function fmtAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '—';
  const d = new Date(iso);
  const days = Math.floor((startOfDay(now) - startOfDay(d.getTime())) / 86_400_000);
  if (days <= 0) return `اليوم ${fmtTime(iso)}`;
  if (days === 1) return `أمس ${fmtTime(iso)}`;
  if (days === 2) return 'منذ يومين';
  if (days <= 10) return `منذ ${arDigits(days)} أيام`;
  return fmtDate(iso);
}
function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** الأيام الباقية حتى الموعد (سالب = فات) */
export function daysUntil(iso: string, now = Date.now()) {
  return Math.round((startOfDay(new Date(iso).getTime()) - startOfDay(now)) / 86_400_000);
}

export function deadlineText(iso: string | null) {
  if (!iso) return 'بلا موعد';
  const d = daysUntil(iso);
  if (d < 0) return `فات الموعد (${fmtDate(iso)})`;
  if (d === 0) return 'آخر موعد اليوم';
  if (d === 1) return 'آخر موعد غداً';
  return `باقي ${arDigits(d)} يوماً — ${fmtDate(iso)}`;
}

export const money = formatIQD;
export const num = (n: number) => groupThousands(n);
export const pct = (n: number) => `${arDigits(n)}٪`;

/** تاريخ ISO ← قيمة حقل date (YYYY-MM-DD) بالتوقيت المحلي */
export function toDateInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** حقل date ← ISO (نهاية ذلك اليوم: الموعد يشمل اليوم كله) */
export function fromDateInput(v: string) {
  return v ? new Date(`${v}T23:59:00`).toISOString() : null;
}
/** ISO ← قيمة حقل datetime-local */
export function toDateTimeInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${toDateInput(iso)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export const fromDateTimeInput = (v: string) => (v ? new Date(v).toISOString() : null);
