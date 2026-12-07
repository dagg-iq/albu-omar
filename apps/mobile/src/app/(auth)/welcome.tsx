import { router } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { LogoMark } from '@/components/icon';
import { InstallHint } from '@/components/install-hint';
import { Button, Screen, T } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export default function Welcome() {
  const { c } = useTheme();
  return (
    <Screen scroll={false} edges={['top', 'bottom']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Animated.View entering={FadeInDown.duration(320)}>
          <LogoMark size={112} ink={c.accent} dot={c.goldBright} />
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(80).duration(320)} style={{ alignItems: 'center' }}>
          <T display size={52}>البو عمر</T>
          <T dim size={17} weight="medium">يدٌ واحدة<T color={c.goldBright} size={17}>.</T></T>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(160).duration(320)} style={{ marginTop: 22, gap: 10, maxWidth: 320 }}>
          <Feature text="ما عليك من مبالغ، بوضوح وخصوصية" />
          <Feature text="إشعار فوري عند كل مناسبة" />
          <Feature text="أخبار العشيرة ودردشتها في مكان واحد" />
        </Animated.View>
      </View>
      <Animated.View entering={FadeInDown.delay(240).duration(320)} style={{ gap: 10 }}>
        <InstallHint />
        <Button title="تسجيل جديد" icon="user-plus" onPress={() => router.push('/name')} />
        <Button title="لدي حساب" variant="secondary" onPress={() => router.push('/login')} />
        <T dim center size={12} style={{ marginTop: 4 }}>التطبيق خاص بأبناء البو عمر البالغين المدرجين في قائمة العشيرة.</T>
      </Animated.View>
    </Screen>
  );
}

function Feature({ text }: { text: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.goldBright }} />
      <T size={15}>{text}</T>
    </View>
  );
}
