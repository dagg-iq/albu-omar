import { arDigits, BRANCHES, normalizeArabic, ROLE_TEXT } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Card, Empty, Field, Header, Loading, Screen, T } from '@/components/ui';
import { useDirectory, useMembers } from '@/lib/queries';
import { useMe } from '@/lib/session';

export default function Directory() {
  const me = useMe();
  const dir = useDirectory();
  const { byId } = useMembers();
  const [q, setQ] = useState('');
  const nq = normalizeArabic(q);
  const list = (dir.data ?? [])
    .filter((d) => d.id !== me.profile.id && (!nq || normalizeArabic(d.displayName).includes(nq)))
    .sort((a, b) => Number(a.role === 'member') - Number(b.role === 'member') || a.displayName.localeCompare(b.displayName, 'ar'));
  return (
    <Screen>
      <Header title="الدليل" subtitle={dir.data ? `${arDigits(dir.data.length)} مسجّلاً في التطبيق` : undefined} />
      <Field value={q} onChangeText={setQ} placeholder="ابحث بالاسم…" />
      {!dir.data ? <Loading /> : list.length ? list.map((d) => {
        const m = byId(d.memberId);
        return (
          <Card key={d.id} onPress={() => (d.memberId ? router.push(`/profile/${d.memberId}`) : undefined)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12 }}>
            <Avatar name={d.displayName} url={d.avatarUrl} size={44} verified={!!d.memberId} />
            <View style={{ flex: 1 }}>
              <T weight="bold">{d.displayName}</T>
              <T dim size={12}>{d.role !== 'member' ? ROLE_TEXT[d.role] : m ? BRANCHES[m.branch].title : ''}</T>
            </View>
          </Card>
        );
      }) : <Empty icon="users" title="لا نتائج" />}
    </Screen>
  );
}
