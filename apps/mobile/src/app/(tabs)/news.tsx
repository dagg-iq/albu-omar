import { isStaff, POST_KIND_TEXT, type Post, type PostKind } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Icon, type IconName } from '@/components/icon';
import { enter } from '@/components/motion';
import { Card, ChipRow, Empty, ErrorBox, Header, IconButton, Loading, Row, Screen, T } from '@/components/ui';
import { usePosts } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ago, clock, dayMonth } from '@/lib/util';

type F = 'all' | PostKind;
export const POST_ICON: Record<PostKind, IconName> = { announcement: 'bell', obituary: 'heart', happy: 'sparkles' };

export default function News() {
  const me = useMe();
  const posts = usePosts();
  const [f, setF] = useState<F>('all');
  const list = (posts.data ?? []).filter((p) => f === 'all' || p.kind === f);
  return (
    <Screen onRefresh={posts.refresh} refreshing={posts.refreshing}>
      <Header back={false} title="الأخبار"
        right={isStaff(me.profile.role) ? <IconButton name="plus" label="نشر خبر" filled onPress={() => router.push('/post/new')} /> : undefined} />
      <ChipRow<F> value={f} onChange={setF} options={[
        { key: 'all', label: 'الكل' }, { key: 'announcement', label: 'إعلانات' }, { key: 'obituary', label: 'وفيات وفواتح' }, { key: 'happy', label: 'مناسبات سعيدة' },
      ]} />
      {posts.error ? <ErrorBox message={posts.error} onRetry={posts.refresh} /> : !posts.data ? <Loading /> : list.length ? (
        list.map((p, i) => <Animated.View key={p.id} entering={enter(i)}><PostCard post={p} /></Animated.View>)
      ) : <Empty icon="news" title="لا أخبار هنا بعد" />}
    </Screen>
  );
}

export function PostCard({ post }: { post: Post }) {
  const { c } = useTheme();
  const tint = post.kind === 'obituary' ? c.ink2 : post.kind === 'happy' ? c.gold : c.accent;
  return (
    <Card onPress={() => router.push(`/post/${post.id}`)} style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={6}>
          <Icon name={POST_ICON[post.kind]} size={16} color={tint} />
          <T size={12} weight="bold" color={tint}>{POST_KIND_TEXT[post.kind]}</T>
          {post.pinned ? <><T dim size={12}>·</T><Icon name="pin" size={14} color={c.ink3} /><T dim size={12}>مثبّت</T></> : null}
        </Row>
        <T dim size={12}>{ago(post.createdAt)}</T>
      </Row>
      <T weight="bold" size={17}>{post.title}</T>
      <T dim size={14} lines={3}>{post.body}</T>
      {post.startsAt ? (
        <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
          <Row gap={6}><Icon name="calendar" size={15} color={c.accent} /><T size={13}>{dayMonth(post.startsAt)} · {clock(post.startsAt)}</T></Row>
          {post.place ? <Row gap={6}><Icon name="map-pin" size={15} color={c.accent} /><T size={13}>{post.place}</T></Row> : null}
        </View>
      ) : null}
    </Card>
  );
}
