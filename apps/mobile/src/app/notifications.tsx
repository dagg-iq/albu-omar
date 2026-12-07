import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from '@/components/icon';
import { Card, Empty, Header, Loading, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useNotifications } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { ago } from '@/lib/util';
import type { NotificationKind } from '@albuomar/shared';

const ICON: Record<NotificationKind, IconName> = { due: 'wallet', payment: 'receipt', reminder: 'clock', post: 'news', chat: 'chat', account: 'user', claim: 'hand' };

export default function Notifications() {
  const { c } = useTheme();
  const n = useNotifications();
  // فتح الشاشة = قراءة الكل (بعد لحظة حتى تظهر النقاط أولاً)
  useEffect(() => {
    const t = setTimeout(() => api().markNotificationsRead().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <Screen onRefresh={n.refresh} refreshing={n.refreshing}>
      <Header title="الإشعارات" />
      {!n.data ? <Loading /> : n.data.length ? n.data.map((x) => (
        <Card key={x.id} onPress={x.link ? () => router.push(x.link as never) : undefined} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={ICON[x.kind]} size={20} color={c.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T weight="bold" size={15} style={{ flex: 1 }}>{x.title}</T>
              {!x.readAt ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent }} /> : null}
            </Row>
            <T dim size={14}>{x.body}</T>
            <T size={12} color={c.ink3}>{ago(x.createdAt)}</T>
          </View>
        </Card>
      )) : <Empty icon="bell" title="لا إشعارات بعد" body="عند نشر أي مناسبة أو تسجيل دفعة لك يصلك إشعار هنا وعلى هاتفك." />}
    </Screen>
  );
}
