import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { fonts, useTheme } from '@/lib/theme';

const APath = Animated.createAnimatedComponent(Path);
const ACircle = Animated.createAnimatedComponent(Circle);

const FEATHER = 56; // حافة ناعمة للكشف (بدل خط حاد)
const smooth = Easing.bezier(0.33, 0, 0.15, 1);

/**
 * مقدمة التطبيق (~٢ ثانية):
 * ١. القوس الخارجي يُرسم  ٢. القوس الداخلي يتبعه (بيتٌ داخل بيت: المضيف والعشيرة)
 * ٣. النقطة الذهبية تسقط بارتداد خفيف  ٤. «البو عمر» يُكتب من اليمين لليسار بحافة ناعمة
 * ٥. «يدٌ واحدة.» تظهر تحته  ٦. خروج ناعم إلى التطبيق
 *
 * كل الحركة على خيط الواجهة، ولا تبدأ إلا بعد أن تختفي شاشة البداية الأصلية فعلاً.
 */
const OUTER = 250;
const INNER = 170;
export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { c } = useTheme();
  const outer = useSharedValue(0);
  const inner = useSharedValue(0);
  const dotY = useSharedValue(40);
  const dotR = useSharedValue(0);
  const write = useSharedValue(0);
  const nameY = useSharedValue(10);
  const tag = useSharedValue(0);
  const exit = useSharedValue(0);
  const [wordW, setWordW] = useState(0);
  const [animDone, setAnimDone] = useState(false);
  const started = useRef(false);
  const leaving = useRef(false);

  const start = () => {
    if (started.current) return;
    started.current = true;
    const out = Easing.out(Easing.cubic);
    outer.value = withTiming(1, { duration: 620, easing: smooth });
    inner.value = withDelay(220, withTiming(1, { duration: 560, easing: smooth }));
    dotR.value = withDelay(720, withTiming(9, { duration: 120 }));
    dotY.value = withDelay(720, withSpring(86, { damping: 11, stiffness: 190, mass: 0.6 }));
    write.value = withDelay(860, withTiming(1, { duration: 720, easing: smooth }));
    nameY.value = withDelay(860, withTiming(0, { duration: 720, easing: smooth }));
    tag.value = withDelay(1420, withTiming(1, { duration: 420, easing: out }, (fin) => {
      if (fin) runOnJS(setAnimDone)(true);
    }));
  };

  // نخفي شاشة البداية الأصلية عندما ترسم المقدمة أول إطار، ثم نبدأ بعد أن تختفي فعلاً
  const onFirstLayout = () => {
    SplashScreen.hideAsync().catch(() => {}).finally(() => setTimeout(start, 140));
  };
  useEffect(() => {
    // شبكة أمان: إن لم يصل حدث الرسم لأي سبب
    const t = setTimeout(start, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // الخروج عندما تنتهي الحركة (مع وقفة قصيرة للتأمل) ويكون التطبيق جاهزاً
  useEffect(() => {
    if (!animDone || !ready || leaving.current) return;
    leaving.current = true;
    exit.value = withDelay(260, withTiming(1, { duration: 340, easing: Easing.inOut(Easing.cubic) }, (fin) => {
      if (fin) runOnJS(onDone)();
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animDone, ready]);

  const outerProps = useAnimatedProps(() => ({ strokeDashoffset: OUTER * (1 - outer.value) }));
  const innerProps = useAnimatedProps(() => ({ strokeDashoffset: INNER * (1 - inner.value) }));
  const dot = useAnimatedProps(() => ({ cy: dotY.value, r: Math.max(0, dotR.value) }));
  const nameStyle = useAnimatedStyle(() => ({ transform: [{ translateY: nameY.value }] }));
  const maskStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -write.value * (wordW + FEATHER) }] }));
  const tagStyle = useAnimatedStyle(() => ({ opacity: tag.value, transform: [{ translateY: (1 - tag.value) * 6 }] }));
  const rootStyle = useAnimatedStyle(() => ({
    opacity: 1 - exit.value,
    transform: [{ scale: 1 + exit.value * 0.04 }],
  }));

  const onWord = (e: LayoutChangeEvent) => setWordW(Math.ceil(e.nativeEvent.layout.width));

  return (
    <Animated.View onLayout={onFirstLayout}
      style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', zIndex: 100 }, rootStyle]}>
      <Pressable onPress={() => { start(); setAnimDone(true); }} style={{ alignItems: 'center' }} accessibilityLabel="تخطي المقدمة">
        <Svg width={124} height={124} viewBox="0 0 120 120">
          <APath animatedProps={outerProps} d="M20 106V66Q20 28 60 12Q100 28 100 66V106" stroke={c.accent} strokeWidth={12}
            strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={[OUTER, OUTER]} />
          <APath animatedProps={innerProps} d="M40 106V72Q40 46 60 36Q80 46 80 72V106" stroke={c.accent} strokeWidth={12}
            strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={[INNER, INNER]} />
          <ACircle animatedProps={dot} cx={60} fill={c.goldBright} />
        </Svg>

        {/* الاسم: يُكتب من اليمين لليسار — قناع بلون الخلفية ينسحب بحافة متدرجة */}
        {/* direction ثابت ltr داخل هذه الحاوية فقط: حتى لا يقلب وضع RTL موضع القناع واتجاه حركته */}
        <Animated.View style={[{ overflow: 'hidden', marginTop: 2, direction: 'ltr' }, nameStyle]} onLayout={onWord}>
          <Text style={{ fontFamily: fonts.display, fontSize: 58, lineHeight: 104, paddingHorizontal: 30, paddingBottom: 6, color: c.ink, writingDirection: 'rtl', textAlign: 'center', opacity: wordW ? 1 : 0 }}>
            البو عمر
          </Text>
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: wordW + FEATHER, flexDirection: 'row' }, maskStyle]}>
            <View style={{ width: wordW, backgroundColor: c.bg }} />
            <Svg width={FEATHER} height="100%" style={{ marginLeft: -1 }}>
              <Defs>
                <LinearGradient id="feather" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={c.bg} stopOpacity={1} />
                  <Stop offset="1" stopColor={c.bg} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width={FEATHER} height="100%" fill="url(#feather)" />
            </Svg>
          </Animated.View>
        </Animated.View>

        <Animated.View style={[{ marginTop: 6 }, tagStyle]}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 17, lineHeight: 30, color: c.ink2, writingDirection: 'rtl' }}>
            يدٌ واحدة<Text style={{ color: c.goldBright }}>.</Text>
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}
