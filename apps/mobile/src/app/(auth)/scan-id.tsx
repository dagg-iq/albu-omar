import { analyzeFrame, CaptureGate, CARD_RATIO, FRAME_HINT_TEXT, type FrameHint, type Quad, type Rect } from '@albuomar/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Linking, Platform, Pressable, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';
import { Icon } from '@/components/icon';
import { tap } from '@/components/motion';
import { RegSteps } from '@/components/reg-steps';
import { Button, Card, Header, IconButton, ProgressBar, Screen, T } from '@/components/ui';
import { decodeImage } from '@/lib/image-io';
import { ANALYSIS_W, processCapture, setReg, useReg } from '@/lib/registration';
import { useTheme } from '@/lib/theme';
import { errorText } from '@/lib/util';

/** على الهاتف كل إطار تحليل صورة كاملة (أبطأ)، فيكفي إطاران ثابتان */
const NEED = Platform.OS === 'web' ? 3 : 2;
/** عتبة الحدة لصورة التحليل (٣٢٠ بكسل): أقل من الاختبار الصناعي لأن ضغط JPEG ينعّم الصورة */
const MIN_SHARP = 35;

type Phase = 'camera' | 'processing' | 'preview';

export default function ScanId() {
  const reg = useReg();
  const [phase, setPhase] = useState<Phase>(reg.cardImage ? 'preview' : 'camera');
  const [err, setErr] = useState<string | null>(null);

  const accept = async (uri: string, guideFrac: Rect | null) => {
    setPhase('processing');
    setErr(null);
    try {
      const out = await processCapture(uri, guideFrac);
      setReg({ ...out, read: null, faceImage: null, faceSmall: null });
      setPhase('preview');
    } catch (e) {
      setErr(errorText(e));
      setPhase('camera');
    }
  };

  const pickFromGallery = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false });
    if (!r.canceled && r.assets[0]) accept(r.assets[0].uri, null);
  };

  if (phase === 'processing') return <Processing />;
  if (phase === 'preview' && reg.cardImage) {
    return (
      <Preview
        image={reg.cardImage}
        detected={reg.detected}
        onRetake={() => { setReg({ cardImage: null, cardPixels: null, read: null, faceImage: null, faceSmall: null }); setPhase('camera'); }}
        onNext={() => router.push('/verify')}
      />
    );
  }
  return <CameraStep onShot={accept} onGallery={pickFromGallery} error={err} />;
}

// ─────────────────────────────────────────────────────────── الكاميرا والإطار الذكي

function CameraStep({ onShot, onGallery, error }: {
  onShot: (uri: string, guideFrac: Rect | null) => void; onGallery: () => void; error: string | null;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [perm, requestPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [view, setView] = useState<{ w: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [torch, setTorch] = useState(false);
  const [hint, setHint] = useState<FrameHint>('no_card');
  const [found, setFound] = useState<Quad | null>(null);
  // آخر تحويل بين الشاشة والصورة (العرض بأسلوب cover) — ليُرسل الإطار بإحداثيات الصورة عند الضغط اليدوي
  const lastMap = useRef<{ s: number; ox: number; oy: number; iw: number; ih: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const [slow, setSlow] = useState(false);
  const shooting = useRef(false);

  // الإطار الموجّه بإحداثيات الشاشة: ٨٦٪ من العرض، بنسبة البطاقة، فوق المنتصف قليلاً
  const guide: Rect | null = view ? (() => {
    const w = Math.min(view.w * 0.86, 560);
    const h = w / CARD_RATIO;
    return { x: (view.w - w) / 2, y: view.h * 0.44 - h / 2, w, h };
  })() : null;

  const shoot = async (guideFrac: Rect | null) => {
    if (!cam.current || shooting.current) return;
    shooting.current = true;
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.92, shutterSound: false });
      if (pic?.uri) onShot(pic.uri, guideFrac);
    } catch (e) {
      setFailed(errorText(e));
    } finally {
      shooting.current = false;
    }
  };

  // حلقة التحليل: لقطة منخفضة الجودة ← تصغير ← إيجاد الحواف والحدة والانعكاس ← بوابة الثبات
  useEffect(() => {
    if (!ready || !view || !guide) return;
    let alive = true;
    const gate = new CaptureGate(NEED);
    const started = Date.now();
    (async () => {
      while (alive) {
        if (shooting.current || !cam.current) { await sleep(200); continue; }
        try {
          const pic = await cam.current.takePictureAsync({ quality: 0.3, shutterSound: false, skipProcessing: Platform.OS === 'web' });
          if (!alive || !pic?.uri) break;
          const img = await decodeImage(pic.uri, ANALYSIS_W);
          // الصورة تُعرض بأسلوب «cover»: نحوّل الإطار من الشاشة إلى الصورة
          const s = Math.max(view.w / img.width, view.h / img.height);
          const ox = (view.w - img.width * s) / 2;
          const oy = (view.h - img.height * s) / 2;
          const g = { x: (guide.x - ox) / s, y: (guide.y - oy) / s, w: guide.w / s, h: guide.h / s };
          lastMap.current = { s, ox, oy, iw: img.width, ih: img.height };
          const a = analyzeFrame(img, { guide: g, minSharpness: MIN_SHARP });
          if (!alive) break;
          setHint(a.hint);
          setFound(a.quad ? (a.quad.map((p) => ({ x: p.x * s + ox, y: p.y * s + oy })) as Quad) : null);
          const pass = gate.push(a);
          setProgress(gate.progress());
          if (Date.now() - started > 12000) setSlow(true);
          if (pass) {
            tap('success');
            // نفس الإطار الذي حُلّل فيه، بنسب الصورة: المعالجة تعيد اكتشاف الزوايا في الصورة الكاملة
            await shoot({ x: g.x / img.width, y: g.y / img.height, w: g.w / img.width, h: g.h / img.height });
            break;
          }
        } catch {
          await sleep(400);
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, view?.w, view?.h]);

  if (!perm) return <Screen scroll={false}><View /></Screen>;
  if (!perm.granted || failed) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header title="صورة الهوية" />
        <RegSteps at={1} />
        <Card style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
          <Icon name="camera" size={40} color={c.accent} />
          <T weight="bold" size={17} center>{failed ? 'تعذّر تشغيل الكاميرا' : 'نحتاج الكاميرا لتصوير الهوية'}</T>
          <T dim center size={14}>{failed ?? 'تُستعمل الكاميرا هنا فقط، ولا تُحفظ الصورة على هاتفك.'}</T>
        </Card>
        {!failed ? (
          <Button
            title={perm.canAskAgain ? 'السماح بالكاميرا' : 'افتح الإعدادات'}
            icon="camera"
            onPress={() => (perm.canAskAgain ? requestPerm() : Linking.openSettings())}
          />
        ) : null}
        <Button title="اختر صورة الهوية من المعرض" icon="image" variant="secondary" onPress={onGallery} />
        {error ? <T center color={c.ink2}>{error}</T> : null}
      </Screen>
    );
  }

  const ok = hint === 'ok';
  const tone = ok ? c.goldBright : '#FFFFFF';
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={(e: LayoutChangeEvent) => setView({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <CameraView
        ref={cam}
        style={{ position: 'absolute', inset: 0 } as never}
        facing="back"
        enableTorch={torch}
        animateShutter={false}
        autofocus="on"
        onCameraReady={() => setReady(true)}
        onMountError={(e) => setFailed(e.message || 'لا توجد كاميرا متاحة')}
      />
      {guide ? <Mask guide={guide} /> : null}
      {guide ? <GuideCorners guide={guide} color={tone} /> : null}
      {found && guide ? (
        <Svg pointerEvents="none" style={{ position: 'absolute', inset: 0 } as never} width="100%" height="100%">
          <Polygon
            points={found.map((p) => `${p.x},${p.y}`).join(' ')}
            fill={ok ? 'rgba(201,162,74,0.12)' : 'none'}
            stroke={ok ? c.goldBright : 'rgba(255,255,255,0.6)'}
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        </Svg>
      ) : null}

      {/* الشريط العلوي */}
      <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton name="back" label="رجوع" onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <T weight="bold" size={17} color="#fff">صوّر وجه الهوية</T>
          <T size={12} color="rgba(255,255,255,0.75)">الخطوة ٢ من ٤</T>
        </View>
        {Platform.OS !== 'web' ? <IconButton name="flash" label={torch ? 'إطفاء الضوء' : 'تشغيل الضوء'} filled={torch} onPress={() => setTorch((t) => !t)} /> : null}
      </View>

      {/* التوجيه */}
      {guide ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: guide.y + guide.h + 18, left: 24, right: 24, alignItems: 'center', gap: 10 }}>
          <Animated.View key={hint} entering={FadeIn.duration(160)} style={{ backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
            <T weight="bold" size={15} color={tone} center>{ready ? FRAME_HINT_TEXT[hint] : 'تشغيل الكاميرا…'}</T>
          </Animated.View>
          <View style={{ width: 140 }}>
            <ProgressBar value={progress} color={c.goldBright} track="rgba(255,255,255,0.25)" height={4} />
          </View>
        </View>
      ) : null}

      {/* الأزرار السفلية */}
      <View style={{ position: 'absolute', bottom: insets.bottom + 20, left: 0, right: 0, alignItems: 'center', gap: 14 }}>
        {slow ? <T size={13} color="rgba(255,255,255,0.85)" center>لم يلتقط تلقائياً؟ اضغط زر التصوير بنفسك.</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 36 }}>
          <IconButton name="image" label="اختيار من المعرض" onPress={onGallery} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="التقاط الصورة"
            onPress={() => {
              tap('medium');
              if (!guide || !view) return shoot(null);
              const m = lastMap.current;
              if (!m) return shoot({ x: guide.x / view.w, y: guide.y / view.h, w: guide.w / view.w, h: guide.h / view.h });
              shoot({ x: (guide.x - m.ox) / m.s / m.iw, y: (guide.y - m.oy) / m.s / m.ih, w: guide.w / m.s / m.iw, h: guide.h / m.s / m.ih });
            }}
            style={({ pressed }) => ({
              width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff',
              alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1,
            })}>
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: slow ? c.goldBright : '#fff' }} />
          </Pressable>
          <View style={{ width: 44 }} />
        </View>
        {error ? <T size={13} color="#FFB4AB" center>{error}</T> : null}
      </View>
    </View>
  );
}

/** تعتيم ما خارج الإطار */
function Mask({ guide }: { guide: Rect }) {
  const dim = 'rgba(0,0,0,0.55)';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 } as never}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: guide.y, backgroundColor: dim }} />
      <View style={{ position: 'absolute', left: 0, right: 0, top: guide.y + guide.h, bottom: 0, backgroundColor: dim }} />
      <View style={{ position: 'absolute', left: 0, width: guide.x, top: guide.y, height: guide.h, backgroundColor: dim }} />
      <View style={{ position: 'absolute', left: guide.x + guide.w, right: 0, top: guide.y, height: guide.h, backgroundColor: dim }} />
    </View>
  );
}

/** زوايا الإطار الأربع */
function GuideCorners({ guide, color }: { guide: Rect; color: string }) {
  const L = 28;
  const W = 4;
  const corner = (left: boolean, top: boolean) => ({
    position: 'absolute' as const,
    left: left ? guide.x - 2 : guide.x + guide.w - L + 2,
    top: top ? guide.y - 2 : guide.y + guide.h - L + 2,
    width: L, height: L, borderColor: color,
    borderLeftWidth: left ? W : 0, borderRightWidth: left ? 0 : W,
    borderTopWidth: top ? W : 0, borderBottomWidth: top ? 0 : W,
    borderTopLeftRadius: left && top ? 12 : 0, borderTopRightRadius: !left && top ? 12 : 0,
    borderBottomLeftRadius: left && !top ? 12 : 0, borderBottomRightRadius: !left && !top ? 12 : 0,
  });
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 } as never}>
      <View style={corner(true, true)} />
      <View style={corner(false, true)} />
      <View style={corner(true, false)} />
      <View style={corner(false, false)} />
    </View>
  );
}

// ─────────────────────────────────────────────────────────── المعالجة والمعاينة

function Processing() {
  const { c } = useTheme();
  return (
    <Screen scroll={false} edges={['top', 'bottom']}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <ActivityIndicator color={c.accent} size="large" />
        <T weight="bold" size={17}>نقصّ الهوية ونحسّن وضوحها…</T>
        <T dim size={14}>لحظات</T>
      </View>
    </Screen>
  );
}

function Preview({ image, detected, onRetake, onNext }: { image: string; detected: boolean; onRetake: () => void; onNext: () => void }) {
  const { c } = useTheme();
  return (
    <Screen edges={['top', 'bottom']}>
      <Header title="هل الصورة واضحة؟" subtitle="تأكد أن الاسم مقروء ولا يوجد انعكاس ضوء عليه" />
      <RegSteps at={1} />
      <View style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <Image source={{ uri: image }} style={{ width: '100%', aspectRatio: CARD_RATIO }} resizeMode="contain" accessibilityLabel="صورة الهوية الملتقطة" />
      </View>
      {!detected ? (
        <Card tone="soft">
          <T size={13} color={c.softInk}>لم نتمكن من تحديد حواف البطاقة بدقة، فأخذنا منطقة الإطار كاملة. لا بأس إن كان الاسم واضحاً.</T>
        </Card>
      ) : null}
      <View style={{ flex: 1 }} />
      <Button title="نعم، واضحة — تابع" icon="check" onPress={onNext} />
      <Button title="أعد التصوير" icon="camera" variant="secondary" onPress={onRetake} />
    </Screen>
  );
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
