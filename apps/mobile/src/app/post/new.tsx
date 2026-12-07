import { POST_KIND_TEXT, type PostKind } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Field, Header, Row, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/util';

/** نشر خبر سريع من الهاتف (للمسؤولين). الأدوات الكاملة في لوحة التحكم */
export default function NewPost() {
  const { status } = useTheme();
  const [kind, setKind] = useState<PostKind>('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const p = await api().createPost({ kind, title, body, place: place.trim() || null });
      toast({ title: 'نُشر الخبر', body: 'وصل إشعار لكل الأفراد.', tone: 'ok', icon: 'check' });
      router.replace(`/post/${p.id}`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Header title="نشر خبر" subtitle="يصل إشعار فوري لكل أبناء العشيرة" />
      <View style={{ gap: 6 }}>
        <T weight="bold" size={14}>النوع</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          {(Object.keys(POST_KIND_TEXT) as PostKind[]).map((k) => <Chip key={k} label={POST_KIND_TEXT[k]} active={kind === k} onPress={() => setKind(k)} />)}
        </Row>
      </View>
      <Field label="العنوان" value={title} onChangeText={setTitle} />
      <Field label="النص" value={body} onChangeText={setBody} multiline style={{ minHeight: 140 }} />
      {kind !== 'happy' ? <Field label="المكان (اختياري)" value={place} onChangeText={setPlace} placeholder="مضيف البو عمر" /> : null}
      {err ? <T color={status.unpaid.ink}>{err}</T> : null}
      <Button title="نشر" icon="send" onPress={save} loading={busy} disabled={!title.trim()} />
    </Screen>
  );
}
