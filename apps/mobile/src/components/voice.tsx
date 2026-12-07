import { arDigits } from '@albuomar/shared';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync,
  useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Icon } from '@/components/icon';
import { PressScale, tap } from '@/components/motion';
import { T } from '@/components/ui';
import { Alert } from '@/lib/dialog';
import { useTheme } from '@/lib/theme';

/** أقصى طول للرسالة الصوتية */
const MAX_MS = 120_000;

export function fmtDuration(ms: number | null | undefined): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return arDigits(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}

/** ملف التسجيل ← data URL (يرفعه الخادم إلى التخزين الخاص بالمحادثة) */
async function toDataUrl(uri: string): Promise<string> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const url = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });
    // «audio/webm;codecs=opus» ← «audio/webm» (الخادم يقرأ النوع قبل ;base64 مباشرة)
    return url.replace(/^data:([^;,]+)[^,]*;base64,/, 'data:$1;base64,');
  }
  const { File } = await import('expo-file-system');
  return `data:audio/mp4;base64,${await new File(uri).base64()}`;
}

/**
 * شريط التسجيل: يبدأ فور ظهوره، مع مؤقت ونقطة حمراء نابضة، وحذف أو إرسال.
 * يتوقف تلقائياً عند دقيقتين ويُرسل.
 */
export function VoiceRecorder({ onSend, onCancel }: { onSend: (dataUrl: string, durationMs: number) => void; onCancel: () => void }) {
  const { c, status } = useTheme();
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const state = useAudioRecorderState(recorder, 200);
  const [ready, setReady] = useState(false);
  const done = useRef(false);
  const pulse = useSharedValue(1);
  const dot = useAnimatedStyle(() => ({ opacity: pulse.value }));

  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.25, { duration: 600 }), -1, true);
    let alive = true;
    (async () => {
      const p = await requestRecordingPermissionsAsync();
      if (!p.granted) {
        Alert.alert('الميكروفون', 'اسمح للتطبيق باستعمال الميكروفون لإرسال رسالة صوتية.');
        onCancel();
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!alive) return;
      recorder.record();
      tap('medium');
      setReady(true);
    })().catch(() => {
      Alert.alert('تعذّر التسجيل', 'لم نتمكن من تشغيل الميكروفون.');
      onCancel();
    });
    return () => {
      alive = false;
      if (!done.current) recorder.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (send: boolean) => {
    if (done.current) return;
    done.current = true;
    const ms = state.durationMillis;
    await recorder.stop().catch(() => {});
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    if (!send || !recorder.uri || ms < 700) return onCancel();
    try {
      onSend(await toDataUrl(recorder.uri), ms);
    } catch {
      Alert.alert('تعذّر الإرسال', 'لم نتمكن من قراءة التسجيل.');
      onCancel();
    }
  };

  useEffect(() => {
    if (state.durationMillis >= MAX_MS) finish(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.durationMillis]);

  return (
    <Animated.View entering={FadeIn.duration(120)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      <PressScale onPress={() => finish(false)} accessibilityLabel="حذف التسجيل" accessibilityRole="button"
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg, borderWidth: 1, borderColor: c.line }}>
        <Icon name="trash" size={20} color={status.unpaid.ink} />
      </PressScale>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, borderRadius: 22, backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, paddingHorizontal: 16 }}>
        <Animated.View style={[{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#D92D20' }, dot]} />
        <T weight="bold" size={15}>{fmtDuration(state.durationMillis)}</T>
        <T dim size={13} style={{ flex: 1 }}>{ready ? 'جارٍ التسجيل…' : 'تجهيز الميكروفون…'}</T>
      </View>
      <PressScale onPress={() => finish(true)} disabled={!ready} accessibilityLabel="إرسال الرسالة الصوتية" accessibilityRole="button"
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.5 }}>
        <Icon name="send" size={20} color={c.accentInk} />
      </PressScale>
    </Animated.View>
  );
}

/** فقاعة الرسالة الصوتية: تشغيل/إيقاف وشريط تقدم والمدة. الصوت لا يُحمَّل إلا عند أول تشغيل. */
export function VoiceBubble({ url, durationMs, mine }: { url: string; durationMs: number | null; mine: boolean }) {
  const { c } = useTheme();
  const player = useAudioPlayer(null);
  const st = useAudioPlayerStatus(player);
  const loaded = useRef(false);
  const total = st.duration > 0 ? st.duration * 1000 : durationMs ?? 0;
  const pos = st.currentTime * 1000;
  const progress = total > 0 ? Math.min(1, pos / total) : 0;
  const ink = mine ? c.bubbleMineInk : c.ink;

  useEffect(() => {
    if (st.didJustFinish) player.seekTo(0).catch(() => {});
  }, [st.didJustFinish, player]);

  const toggle = async () => {
    if (!loaded.current) {
      await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
      player.replace({ uri: url });
      loaded.current = true;
    }
    if (st.playing) player.pause();
    else player.play();
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200, paddingVertical: 2 }}>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={st.playing ? 'إيقاف' : 'تشغيل الرسالة الصوتية'} hitSlop={8}
        style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? 'rgba(255,255,255,0.18)' : c.soft }}>
        <Icon name={st.playing ? 'pause' : 'play'} size={18} color={mine ? c.bubbleMineInk : c.accent} />
      </Pressable>
      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: mine ? 'rgba(255,255,255,0.25)' : c.line, overflow: 'hidden', flexDirection: 'row' }}>
          <View style={{ width: `${progress * 100}%`, backgroundColor: mine ? c.bubbleMineInk : c.accent }} />
        </View>
        <Row2>
          <Icon name="mic" size={12} color={ink} />
          <T size={11} color={ink}>{fmtDuration(st.playing || pos > 0 ? pos : total)}</T>
        </Row2>
      </View>
    </View>
  );
}

function Row2({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: 0.8 }}>{children}</View>;
}
