import { arDigits, canCollect, formatIQD, isStaff, parseAmount, ROLE_TEXT, type PaymentClaim } from '@albuomar/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { InfoRow, Money, StatusChip } from '@/components/domain';
import { Icon } from '@/components/icon';
import { Sheet } from '@/components/sheet';
import { Button, Card, Chip, Empty, Field, Header, Loading, ProgressBar, Row, Screen, SectionTitle, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useDirectory, useEvents, useMyDues, useProgress } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useLoad } from '@/lib/use-load';
import { dayMonth, deadlineText, errorText, fullDate } from '@/lib/util';

export default function EventScreen() {
  const { id, claim } = useLocalSearchParams<{ id: string; claim?: string }>();
  const { c, status } = useTheme();
  const me = useMe();
  const events = useEvents();
  const dues = useMyDues();
  const progress = useProgress();
  const claims = useLoad(() => api().listClaims(), [], { topics: ['claims'] });
  const pays = useLoad(() => api().myPayments(), [], { topics: ['payments'] });
  const [claimOpen, setClaimOpen] = useState(false);
  useEffect(() => { if (claim) setClaimOpen(true); }, [claim]);

  const event = events.data?.find((e) => e.id === id);
  if (events.loading || dues.loading) return <Screen><Header /><Loading /></Screen>;
  if (!event) return <Screen><Header /><Empty icon="info" title="المناسبة غير موجودة" /></Screen>;
  const line = dues.data?.lines.find((l) => l.event.id === id);
  const pr = progress.data?.find((p) => p.eventId === id);
  const myClaim = claims.data?.find((x) => x.eventId === id && x.memberId === me.member?.id && x.status === 'pending');
  const myPays = (pays.data ?? []).filter((p) => p.eventId === id);
  const dl = event.deadline ? deadlineText(event.deadline) : null;

  return (
    <Screen>
      <Header title={event.title} subtitle={event.publishedAt ? `نُشرت ${fullDate(event.publishedAt)}` : undefined} />
      {event.status !== 'published' ? (
        <Card tone="soft"><T size={14} color={c.softInk}>{event.status === 'closed' ? 'هذه المناسبة مغلقة.' : event.status === 'cancelled' ? 'أُلغيت هذه المناسبة.' : 'مسودة لم تُنشر.'}</T></Card>
      ) : null}

      {line ? (
        <Card tone="hero" style={{ gap: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T size={14} weight="medium" color={c.heroInk2}>{line.status === 'exempt' ? 'حصتك' : line.remaining ? 'المتبقي عليك' : 'حصتك واصلة'}</T>
            <StatusChip status={line.status} />
          </Row>
          {line.status === 'exempt' ? (
            <T display size={28} color={c.heroInk}>معفى</T>
          ) : <Money amount={line.remaining || line.due} size={40} color={c.heroInk} />}
          <Row gap={18} style={{ flexWrap: 'wrap' }}>
            <T size={13} color={c.heroInk}>الحصة: {formatIQD(line.due)}</T>
            {line.paid ? <T size={13} color={c.heroInk}>دفعت: {formatIQD(line.paid)}</T> : null}
          </Row>
          {line.exemptReason || line.weight !== 1 ? (
            <T size={13} color={c.heroInk2}>
              {line.exemptReason ?? ''}{line.weight !== 1 && line.weight > 0 ? ` (حصتك ${arDigits(String(line.weight).replace('.', '٫'))} من الحصة الكاملة)` : ''}
            </T>
          ) : null}
          {line.remaining > 0 && event.status === 'published' ? (
            myClaim ? (
              <View style={{ backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, padding: 12 }}>
                <T size={13} color={c.heroInk}>أبلغت أنك سلّمت {formatIQD(myClaim.amount)} — بانتظار تأكيد المستلم.</T>
              </View>
            ) : (
              <Button title="دفعتُ — أبلغ المستلم" icon="hand" variant="secondary" onPress={() => setClaimOpen(true)} style={{ backgroundColor: c.heroInk, borderWidth: 0 }} />
            )
          ) : null}
        </Card>
      ) : me.member ? <Card><T dim>لست ضمن المشتركين في هذه المناسبة.</T></Card> : null}

      {pr ? (
        <Card style={{ gap: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold">ما جُمع حتى الآن</T>
            <T display size={22} color={c.accent}>{arDigits(pr.percent)}٪</T>
          </Row>
          <ProgressBar value={pr.percent / 100} height={10} />
          <T dim size={13}>{arDigits(pr.paidCount)} من {arDigits(pr.members)} أكملوا حصصهم. الأسماء لا تظهر لأحد إلا للمسؤولين.</T>
        </Card>
      ) : null}

      <Card style={{ gap: 4 }}>
        {event.body ? <T serif size={16} style={{ marginBottom: 8 }}>{event.body}</T> : null}
        <InfoRow icon="coins" label="المطلوب" value={event.mode === 'per_person' ? `${formatIQD(event.amount)} على كل فرد` : `${formatIQD(event.amount)} مجموعاً`} />
        {event.beneficiary ? <InfoRow icon="heart" label="لصالح" value={event.beneficiary} /> : null}
        {event.deadline ? <InfoRow icon="calendar" label="آخر موعد" value={`${fullDate(event.deadline)}${dl ? ` · ${dl.text}` : ''}`} /> : null}
        {event.confidential ? <InfoRow icon="lock" label="سرية" value="التفاصيل عند الشيخ" /> : null}
      </Card>

      {myPays.length ? (
        <>
          <SectionTitle title="وصولاتي لهذه المناسبة" />
          {myPays.map((p) => (
            <Card key={p.id} onPress={() => router.push(`/receipt/${p.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="receipt" size={22} color={p.reversesId ? status.unpaid.ink : c.accent} />
              <View style={{ flex: 1 }}>
                <T weight="bold">{p.reversesId ? 'إلغاء وصل' : formatIQD(p.amount)}</T>
                <T dim size={12}>وصل رقم {arDigits(p.receiptNo)} · {dayMonth(p.createdAt)}</T>
              </View>
              <Icon name="forward" size={18} color={c.ink3} />
            </Card>
          ))}
        </>
      ) : null}

      {canCollect(me.profile.role) && event.status === 'published' ? (
        <Button title="تسجيل دفعة لهذه المناسبة" icon="coins" variant="secondary" onPress={() => router.push(`/collect?event=${event.id}`)} />
      ) : null}
      {isStaff(me.profile.role) ? <T dim center size={12}>التفاصيل الكاملة (من دفع ومن لم يدفع) في لوحة التحكم.</T> : null}

      {line ? <ClaimSheet visible={claimOpen} onClose={() => setClaimOpen(false)} eventId={event.id} suggested={line.remaining} onDone={() => claims.reload()} /> : null}
    </Screen>
  );
}

function ClaimSheet({ visible, onClose, eventId, suggested, onDone }: { visible: boolean; onClose: () => void; eventId: string; suggested: number; onDone: (c: PaymentClaim) => void }) {
  const { status } = useTheme();
  const dir = useDirectory();
  const receivers = (dir.data ?? []).filter((p) => p.role !== 'member');
  const [amount, setAmount] = useState(String(suggested));
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setAmount(String(suggested)); }, [suggested]);

  const send = async () => {
    const n = parseAmount(amount);
    if (!n) return setErr('اكتب المبلغ بالأرقام، مثل 25000 أو 25 الف');
    setBusy(true);
    setErr(null);
    try {
      const c = await api().createClaim({ eventId, amount: n, toProfileId: to, note });
      onDone(c);
      onClose();
      toast({ title: 'وصل تبليغك', body: 'سيؤكد المستلم ويصلك الوصل.', tone: 'ok', icon: 'check' });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      <T display size={22}>أبلغ عن دفعة</T>
      <T dim size={13}>إن سلّمت المبلغ لأحد المسؤولين، أبلغه هنا ليؤكده ويصلك الوصل. لا تُحسب الدفعة إلا بعد تأكيده.</T>
      <Field label="المبلغ الذي سلّمته" value={amount} onChangeText={setAmount} keyboardType="number-pad" hint={parseAmount(amount) ? formatIQD(parseAmount(amount)!) : undefined} />
      <View style={{ gap: 6 }}>
        <T weight="bold" size={14}>لمن سلّمته؟</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <Chip label="لا أعرف" active={to === null} onPress={() => setTo(null)} />
          {receivers.map((r) => <Chip key={r.id} label={`${r.displayName.split(' ').slice(0, 2).join(' ')} · ${ROLE_TEXT[r.role]}`} active={to === r.id} onPress={() => setTo(r.id)} />)}
        </Row>
      </View>
      <Field label="ملاحظة (اختياري)" value={note} onChangeText={setNote} placeholder="مثلاً: سلّمته بعد صلاة الجمعة" />
      {err ? <T size={13} color={status.unpaid.ink}>{err}</T> : null}
      <Button title="إرسال التبليغ" icon="send" onPress={send} loading={busy} />
    </Sheet>
  );
}
