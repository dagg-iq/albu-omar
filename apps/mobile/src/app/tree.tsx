import { arDigits, BRANCHES, type BranchKey, type Member } from '@albuomar/shared';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon } from '@/components/icon';
import { Avatar, Card, ChipRow, Field, Header, Loading, Row, Screen, T } from '@/components/ui';
import { useMembers } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { searchByName } from '@/lib/util';

/** شجرة البو عمر: الفروع ← الأجداد ← الأبناء (قابلة للطي)، مع بحث بالاسم */
export default function Tree() {
  const { members, avatars } = useMembers();
  const me = useMe();
  const [branch, setBranch] = useState<BranchKey>(me.member?.branch ?? 'khalil');
  const [q, setQ] = useState('');

  const kids = useMemo(() => {
    const m = new Map<number | null, Member[]>();
    for (const x of members ?? []) {
      if (x.status === 'inactive') continue;
      const k = x.fatherId && members!.some((y) => y.id === x.fatherId) ? x.fatherId : null;
      m.set(k, [...(m.get(k) ?? []), x]);
    }
    return m;
  }, [members]);

  if (!members) return <Screen><Header title="شجرة البو عمر" /><Loading /></Screen>;
  const roots = (kids.get(null) ?? []).filter((m) => m.branch === branch);
  const results = q.trim().length >= 2 ? searchByName(q, members, (m) => m.fullName, 8).map((m) => ({ no: m.id, name: m.fullName })) : [];
  const count = (b: BranchKey) => members.filter((m) => m.branch === b && m.status === 'active').length;

  return (
    <Screen>
      <Header title="شجرة البو عمر" subtitle={`${arDigits(members.filter((m) => m.status === 'active').length)} بالغاً في أربعة فروع`} />
      <Field value={q} onChangeText={setQ} placeholder="ابحث عن اسم…" />
      {results.length ? (
        <Card style={{ gap: 2 }}>
          {results.map((r) => (
            <Pressable key={r.no} onPress={() => router.push(`/profile/${r.no}`)} style={{ paddingVertical: 10, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Avatar name={r.name} url={avatars[r.no]} size={34} />
              <View style={{ flex: 1 }}>
                <T weight="bold">{r.name}</T>
                <T dim size={12}>{BRANCHES[members.find((m) => m.id === r.no)!.branch].title}</T>
              </View>
            </Pressable>
          ))}
        </Card>
      ) : null}
      <ChipRow<BranchKey> value={branch} onChange={setBranch}
        options={(Object.keys(BRANCHES) as BranchKey[]).map((k) => ({ key: k, label: `${BRANCHES[k].short} (${arDigits(count(k))})` }))} />
      <Card style={{ paddingVertical: 8, paddingHorizontal: 10 }}>
        <T display size={20} style={{ padding: 6 }}>{BRANCHES[branch].title}</T>
        {roots.map((r) => <Node key={r.id} m={r} kids={kids} depth={0} avatars={avatars} meId={me.member?.id} />)}
      </Card>
    </Screen>
  );
}

function Node({ m, kids, depth, avatars, meId }: { m: Member; kids: Map<number | null, Member[]>; depth: number; avatars: Record<number, string>; meId?: number }) {
  const { c } = useTheme();
  const children = kids.get(m.id) ?? [];
  const [open, setOpen] = useState(depth < 1);
  const all = (x: number): number => (kids.get(x) ?? []).reduce((a, k) => a + 1 + all(k.id), 0);
  return (
    <View>
      <Row gap={8} style={{ paddingVertical: 6, paddingRight: depth * 18 }}>
        {depth ? <View style={{ width: 10, height: 1.5, backgroundColor: c.line }} /> : null}
        <Pressable onPress={() => router.push(`/profile/${m.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Avatar name={m.fullName} url={avatars[m.id]} size={32} />
          <View style={{ flex: 1 }}>
            <T weight={m.id === meId ? 'black' : 'bold'} size={14} color={m.id === meId ? c.accent : m.status === 'deceased' ? c.ink3 : c.ink}>
              {m.fullName}{m.status === 'deceased' ? ' (رحمه الله)' : ''}
            </T>
            {children.length ? <T dim size={11}>{arDigits(all(m.id))} من الأبناء والأحفاد</T> : null}
          </View>
        </Pressable>
        {children.length ? (
          <Pressable onPress={() => setOpen(!open)} hitSlop={10} accessibilityLabel={open ? 'طي' : 'توسيع'}
            style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={open ? 'up' : 'down'} size={16} color={c.accent} />
          </Pressable>
        ) : null}
      </Row>
      {open ? children.map((k) => <Node key={k.id} m={k} kids={kids} depth={depth + 1} avatars={avatars} meId={meId} />) : null}
    </View>
  );
}
