import { nameTokens, ROSTER } from '@albuomar/shared';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { RegSteps } from '@/components/reg-steps';
import { Button, Card, Field, Header, ListItem, Screen, T } from '@/components/ui';
import { getReg, resetReg, setReg } from '@/lib/registration';
import { useTheme } from '@/lib/theme';
import { searchByName } from '@/lib/util';

export default function NameStep() {
  const { c, status } = useTheme();
  const [name, setName] = useState(() => getReg().typedName);
  const [err, setErr] = useState<string | null>(null);
  const words = nameTokens(name).length;
  const suggestions = useMemo(
    () => (name.trim().length >= 2 ? searchByName(name, ROSTER, (r) => r.name, 5) : []),
    [name],
  );
  const exact = suggestions.some((s) => s.name === name.trim());

  const next = () => {
    if (words < 3) return setErr('اكتب اسمك الثلاثي: اسمك، ثم اسم أبيك، ثم اسم جدك.');
    if (getReg().typedName !== name.trim()) resetReg();
    setReg({ typedName: name.trim().replace(/\s+/g, ' ') });
    router.push('/scan-id');
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="تسجيل جديد" subtitle="نتحقق من أنك من أبناء البو عمر المدرجين في القائمة" />
      <RegSteps at={0} />
      <Field
        label="اسمك الثلاثي"
        value={name}
        onChangeText={(v) => { setName(v); setErr(null); }}
        placeholder="مثل: أحمد محمد عبد الله"
        autoCorrect={false}
        autoFocus
        returnKeyType="next"
        onSubmitEditing={next}
        hint="كما هو مكتوب في هويتك الوطنية."
      />
      {suggestions.length && !exact ? (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <T dim size={12} style={{ paddingHorizontal: 16, paddingTop: 12 }}>هل تقصد؟</T>
          {suggestions.map((s) => (
            <ListItem key={s.no} title={s.name} icon="user" onPress={() => { setName(s.name); setErr(null); }} />
          ))}
        </Card>
      ) : null}
      {err ? <T size={14} color={status.unpaid.ink}>{err}</T> : null}
      <View style={{ flex: 1 }} />
      <Card tone="soft" style={{ gap: 6 }}>
        <T weight="bold" size={14} color={c.softInk}>الخطوة التالية: صورة الهوية</T>
        <T size={13} color={c.softInk}>
          ستصوّر وجه هويتك الوطنية داخل إطار يلتقطها تلقائياً. نقرأ منها الاسم فقط للمطابقة، ونأخذ صورتك منها لحسابك. لا نحفظ الرقم الوطني.
        </T>
      </Card>
      <Button title="التالي" icon="idcard" onPress={next} disabled={!name.trim()} />
    </Screen>
  );
}
