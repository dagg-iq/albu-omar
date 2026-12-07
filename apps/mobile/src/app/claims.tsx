import { formatIQD } from '@albuomar/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Button, Card, Empty, Header, Loading, Row, Screen, Segmented, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { useDirectory, useEvents, useMembers } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useLoad } from '@/lib/use-load';
import { ago, errorText } from '@/lib/util';

/** تبليغات «دفعتُ»: المستلم يؤكد فتتحول دفعة بوصل، أو يرفض فيصل الفرد إشعار */
export default function Claims() {
  const { c, status } = useTheme();
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const claims = useLoad(() => api().listClaims(), [], { topics: ['claims'] });
  const { byId, avatars } = useMembers();
  const events = useEvents();
  const dir = useDirectory();
  const [busy, setBusy] = useState<string | null>(null);
  const list = (claims.data ?? []).filter((x) => (tab === 'pending' ? x.status === 'pending' : x.status !== 'pending'));

  const act = (id: string, ok: boolean) => {
    const run = async () => {
      setBusy(id);
      try {
        await api().resolveClaim(id, ok);
        toast({ title: ok ? 'أُكّدت الدفعة وصدر الوصل' : 'رُفض التبليغ', tone: ok ? 'ok' : 'info', icon: ok ? 'check' : 'close' });
      } catch (e) {
        Alert.alert('تعذّر', errorText(e));
      } finally {
        setBusy(null);
      }
    };
    if (ok) run();
    else Alert.alert('رفض التبليغ؟', 'يصل الفرد إشعار بأن المبلغ لم يُستلم.', [{ text: 'إلغاء', style: 'cancel' }, { text: 'رفض', style: 'destructive', onPress: run }]);
  };

  return (
    <Screen onRefresh={claims.refresh} refreshing={claims.refreshing}>
      <Header title="تبليغات الدفع" subtitle="أفراد قالوا «دفعتُ» — أكّد فقط ما استلمته فعلاً" />
      <Segmented value={tab} onChange={setTab} options={[{ key: 'pending', label: 'بانتظار التأكيد' }, { key: 'done', label: 'المعالجة' }]} />
      {!claims.data ? <Loading /> : list.length ? list.map((x) => {
        const m = byId(x.memberId);
        const to = dir.data?.find((d) => d.id === x.toProfileId);
        return (
          <Card key={x.id} style={{ gap: 10 }}>
            <Row>
              <Avatar name={m?.fullName ?? '؟'} url={avatars[x.memberId]} size={42} />
              <View style={{ flex: 1 }}>
                <T weight="bold">{m?.fullName}</T>
                <T dim size={12}>{x.eventId ? events.data?.find((e) => e.id === x.eventId)?.title : 'دفعة عامة'} · {ago(x.createdAt)}</T>
              </View>
              <T display size={20}>{formatIQD(x.amount)}</T>
            </Row>
            <T size={13} dim>سلّمه إلى: {to?.displayName ?? 'لم يحدد'}{x.note ? ` · «${x.note}»` : ''}</T>
            {x.status === 'pending' ? (
              <Row gap={8}>
                <Button title="استلمته — أكّد" icon="check" small onPress={() => act(x.id, true)} loading={busy === x.id} style={{ flex: 1 }} />
                <Button title="لم أستلمه" small variant="danger" onPress={() => act(x.id, false)} style={{ flex: 1 }} />
              </Row>
            ) : <T size={13} weight="bold" color={x.status === 'confirmed' ? status.paid.ink : status.unpaid.ink}>{x.status === 'confirmed' ? 'أُكّد' : 'رُفض'}</T>}
          </Card>
        );
      }) : <Empty icon="hand" title={tab === 'pending' ? 'لا تبليغات تنتظر' : 'لا شيء بعد'} />}
      <T size={1} color={c.bg}> </T>
    </Screen>
  );
}
