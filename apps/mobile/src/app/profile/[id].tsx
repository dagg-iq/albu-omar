import { arDigits, BRANCHES, lineage, MEMBER_STATUS_TEXT } from '@albuomar/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { InfoRow } from '@/components/domain';
import { Avatar, Button, Card, Empty, Header, Loading, Screen, SectionTitle, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { useDirectory, useMembers } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { errorText } from '@/lib/util';

export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { members, avatars, byId } = useMembers();
  const dir = useDirectory();
  const [busy, setBusy] = useState(false);
  if (!members) return <Screen><Header /><Loading /></Screen>;
  const m = byId(Number(id));
  if (!m) return <Screen><Header /><Empty icon="user" title="غير موجود" /></Screen>;
  const roster = members.map((x) => ({ no: x.id, name: x.fullName, fatherNo: x.fatherId, branch: x.branch }));
  const account = dir.data?.find((d) => d.memberId === m.id);
  const sons = members.filter((x) => x.fatherId === m.id);
  const father = byId(m.fatherId);
  const isMe = me.member?.id === m.id;

  const message = async () => {
    if (!account) return;
    setBusy(true);
    try {
      const cid = await api().openDirect(account.id);
      router.push(`/chat/${cid}`);
    } catch (e) {
      Alert.alert('تعذّرت المراسلة', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header />
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={m.fullName} url={avatars[m.id]} size={120} verified={!!account} />
        <T display size={28} center>{m.fullName}</T>
        <T dim center>{BRANCHES[m.branch].title}</T>
      </View>
      {!isMe && account ? <Button title="مراسلة" icon="chat" onPress={message} loading={busy} /> : null}
      <Card style={{ gap: 2 }}>
        <InfoRow icon="tree" label="النسب" value={lineage(roster, m.id)} />
        {father ? <InfoRow icon="user" label="الأب" value={father.fullName} /> : null}
        <InfoRow icon="shield" label="في التطبيق" value={account ? 'مسجّل وموثّق بالهوية' : 'لم يسجّل بعد'} />
        {m.status !== 'active' ? <InfoRow icon="info" label="الحالة" value={MEMBER_STATUS_TEXT[m.status]} /> : null}
        <InfoRow icon="list" label="رقم القائمة" value={arDigits(m.id)} />
      </Card>
      {sons.length ? (
        <>
          <SectionTitle title={`الأبناء البالغون (${arDigits(sons.length)})`} />
          <Card style={{ gap: 4 }}>
            {sons.map((s) => (
              <Pressable key={s.id} onPress={() => router.push(`/profile/${s.id}`)} style={{ paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={s.fullName} url={avatars[s.id]} size={34} />
                <T weight="bold" style={{ flex: 1 }}>{s.fullName}</T>
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
