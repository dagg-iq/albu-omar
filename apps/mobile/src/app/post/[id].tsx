import { isStaff, POST_KIND_TEXT } from '@albuomar/shared';
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { InfoRow } from '@/components/domain';
import { Button, Card, Empty, Header, Loading, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { usePosts } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { clock, errorText, fullDate } from '@/lib/util';

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const me = useMe();
  const posts = usePosts();
  if (posts.loading) return <Screen><Header /><Loading /></Screen>;
  const p = posts.data?.find((x) => x.id === id);
  if (!p) return <Screen><Header /><Empty icon="news" title="الخبر غير موجود" /></Screen>;
  const remove = () => Alert.alert('حذف الخبر؟', p.title, [
    { text: 'إلغاء', style: 'cancel' },
    { text: 'حذف', style: 'destructive', onPress: () => api().deletePost(p.id).then(() => router.back()).catch((e) => Alert.alert('تعذّر الحذف', errorText(e))) },
  ]);
  return (
    <Screen>
      <Header title={p.title} subtitle={`${POST_KIND_TEXT[p.kind]} · ${fullDate(p.createdAt)}`} />
      <Card style={{ gap: 4 }}>
        <T serif size={17}>{p.body}</T>
      </Card>
      {p.startsAt || p.place ? (
        <Card style={{ gap: 2 }}>
          {p.startsAt ? <InfoRow icon="calendar" label="الموعد" value={`${fullDate(p.startsAt)} · ${clock(p.startsAt)}`} /> : null}
          {p.endsAt ? <InfoRow icon="clock" label="إلى" value={`${fullDate(p.endsAt)} · ${clock(p.endsAt)}`} /> : null}
          {p.place ? <InfoRow icon="map-pin" label="المكان" value={p.place} /> : null}
        </Card>
      ) : null}
      {p.place ? <Button title="افتح المكان في الخريطة" icon="map-pin" variant="secondary" onPress={() => Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(p.place!)}`)} /> : null}
      {p.eventId ? <Button title="المبلغ المرتبط بهذا الخبر" icon="wallet" onPress={() => router.push(`/event/${p.eventId}`)} /> : null}
      {isStaff(me.profile.role) ? <Button title="حذف الخبر" icon="trash" variant="danger" onPress={remove} /> : null}
      <T dim center size={12} color={c.ink3}> </T>
    </Screen>
  );
}
