import { VERIFY_REASON_TEXT } from '@albuomar/shared';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Icon, LogoMark } from '@/components/icon';
import { Button, Card, Loading, Screen, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useSettings } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

/** بانتظار الموافقة (أو مرفوض / موقوف) */
export default function Pending() {
  const { c, status } = useTheme();
  const { session, refresh, signOut } = useSession();
  const v = useLoad(() => api().myVerification(), [], { topics: ['verifications'] });
  const st = session?.profile.status;
  const rejected = st === 'rejected';
  const blocked = st === 'blocked';
  const settings = useSettings();
  const phone = settings.data?.contactPhone;
  return (
    <Screen edges={['top', 'bottom']} onRefresh={() => { refresh(); v.reload(); }} refreshing={v.refreshing}>
      <View style={{ alignItems: 'center', gap: 10, paddingTop: 30 }}>
        <View style={{ width: 96, height: 96, borderRadius: 32, backgroundColor: rejected || blocked ? status.unpaid.bg : c.soft, alignItems: 'center', justifyContent: 'center' }}>
          {rejected || blocked ? <Icon name="close" size={40} color={status.unpaid.ink} /> : <LogoMark size={56} ink={c.accent} dot={c.goldBright} />}
        </View>
        <T display size={28} center>{rejected ? 'لم يُقبل طلبك' : blocked ? 'الحساب موقوف' : 'طلبك قيد المراجعة'}</T>
        <T dim center size={15} style={{ maxWidth: 340 }}>
          {rejected ? (v.data?.rejectNote ?? 'تواصل مع الشيخ أو المسؤول لمعرفة السبب.')
            : blocked ? 'تواصل مع الشيخ أو مسؤول التطبيق.'
              : 'سيراجع المسؤول اسمك وهويتك ويقبلك قريباً بإذن الله. يصلك إشعار فور القبول.'}
        </T>
      </View>
      {!v.data && v.loading ? <Loading /> : v.data && !rejected && v.data.reasons.length ? (
        <Card style={{ gap: 6 }}>
          <T weight="bold" size={14}>لماذا يحتاج مراجعة؟</T>
          {v.data.reasons.map((r) => <T key={r} dim size={14}>• {VERIFY_REASON_TEXT[r]}</T>)}
        </Card>
      ) : null}
      <Card style={{ gap: 4 }}>
        <T dim size={13}>الاسم المسجّل</T>
        <T weight="bold" size={16}>{session?.profile.displayName}</T>
        <T dim size={13}>{session?.profile.phone}</T>
      </Card>
      <Button title="تحديث الحالة" icon="refresh" variant="secondary" onPress={() => { refresh(); v.reload(); }} />
      {phone ? <Button title="اتصل بالمسؤول" icon="phone" variant="ghost" onPress={() => Linking.openURL(`tel:${phone}`)} /> : null}
      <Button title="خروج" variant="ghost" onPress={() => signOut().then(() => router.replace('/welcome'))} />
    </Screen>
  );
}
