import {
  arDigits, BRANCHES, effectivePayments, eventOrder, formatIQD, memberStatement, parseAmount, PAYMENT_METHOD_TEXT,
  type Member, type PaymentMethod,
} from '@albuomar/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Money, StatusChip } from '@/components/domain';
import { Icon } from '@/components/icon';
import { Avatar, Button, Card, Chip, Empty, Field, Header, Loading, Row, Screen, SectionTitle, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { discardPending, flushOutbox, newClientId, submitPayment, useOutbox } from '@/lib/outbox';
import { useEvents, useMembers } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useLoad } from '@/lib/use-load';
import { errorText, searchByName } from '@/lib/util';

/** تسجيل دفعة (للمسؤولين ومسؤولي الأسر): بحث بالاسم ← المناسبة ← المبلغ (المقترح = المتبقي) ← حفظ ← وصل */
export default function Collect() {
  const params = useLocalSearchParams<{ event?: string; member?: string }>();
  const { c, status } = useTheme();
  const me = useMe();
  const { members, avatars } = useMembers();
  const events = useEvents();
  const outbox = useOutbox();
  const [q, setQ] = useState('');
  const [member, setMember] = useState<Member | null>(null);
  const [eventId, setEventId] = useState<string | null | undefined>(undefined);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const scope = me.scope;
  const inScope = useMemo(() => (members ?? []).filter((m) => m.status === 'active' && (scope === 'all' || (Array.isArray(scope) && scope.includes(m.branch)))), [members, scope]);
  useEffect(() => {
    if (params.member && members) setMember(members.find((m) => m.id === Number(params.member)) ?? null);
  }, [params.member, members]);

  const data = useLoad(async () => {
    if (!member) return null;
    const [dues, pays] = await Promise.all([api().listDues(), api().listPayments({ memberId: member.id })]);
    return { dues, pays };
  }, [member?.id], { topics: ['payments', 'events'] });

  const statement = useMemo(() => {
    if (!member || !data.data || !events.data) return null;
    const live = new Set(events.data.filter((e) => e.status === 'published' || e.status === 'closed').map((e) => e.id));
    return memberStatement(member.id, eventOrder(events.data), data.data.dues.filter((d) => live.has(d.eventId) && d.memberId === member.id), effectivePayments(data.data.pays));
  }, [member, data.data, events.data]);

  // المناسبة الافتراضية: المحددة في الرابط، أو أقدم مناسبة عليه فيها متبقٍ
  useEffect(() => {
    if (!statement) return;
    const open = statement.lines.filter((l) => l.remaining > 0);
    const pick = open.find((l) => l.eventId === params.event) ?? open[0];
    setEventId(pick ? pick.eventId : null);
    setAmount(pick ? String(pick.remaining) : '');
  }, [statement, params.event]);

  const results = q.trim().length >= 2 ? searchByName(q, inScope, (m) => m.fullName, 8) : [];
  const titleOf = (id: string) => events.data?.find((e) => e.id === id)?.title ?? id;

  const save = async () => {
    if (!member) return;
    const n = parseAmount(amount);
    if (!n) return Alert.alert('المبلغ غير صحيح', 'اكتب المبلغ بالأرقام، مثل 25000 أو 25 الف.');
    const line = statement?.lines.find((l) => l.eventId === eventId);
    const go = async () => {
      setBusy(true);
      try {
        const p = await submitPayment({ memberId: member.id, eventId: eventId ?? null, amount: n, method, note, clientId: newClientId(), memberName: member.fullName, at: new Date().toISOString() });
        if (p) {
          toast({ title: `سُجّلت ${formatIQD(n)}`, body: `${member.fullName} — وصل رقم ${arDigits(p.receiptNo)}`, tone: 'ok', icon: 'receipt', link: `/receipt/${p.id}` });
          router.replace(`/receipt/${p.id}`);
        } else {
          toast({ title: 'حُفظت بلا إنترنت', body: 'ستُرسل وحدها عند عودة الاتصال.', icon: 'clock' });
          setMember(null);
        }
      } catch (e) {
        Alert.alert('لم تُسجّل الدفعة', errorText(e));
      } finally {
        setBusy(false);
      }
    };
    if (line && n > line.remaining) {
      Alert.alert('المبلغ أكبر من المتبقي', `المتبقي ${formatIQD(line.remaining)}. الزائد (${formatIQD(n - line.remaining)}) يُحسب له رصيداً للمناسبات الأخرى.`, [
        { text: 'تعديل', style: 'cancel' }, { text: 'سجّل', onPress: go },
      ]);
    } else go();
  };

  return (
    <Screen>
      <Header title="تسجيل دفعة" subtitle={scope === 'all' ? 'لكل الأفراد' : Array.isArray(scope) ? `لأسرتك: ${scope.map((b) => BRANCHES[b].short).join('، ')}` : undefined} />

      {outbox.length ? (
        <Card tone="soft" style={{ gap: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T weight="bold" color={c.softInk}>بانتظار الإرسال ({arDigits(outbox.length)})</T>
            <Button small variant="secondary" title="أرسل الآن" icon="refresh" onPress={flushOutbox} />
          </Row>
          {outbox.map((p) => (
            <Row key={p.clientId} style={{ justifyContent: 'space-between' }}>
              <T size={13} style={{ flex: 1 }} color={c.softInk}>{p.memberName} · {formatIQD(p.amount)}{p.error ? ` — ${p.error}` : ''}</T>
              {p.error ? <Pressable onPress={() => discardPending(p.clientId)}><T size={12} color={status.unpaid.ink}>حذف</T></Pressable> : <Icon name="clock" size={16} color={c.softInk} />}
            </Row>
          ))}
        </Card>
      ) : null}

      {!member ? (
        <>
          <Field label="اسم الدافع" value={q} onChangeText={setQ} placeholder="اكتب الاسم…" autoFocus />
          {!members ? <Loading /> : results.length ? (
            <Card style={{ paddingVertical: 4 }}>
              {results.map((m) => (
                <Pressable key={m.id} onPress={() => { setMember(m); setQ(''); }} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10 }}>
                  <Avatar name={m.fullName} url={avatars[m.id]} size={40} />
                  <View style={{ flex: 1 }}>
                    <T weight="bold">{m.fullName}</T>
                    <T dim size={12}>{BRANCHES[m.branch].title} · رقم {arDigits(m.id)}</T>
                  </View>
                  <Icon name="forward" size={18} color={c.ink3} />
                </Pressable>
              ))}
            </Card>
          ) : q.trim().length >= 2 ? <Empty icon="search" title="لا أحد بهذا الاسم" body={scope !== 'all' ? 'تبحث ضمن أسرتك فقط.' : undefined} /> : null}
        </>
      ) : (
        <>
          <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Avatar name={member.fullName} url={avatars[member.id]} size={48} />
            <View style={{ flex: 1 }}>
              <T weight="bold" size={16}>{member.fullName}</T>
              <T dim size={12}>{BRANCHES[member.branch].title}</T>
            </View>
            <Button small variant="ghost" title="تغيير" onPress={() => setMember(null)} />
          </Card>
          {!statement ? <Loading /> : (
            <>
              <Row gap={8}>
                <Card style={{ flex: 1, gap: 2 }}>
                  <T dim size={12}>المتبقي عليه</T>
                  <Money amount={statement.outstanding} size={22} color={statement.outstanding ? status.unpaid.ink : status.paid.ink} />
                </Card>
                {statement.credit ? (
                  <Card style={{ flex: 1, gap: 2 }}>
                    <T dim size={12}>رصيد له</T>
                    <Money amount={statement.credit} size={22} />
                  </Card>
                ) : null}
              </Row>
              <SectionTitle title="عن أي مناسبة؟" />
              {statement.lines.filter((l) => l.remaining > 0).map((l) => (
                <Card key={l.eventId} onPress={() => { setEventId(l.eventId); setAmount(String(l.remaining)); }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderColor: eventId === l.eventId ? c.accent : c.line, borderWidth: eventId === l.eventId ? 2 : 1 }}>
                  <View style={{ flex: 1 }}>
                    <T weight="bold">{titleOf(l.eventId)}</T>
                    <T dim size={12}>المتبقي {formatIQD(l.remaining)} من {formatIQD(l.due)}</T>
                  </View>
                  <StatusChip status={l.status} small />
                </Card>
              ))}
              <Card onPress={() => { setEventId(null); setAmount(''); }} style={{ borderColor: eventId === null ? c.accent : c.line, borderWidth: eventId === null ? 2 : 1 }}>
                <T weight="bold">دفعة عامة</T>
                <T dim size={12}>تسدد أقدم ما عليه أولاً، والباقي رصيد له</T>
              </Card>
              <Field label="المبلغ المستلم" value={amount} onChangeText={setAmount} keyboardType="number-pad"
                hint={parseAmount(amount) ? formatIQD(parseAmount(amount)!) : 'مثل: 25000 أو 25 الف'} />
              <Row gap={8}>
                {(Object.keys(PAYMENT_METHOD_TEXT) as PaymentMethod[]).map((k) => <Chip key={k} label={PAYMENT_METHOD_TEXT[k]} active={method === k} onPress={() => setMethod(k)} />)}
              </Row>
              <Field label="ملاحظة (اختياري)" value={note} onChangeText={setNote} />
              <Button title="حفظ وإصدار الوصل" icon="receipt" onPress={save} loading={busy} disabled={!parseAmount(amount)} />
            </>
          )}
        </>
      )}
    </Screen>
  );
}
