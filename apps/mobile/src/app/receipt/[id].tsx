import { amountInWords, arDigits, PAYMENT_METHOD_TEXT } from '@albuomar/shared';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { Money } from '@/components/domain';
import { LogoMark } from '@/components/icon';
import { Button, Card, Divider, Empty, Header, Loading, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { useDirectory, useEvents, useMembers } from '@/lib/queries';
import { receiptHtml } from '@/lib/receipt-html';
import { useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { clock, errorText, fullDate } from '@/lib/util';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c, status } = useTheme();
  const pay = useLoad(() => api().getPayment(id), [id], { topics: ['payments'] });
  const events = useEvents();
  const dir = useDirectory();
  const { byId } = useMembers();
  const [busy, setBusy] = useState(false);

  if (pay.loading) return <Screen><Header /><Loading /></Screen>;
  const p = pay.data;
  if (!p) return <Screen><Header /><Empty icon="receipt" title="الوصل غير موجود" body="ربما لا تملك صلاحية رؤيته." /></Screen>;
  const member = byId(p.memberId)?.fullName ?? '—';
  const event = p.eventId ? events.data?.find((e) => e.id === p.eventId)?.title ?? 'مناسبة' : 'دفعة عامة (تسدد الأقدم)';
  const receiver = dir.data?.find((d) => d.id === p.receivedBy)?.displayName ?? '—';

  const share = async () => {
    setBusy(true);
    try {
      const html = receiptHtml(p, { member, event, receiver });
      if (Platform.OS === 'web') {
        await Print.printAsync({ html });
      } else {
        const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `وصل رقم ${p.receiptNo}`, UTI: 'com.adobe.pdf' });
      }
    } catch (e) {
      Alert.alert('تعذّرت المشاركة', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="الوصل" />
      <Card style={{ gap: 14, borderColor: c.accent, borderWidth: 1.5, padding: 20 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T display size={20} color={c.accent}>وصل استلام</T>
            <T dim size={12}>رقم <T size={12} weight="bold">{arDigits(p.receiptNo)}</T></T>
          </View>
          <LogoMark size={44} ink={c.accent} dot={c.goldBright} />
        </Row>
        {p.reversesId ? (
          <View style={{ backgroundColor: status.unpaid.bg, borderRadius: 12, padding: 10 }}>
            <T weight="bold" color={status.unpaid.ink}>قيد إلغاء لوصل سابق{p.note ? `: ${p.note}` : ''}</T>
          </View>
        ) : null}
        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 8 }}>
          <Money amount={p.amount} size={40} color={p.reversesId ? status.unpaid.ink : c.ink} />
          <T dim size={13} center>{amountInWords(p.amount)}</T>
        </View>
        <Divider />
        <Line label="استلمنا من" value={member} />
        <Line label="عن" value={event} />
        <Line label="التاريخ" value={`${fullDate(p.createdAt)} · ${clock(p.createdAt)}`} />
        <Line label="طريقة الدفع" value={PAYMENT_METHOD_TEXT[p.method]} />
        <Line label="المستلم" value={receiver} />
        {p.note && !p.reversesId ? <Line label="ملاحظة" value={p.note} /> : null}
        <Divider />
        <T dim size={11} center>وصل رقمي لا يُعدّل ولا يُحذف؛ أي تصحيح يظهر بقيد إلغاء.</T>
      </Card>
      <Button title={Platform.OS === 'web' ? 'طباعة' : 'مشاركة كملف PDF'} icon="share" onPress={share} loading={busy} />
    </Screen>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ alignItems: 'flex-start' }}>
      <T dim size={14} style={{ width: 96 }}>{label}</T>
      <T weight="bold" size={14} style={{ flex: 1 }}>{value}</T>
    </Row>
  );
}
