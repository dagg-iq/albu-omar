import { BRANCHES, canCollect, isStaff, ROLE_TEXT } from '@albuomar/shared';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Avatar, Card, Divider, Header, ListItem, Screen, T } from '@/components/ui';
import { useMe } from '@/lib/session';

export default function More() {
  const me = useMe();
  const role = me.profile.role;
  return (
    <Screen>
      <Header back={false} title="المزيد" />
      <Card onPress={me.member ? () => router.push(`/profile/${me.member!.id}`) : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Avatar name={me.profile.displayName} url={me.profile.avatarUrl} size={60} verified={!!me.member} />
        <View style={{ flex: 1 }}>
          <T weight="bold" size={17}>{me.profile.displayName}</T>
          <T dim size={13}>{ROLE_TEXT[role]}{me.member ? ` · ${BRANCHES[me.member.branch].title}` : ''}</T>
        </View>
      </Card>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="tree" title="شجرة البو عمر" subtitle="الفروع والأسر والأبناء" onPress={() => router.push('/tree')} />
        <Divider />
        <ListItem icon="users" title="الدليل" subtitle="المسجّلون في التطبيق ومراسلتهم" onPress={() => router.push('/directory')} />
        <Divider />
        <ListItem icon="bell" title="الإشعارات" onPress={() => router.push('/notifications')} />
      </Card>
      {canCollect(role) ? (
        <Card style={{ paddingVertical: 4 }}>
          <T size={12} weight="bold" dim style={{ paddingTop: 10 }}>للمسؤولين</T>
          <ListItem icon="coins" title="تسجيل دفعة" onPress={() => router.push('/collect')} />
          <Divider />
          <ListItem icon="hand" title="تبليغات الدفع" subtitle="«دفعتُ» من الأفراد بانتظار التأكيد" onPress={() => router.push('/claims')} />
          {isStaff(role) ? (
            <>
              <Divider />
              <ListItem icon="wallet" title="الصندوق" subtitle="الوارد والمصروف والرصيد" onPress={() => router.push('/fund')} />
              <Divider />
              <ListItem icon="news" title="نشر خبر" onPress={() => router.push('/post/new')} />
            </>
          ) : null}
        </Card>
      ) : null}
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="settings" title="الإعدادات" subtitle="المظهر، الخط الكبير، القفل، الرمز السري" onPress={() => router.push('/settings')} />
        <Divider />
        <ListItem icon="info" title="عن التطبيق" subtitle="النسخة والتحديثات وصانع التطبيق" onPress={() => router.push('/about')} />
      </Card>
    </Screen>
  );
}
