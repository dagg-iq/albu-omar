import { formatIQD } from '@albuomar/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { Stat } from '@/components/domain';
import { Sheet } from '@/components/sheet';
import { Button, Card, Divider, Field, Header, Loading, Row, Screen, SectionTitle, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { parseAmount } from '@albuomar/shared';
import { useEvents } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useLoad } from '@/lib/use-load';
import { dayMonth, errorText } from '@/lib/util';

export default function Fund() {
  const { status } = useTheme();
  const fund = useLoad(() => api().fund(), [], { topics: ['payments', 'expenses'] });
  const ex = useLoad(() => api().listExpenses(), [], { topics: ['expenses'] });
  const events = useEvents();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const n = parseAmount(amount);
    if (!n) return setErr('المبلغ غير صحيح');
    setBusy(true);
    try {
      await api().addExpense({ amount: n, eventId: null, description: desc });
      setOpen(false); setAmount(''); setDesc(''); setErr(null);
      toast({ title: 'سُجّل المصروف', tone: 'ok', icon: 'check' });
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <Screen onRefresh={fund.refresh} refreshing={fund.refreshing}>
      <Header title="الصندوق" right={<Button small title="مصروف" icon="plus" onPress={() => setOpen(true)} />} />
      {!fund.data ? <Loading /> : (
        <>
          <Card tone="hero" style={{ gap: 4 }}>
            <T size={14} color="#E9C46A">الرصيد الحالي</T>
            <T display size={38} color="#FFFFFF">{formatIQD(fund.data.balance)}</T>
          </Card>
          <Row gap={8}>
            <Stat label="كل الوارد" value={formatIQD(fund.data.income)} tone="good" />
            <Stat label="كل المصروف" value={formatIQD(fund.data.expenses)} tone="bad" />
          </Row>
        </>
      )}
      <SectionTitle title="المصروفات" />
      {!ex.data ? <Loading /> : (
        <Card style={{ paddingVertical: 4 }}>
          {ex.data.map((x, i) => (
            <View key={x.id}>
              {i ? <Divider /> : null}
              <Row style={{ paddingVertical: 12 }}>
                <View style={{ flex: 1 }}>
                  <T weight="bold">{x.description}</T>
                  <T dim size={12}>{dayMonth(x.createdAt)}{x.eventId ? ` · ${events.data?.find((e) => e.id === x.eventId)?.title ?? ''}` : ''}</T>
                </View>
                <T weight="bold" color={status.unpaid.ink}>−{formatIQD(x.amount)}</T>
              </Row>
            </View>
          ))}
        </Card>
      )}
      <Sheet visible={open} onClose={() => setOpen(false)}>
        <T display size={22}>مصروف جديد</T>
        <Field label="المبلغ" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
        <Field label="الوصف" value={desc} onChangeText={setDesc} placeholder="مثلاً: مصاريف الفاتحة" />
        {err ? <T color={status.unpaid.ink}>{err}</T> : null}
        <Button title="حفظ" onPress={add} loading={busy} />
      </Sheet>
    </Screen>
  );
}
