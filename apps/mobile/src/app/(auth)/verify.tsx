import { VERIFY_REASON_TEXT, type VerifyResult } from '@albuomar/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Icon } from '@/components/icon';
import { RegSteps } from '@/components/reg-steps';
import { Button, Card, Header, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { faceImageFrom, previewDecision, setReg, useReg } from '@/lib/registration';
import { useTheme } from '@/lib/theme';
import { errorText } from '@/lib/util';

export default function Verify() {
  const { c, status } = useTheme();
  const reg = useReg();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(!reg.read);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!reg.cardImage) {
      router.replace('/scan-id');
      return;
    }
    if (reg.read && reg.faceImage) return;
    let alive = true;
    setBusy(true);
    setErr(null);
    (async () => {
      try {
        const read = await api().readIdCard(reg.cardImage!, { demoName: reg.typedName });
        const face = read.isIdCard && reg.cardPixels ? await faceImageFrom(reg.cardPixels, read.faceBox) : null;
        if (alive) setReg({ read, faceImage: face?.faceImage ?? null, faceSmall: face?.faceSmall ?? null });
      } catch (e) {
        if (alive) setErr(errorText(e));
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (busy) {
    return (
      <Screen scroll={false} edges={['top', 'bottom']}>
        <Header title="نقرأ الهوية" />
        <RegSteps at={2} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <ActivityIndicator color={c.accent} size="large" />
          <T weight="bold" size={17}>نقرأ الاسم من الهوية ونطابقه بالقائمة…</T>
          <T dim size={14}>قد تستغرق بضع ثوانٍ</T>
        </View>
      </Screen>
    );
  }

  if (err) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="تعذّرت القراءة" />
        <RegSteps at={2} />
        <Card style={{ gap: 8 }}>
          <T weight="bold" size={16}>لم نتمكن من الاتصال لقراءة الهوية</T>
          <T dim size={14}>{err}</T>
        </Card>
        <Button title="أعد المحاولة" icon="refresh" onPress={() => setAttempt((n) => n + 1)} />
        <Button
          title="تابع بدون قراءة (يراجعها المسؤول)"
          variant="secondary"
          onPress={() => { setReg({ read: { isIdCard: true, card: null, faceBox: null } }); router.push('/credentials'); }}
        />
      </Screen>
    );
  }

  const read = reg.read;
  if (read && !read.isIdCard) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="هذه ليست الهوية الوطنية" />
        <RegSteps at={2} />
        {reg.cardImage ? <CardThumb uri={reg.cardImage} /> : null}
        <Card style={{ gap: 6 }}>
          <T size={15}>لم نتعرف على الصورة كوجه أمامي للبطاقة الوطنية العراقية الموحدة.</T>
          <T dim size={13}>صوّر الوجه الذي فيه صورتك واسمك، بإضاءة جيدة ومن دون انعكاس.</T>
        </Card>
        <View style={{ flex: 1 }} />
        <Button title="أعد التصوير" icon="camera" onPress={() => { setReg({ cardImage: null, cardPixels: null, read: null, faceImage: null, faceSmall: null }); router.replace('/scan-id'); }} />
      </Screen>
    );
  }

  const v = previewDecision(reg.typedName, read);
  const readName = read?.card ? `${read.card.first} ${read.card.father} ${read.card.grandfather}` : null;
  const fixName = v.reasons.includes('typed_card_mismatch');

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="التحقق" subtitle="راجع ما قرأناه من هويتك" />
      <RegSteps at={2} />

      <Animated.View entering={FadeInDown.duration(260)}>
        <Card style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          {reg.faceImage ? (
            <Image source={{ uri: reg.faceImage }} style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.line }} accessibilityLabel="صورتك من الهوية" />
          ) : (
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="user" size={36} color={c.ink3} />
            </View>
          )}
          <View style={{ flex: 1, gap: 6 }}>
            <Line label="كتبتَ" value={reg.typedName} />
            <Line label="في الهوية" value={readName ?? 'لم يُقرأ'} dim={!readName} />
            {read?.simulated ? (
              <View style={{ alignSelf: 'flex-start', backgroundColor: c.soft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
                <T size={11} weight="bold" color={c.softInk}>قراءة تجريبية (بلا خادم)</T>
              </View>
            ) : null}
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(80).duration(260)}>
        <Outcome v={v} />
      </Animated.View>

      {v.reasons.length ? (
        <Card style={{ gap: 8 }}>
          {v.reasons.map((r) => (
            <View key={r} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 9, backgroundColor: status.partial.ink }} />
              <T size={14} style={{ flex: 1 }}>{VERIFY_REASON_TEXT[r]}</T>
            </View>
          ))}
        </Card>
      ) : null}

      <View style={{ flex: 1 }} />
      {v.decision === 'reject' ? (
        <>
          {fixName || v.reasons.includes('typed_incomplete') ? <Button title="عدّل الاسم المكتوب" icon="edit" onPress={() => router.dismissTo('/name')} /> : null}
          <Button title="أعد تصوير الهوية" icon="camera" variant={fixName ? 'secondary' : 'primary'}
            onPress={() => { setReg({ cardImage: null, cardPixels: null, read: null, faceImage: null, faceSmall: null }); router.dismissTo('/scan-id'); }} />
          {v.reasons.includes('not_in_roster') ? (
            <Button title="أرسل الطلب للمسؤول رغم ذلك" variant="ghost" onPress={() => router.push('/credentials')} />
          ) : null}
        </>
      ) : (
        <Button title="التالي: رقمك والرمز السري" icon="lock" onPress={() => router.push('/credentials')} />
      )}
    </Screen>
  );
}

function Line({ label, value, dim }: { label: string; value: string; dim?: boolean }) {
  return (
    <View>
      <T dim size={12}>{label}</T>
      <T weight="bold" size={16} dim={dim}>{value}</T>
    </View>
  );
}

function Outcome({ v }: { v: VerifyResult }) {
  const { status } = useTheme();
  const tone = v.decision === 'approve' ? status.paid : v.decision === 'review' ? status.partial : status.unpaid;
  const title = {
    approve: 'مطابق — سيُفعَّل حسابك مباشرة',
    review: 'سيراجع المسؤول طلبك',
    reject: 'لا يمكن إكمال التسجيل هكذا',
  }[v.decision];
  const body = {
    approve: 'اسمك في الهوية يطابق اسماً في قائمة البو عمر.',
    review: 'يصل طلبك للشيخ أو المسؤول ليتأكد منه، ويصلك إشعار عند القبول.',
    reject: 'راجع السبب أدناه، ثم عدّل الاسم أو أعد تصوير الهوية.',
  }[v.decision];
  return (
    <Card style={{ backgroundColor: tone.bg, borderColor: tone.bg, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={v.decision === 'approve' ? 'check' : v.decision === 'review' ? 'clock' : 'close'} size={20} color={tone.ink} />
        <T weight="bold" size={16} color={tone.ink}>{title}</T>
      </View>
      <T size={14} color={tone.ink}>{body}</T>
    </Card>
  );
}

function CardThumb({ uri }: { uri: string }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: c.line }}>
      <Image source={{ uri }} style={{ width: '100%', aspectRatio: 1.586 }} resizeMode="contain" />
    </View>
  );
}
