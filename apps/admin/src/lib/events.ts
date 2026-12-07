import { EVENT_STATUS_TEXT, formatIQD, groupThousands, type AppEvent, type EventStatus } from '@albuomar/shared';

export const STATUS_TONE: Record<EventStatus, 'ok' | 'warn' | 'muted' | 'accent' | 'bad'> = {
  draft: 'warn', published: 'accent', closed: 'ok', cancelled: 'muted',
};
export const eventStatusText = (s: EventStatus) => EVENT_STATUS_TEXT[s];

/** «على كل فرد ١٠٬٠٠٠ د.ع» أو «المجموع ٢٥٬٠٠٠٬٠٠٠ د.ع يُقسم (تقريب للأعلى لأقرب ١٬٠٠٠)» */
export function modeText(e: Pick<AppEvent, 'mode' | 'method' | 'amount' | 'step'>) {
  if (e.mode === 'per_person') return `على كل فرد ${formatIQD(e.amount)}`;
  return `المجموع ${formatIQD(e.amount)} يُقسم ${e.method === 'exact' ? 'بالضبط' : `مع التقريب للأعلى لأقرب ${groupThousands(e.step)}`}`;
}
