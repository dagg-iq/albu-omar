import { formatIQD, STATUS_TEXT, type AppEvent, type DueStatus, type EventProgress, type MyDueLine } from '@albuomar/shared';
import { router } from 'expo-router';
import { View } from 'react-native';
import { arDigits } from '@albuomar/shared';
import { useTheme } from '@/lib/theme';
import { deadlineText } from '@/lib/util';
import { Icon, type IconName } from './icon';
import { Card, ProgressBar, Row, T } from './ui';

/** شريحة حالة الدفع: واصل / جزئي / لم يدفع / معفى */
export function StatusChip({ status, small }: { status: DueStatus; small?: boolean }) {
  const { status: s } = useTheme();
  const p = s[status];
  return (
    <View style={{ backgroundColor: p.bg, borderRadius: 99, paddingHorizontal: small ? 8 : 10, height: small ? 24 : 28, justifyContent: 'center' }}>
      <T size={small ? 11 : 12} weight="bold" color={p.ink} style={{ lineHeight: small ? 18 : 20 }}>{STATUS_TEXT[status]}</T>
    </View>
  );
}

/** المبلغ بخط العناوين: «٢٥٬٠٠٠» كبير و«د.ع» صغير */
export function Money({ amount, size = 28, color, suffix = true }: { amount: number; size?: number; color?: string; suffix?: boolean }) {
  const { c } = useTheme();
  const text = formatIQD(amount).replace(' د.ع', '');
  return (
    <Row gap={6} style={{ alignItems: 'baseline' }}>
      <T display size={size} color={color ?? c.ink}>{text}</T>
      {suffix ? <T size={Math.max(12, Math.round(size * 0.42))} weight="bold" color={color ?? c.ink2}>د.ع</T> : null}
    </Row>
  );
}

/** بطاقة مناسبة جارية: العنوان، الموعد، حالتي، والمتبقي عليّ، ونسبة الجمع العامة (بلا أسماء) */
export function EventCard({ line, event, progress }: { line?: MyDueLine; event: AppEvent; progress?: EventProgress }) {
  const { c, status } = useTheme();
  const dl = event.deadline && event.status === 'published' ? deadlineText(event.deadline) : null;
  return (
    <Card onPress={() => router.push(`/event/${event.id}`)} style={{ gap: 12 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="bold" size={17} lines={2}>{event.title}</T>
          {dl ? (
            <Row gap={4}>
              <Icon name="clock" size={14} color={dl.late ? status.unpaid.ink : dl.soon ? status.partial.ink : c.ink3} />
              <T size={12} weight="medium" color={dl.late ? status.unpaid.ink : dl.soon ? status.partial.ink : c.ink2}>{dl.text}</T>
            </Row>
          ) : event.status === 'closed' ? <T dim size={12}>مغلقة</T> : null}
        </View>
        {line ? <StatusChip status={line.status} /> : null}
      </Row>
      {line && line.status !== 'exempt' ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T dim size={12}>{line.remaining ? 'المتبقي عليك' : 'حصتك'}</T>
            <Money amount={line.remaining || line.due} size={22} color={line.remaining ? c.ink : status.paid.ink} />
          </View>
          {line.paid && line.remaining ? (
            <View style={{ alignItems: 'flex-end' }}>
              <T dim size={12}>دفعت</T>
              <T weight="bold" size={15}>{formatIQD(line.paid)}</T>
            </View>
          ) : null}
        </Row>
      ) : line?.status === 'exempt' ? <T dim size={13}>{line.exemptReason ?? 'أنت معفى من هذه المناسبة'}</T> : null}
      {progress ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={progress.percent / 100} height={6} />
          <Row style={{ justifyContent: 'space-between' }}>
            <T dim size={12}>جُمع <T size={12} weight="bold" color={c.accent}>{arDigits(progress.percent)}٪</T></T>
            <T dim size={12}>{arDigits(progress.paidCount)} من {arDigits(progress.members)} أكملوا</T>
          </Row>
        </View>
      ) : null}
    </Card>
  );
}

/** صف معلومة صغير: أيقونة + نص */
export function InfoRow({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  const { c } = useTheme();
  return (
    <Row style={{ paddingVertical: 6 }}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={17} color={c.accent} />
      </View>
      <T dim size={14} style={{ width: 92 }}>{label}</T>
      <T weight="bold" size={14} style={{ flex: 1 }}>{value}</T>
    </Row>
  );
}

/** مستطيل رقم في الإحصاءات */
export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }) {
  const { c, status } = useTheme();
  const color = tone === 'good' ? status.paid.ink : tone === 'warn' ? status.partial.ink : tone === 'bad' ? status.unpaid.ink : c.ink;
  return (
    <View style={{ flex: 1, backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: c.line, padding: 12, gap: 2 }}>
      <T dim size={12}>{label}</T>
      <T display size={20} color={color} lines={1}>{value}</T>
    </View>
  );
}
