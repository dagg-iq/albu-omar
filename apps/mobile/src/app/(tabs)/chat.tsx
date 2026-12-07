import { arDigits, type ConversationSummary } from '@albuomar/shared';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Icon, LogoMark, type IconName } from '@/components/icon';
import { enter } from '@/components/motion';
import { Avatar, Card, Empty, ErrorBox, Header, IconButton, Loading, Row, Screen, T } from '@/components/ui';
import { useConversations, useDirectory } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { ago } from '@/lib/util';

const KIND_ICON: Record<ConversationSummary['kind'], IconName> = { announcements: 'bell', tribe: 'users', branch: 'tree', group: 'users', direct: 'user' };

export default function ChatList() {
  const convs = useConversations();
  return (
    <Screen onRefresh={convs.refresh} refreshing={convs.refreshing}>
      <Header back={false} title="الدردشة" right={<IconButton name="user-plus" label="مراسلة فرد" onPress={() => router.push('/directory')} />} />
      {convs.error ? <ErrorBox message={convs.error} onRetry={convs.refresh} /> : !convs.data ? <Loading /> : convs.data.length ? (
        convs.data.map((cv, i) => <Animated.View key={cv.id} entering={enter(i)}><ConvRow cv={cv} /></Animated.View>)
      ) : <Empty icon="chat" title="لا محادثات" />}
    </Screen>
  );
}

function ConvRow({ cv }: { cv: ConversationSummary }) {
  const { c } = useTheme();
  const me = useMe();
  const dir = useDirectory();
  const sender = cv.last ? (cv.last.senderId === me.profile.id ? 'أنت' : dir.data?.find((d) => d.id === cv.last!.senderId)?.displayName.split(' ')[0]) : null;
  const preview = !cv.last ? 'لا رسائل بعد' : cv.last.deletedAt ? 'حُذفت رسالة' : cv.last.kind === 'image' ? '📷 صورة' : cv.last.kind === 'voice' ? '🎤 رسالة صوتية' : cv.last.body;
  const other = cv.kind === 'direct' ? dir.data?.find((d) => d.id !== me.profile.id && cv.memberIds?.includes(d.id)) : null;
  return (
    <Card onPress={() => router.push(`/chat/${cv.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {cv.kind === 'direct' ? <Avatar name={cv.title} url={other?.avatarUrl} size={50} /> : (
        <View style={{ width: 50, height: 50, borderRadius: 18, backgroundColor: cv.kind === 'tribe' ? c.heroBg : c.soft, alignItems: 'center', justifyContent: 'center' }}>
          {cv.kind === 'tribe' ? <LogoMark size={30} ink="#FFFFFF" dot={c.heroInk2} /> : <Icon name={KIND_ICON[cv.kind]} size={24} color={c.accent} />}
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={6} style={{ flex: 1 }}>
            <T weight="bold" size={16} lines={1} style={{ flexShrink: 1 }}>{cv.title}</T>
            {cv.kind === 'announcements' ? <Icon name="pin" size={14} color={c.ink3} /> : null}
          </Row>
          {cv.last ? <T size={12} color={cv.unread ? c.accent : c.ink3}>{ago(cv.last.createdAt)}</T> : null}
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <T dim size={14} lines={1} style={{ flex: 1 }}>{sender && cv.kind !== 'direct' ? `${sender}: ` : ''}{preview}</T>
          {cv.unread ? (
            <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
              <T size={11} weight="bold" color={c.accentInk} style={{ lineHeight: 16 }}>{arDigits(cv.unread)}</T>
            </View>
          ) : cv.kind !== 'direct' ? <T size={12} color={c.ink3}>{arDigits(cv.size)} عضواً</T> : null}
        </Row>
      </View>
    </Card>
  );
}
