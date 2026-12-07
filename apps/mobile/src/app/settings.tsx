import { pinProblem } from '@albuomar/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { lockEnabled, setLockEnabled } from '@/components/app-lock';
import { PinInput } from '@/components/pin-input';
import { Sheet } from '@/components/sheet';
import { Toggle } from '@/components/toggle';
import { Button, Card, Divider, Header, ListItem, Screen, Segmented, T } from '@/components/ui';
import { api, isMock, resetMock } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { pushDisabled, registerPush, setPushDisabled } from '@/lib/push';
import { useSession } from '@/lib/session';
import { useTheme, type ThemeMode } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/util';

export default function Settings() {
  const { mode, setMode, fontScale, setLargeText, status } = useTheme();
  const { signOut } = useSession();
  const [push, setPush] = useState(true);
  const [lock, setLock] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => {
    pushDisabled().then((off) => setPush(!off));
    lockEnabled().then(setLock);
  }, []);

  return (
    <Screen>
      <Header title="الإعدادات" />
      <Card style={{ gap: 10 }}>
        <T weight="bold" size={16}>المظهر</T>
        <Segmented<ThemeMode> value={mode} onChange={setMode} options={[{ key: 'system', label: 'تلقائي' }, { key: 'light', label: 'فاتح' }, { key: 'dark', label: 'غامق' }]} />
        <Divider />
        <Toggle title="الخط الكبير" subtitle="يكبّر كل النصوص لقراءة أسهل" value={fontScale > 1} onChange={setLargeText} />
      </Card>
      <Card>
        <Toggle title="الإشعارات" subtitle="المبالغ الجديدة والوصولات والأخبار" value={push} onChange={async (v) => {
          setPush(v);
          // طلب الإذن أولاً: المتصفح (خاصة الآيفون) يقبله فقط مباشرة بعد الضغطة
          const r = v ? await registerPush() : null;
          await setPushDisabled(!v);
          if (r?.result === 'denied') Alert.alert('الإشعارات مرفوضة', 'اسمح للتطبيق بالإشعارات من إعدادات الهاتف.');
          else if (r?.result === 'needs-install') Alert.alert('ثبّت التطبيق أولاً', 'في الآيفون تعمل الإشعارات بعد تثبيت التطبيق: من Safari اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وافتحه من هناك.');
        }} />
        {Platform.OS !== 'web' ? (
          <>
            <Divider />
            <Toggle title="القفل بالبصمة" subtitle="يُطلب عند فتح التطبيق" value={lock} onChange={async (v) => {
              const ok = await setLockEnabled(v);
              if (ok) setLock(v);
              else if (v) Alert.alert('لم يُفعَّل القفل', 'تأكد أن البصمة أو قفل الوجه مفعّل في الهاتف.');
            }} />
          </>
        ) : null}
      </Card>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="lock" title="تغيير الرمز السري" onPress={() => setPinOpen(true)} />
        <Divider />
        <ListItem icon="logout" title="تسجيل الخروج" danger onPress={() => Alert.alert('تسجيل الخروج؟', 'تحتاج رقمك ورمزك للدخول مرة أخرى.', [
          { text: 'إلغاء', style: 'cancel' },
          { text: 'خروج', style: 'destructive', onPress: () => signOut().then(() => router.replace('/welcome')) },
        ])} />
      </Card>
      {isMock() ? (
        <Card tone="soft" style={{ gap: 8 }}>
          <T weight="bold" size={14}>نسخة تجريبية</T>
          <T size={13}>البيانات تجريبية ومحفوظة على هذا الجهاز فقط.</T>
          <Button small variant="secondary" title="إعادة البيانات التجريبية" icon="refresh" onPress={() => Alert.alert('إعادة البيانات؟', 'تُمسح كل التجارب وتعود البيانات الأولى.', [
            { text: 'إلغاء', style: 'cancel' },
            { text: 'إعادة', style: 'destructive', onPress: () => { resetMock(); } },
          ])} />
        </Card>
      ) : null}
      <PinSheet visible={pinOpen} onClose={() => setPinOpen(false)} errColor={status.unpaid.ink} />
    </Screen>
  );
}

function PinSheet({ visible, onClose, errColor }: { visible: boolean; onClose: () => void; errColor: string }) {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    const p = pinProblem(next);
    if (p) return setErr(p);
    if (next !== again) return setErr('الرمزان الجديدان غير متطابقين');
    setBusy(true);
    try {
      await api().changePin(old, next);
      onClose();
      setOld(''); setNext(''); setAgain('');
      toast({ title: 'تغيّر الرمز السري', tone: 'ok', icon: 'lock' });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose}>
      <T display size={22}>تغيير الرمز السري</T>
      <View style={{ gap: 6 }}><T weight="bold" size={14}>الرمز الحالي</T><PinInput value={old} onChange={setOld} /></View>
      <View style={{ gap: 6 }}><T weight="bold" size={14}>الرمز الجديد</T><PinInput value={next} onChange={setNext} /></View>
      <View style={{ gap: 6 }}><T weight="bold" size={14}>أعد الرمز الجديد</T><PinInput value={again} onChange={setAgain} /></View>
      {err ? <T size={13} color={errColor}>{err}</T> : null}
      <Button title="حفظ" onPress={save} loading={busy} />
    </Sheet>
  );
}
