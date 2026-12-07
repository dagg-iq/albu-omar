import { arDigits } from '@albuomar/shared';
import Constants from 'expo-constants';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { DeveloperCard } from '@/components/developer-card';
import { LogoMark } from '@/components/icon';
import { DownloadStatus, UpdatePrompt } from '@/components/update-sheet';
import { Button, Card, Header, Screen, T } from '@/components/ui';
import { Alert } from '@/lib/dialog';
import { otaInfo, useOtaUpdate } from '@/lib/ota';
import { useTheme } from '@/lib/theme';
import { checkForUpdate, currentBuild, SITE_URL, type UpdateInfo } from '@/lib/updater';
import { dayMonth } from '@/lib/util';

export default function About() {
  const { c } = useTheme();
  const ota = useOtaUpdate();
  const info = otaInfo();
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const version = Constants.expoConfig?.version ?? '1.0.0';

  const check = async () => {
    setChecking(true);
    try {
      const u = await checkForUpdate(true);
      if (u) setUpdate(u);
      else Alert.alert('لديك آخر نسخة', 'التطبيق محدّث.');
    } catch {
      Alert.alert('تعذّر الفحص', 'تأكد من الإنترنت ثم أعد المحاولة.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Screen>
      <Header title="عن التطبيق" />
      <View style={{ alignItems: 'center', gap: 4, paddingVertical: 10 }}>
        <LogoMark size={84} ink={c.accent} dot={c.goldBright} />
        <T display size={36}>البو عمر</T>
        <T dim>يدٌ واحدة.</T>
        <T dim size={13}>النسخة {version}{currentBuild ? ` (بناء ${arDigits(currentBuild)})` : ''}{info.createdAt ? ` · تحديث ${dayMonth(info.createdAt)}` : ''}</T>
      </View>
      <Card style={{ gap: 10 }}>
        <T weight="bold" size={16}>التحديثات</T>
        <T dim size={13}>
          التحديثات الصغيرة تُنزَّل وحدها في الخلفية وتعمل عند الفتح التالي. التحديث الكامل (نادر) يظهر هنا لتثبيته فوق النسخة الحالية دون فقد أي بيانات.
        </T>
        {ota.ready ? <Button title="تحديث جاهز — أعد التشغيل الآن" icon="refresh" onPress={ota.apply} /> : null}
        {Platform.OS === 'android' ? <Button title="ابحث عن تحديث" variant="secondary" icon="download" onPress={check} loading={checking} /> : (
          <T dim size={13}>{Platform.OS === 'web' ? 'نسخة الويب تتحدث تلقائياً.' : ''}</T>
        )}
        <DownloadStatus info={update} />
      </Card>
      <DeveloperCard />
      <Button title="شارك التطبيق" icon="share" variant="secondary" onPress={() => Share.share({ message: `تطبيق البو عمر — المبالغ والأخبار والدردشة في مكان واحد.${SITE_URL ? `\n${SITE_URL}` : ''}` }).catch(() => {})} />
      <T dim center size={11}>الخط: «ثمانية» — مستعمل وفق ترخيصه المنشور في موقع التطبيق.</T>
      <UpdatePrompt info={update} onClose={() => setUpdate(null)} />
    </Screen>
  );
}
