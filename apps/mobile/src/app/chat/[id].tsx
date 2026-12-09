import { arDigits, isStaff, MEDIA, ROLE_TEXT, type ChatMessage, type SendMessageInput } from '@albuomar/shared';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatImage, ImageViewer } from '@/components/chat-media';
import { Icon } from '@/components/icon';
import { KeyboardView, PressScale, tap } from '@/components/motion';
import { Sheet, SheetItem } from '@/components/sheet';
import { VoiceBubble, VoiceRecorder } from '@/components/voice';
import { Avatar, Header, IconButton, Loading, Row, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { Alert } from '@/lib/dialog';
import { useChatMessages } from '@/lib/chat';
import { useConversations, useDirectory, useSettings } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { fonts, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { clock, dayMonth, errorText } from '@/lib/util';

const REACTIONS = ['👍', '❤️', '🤲', '😂', '😢'];

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useMe();
  const convs = useConversations();
  const dir = useDirectory();
  const msgs = useChatMessages(id);
  const settings = useSettings();
  const [viewing, setViewing] = useState<ChatMessage | null>(null);
  const cv = convs.data?.find((x) => x.id === id);
  const [text, setText] = useState('');
  const [reply, setReply] = useState<ChatMessage | null>(null);
  const [menu, setMenu] = useState<ChatMessage | null>(null);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const inputRef = useRef<TextInput>(null);

  const people = useMemo(() => new Map((dir.data ?? []).map((d) => [d.id, d])), [dir.data]);
  const list = useMemo(() => [...(msgs.data ?? [])].reverse(), [msgs.data]);
  const lastId = msgs.data?.at(-1)?.id;
  useEffect(() => { if (lastId) api().markRead(id).catch(() => {}); }, [id, lastId]);

  const readOnly = !!cv?.readOnly && !isStaff(me.profile.role);

  const send = async (input: Omit<SendMessageInput, 'replyToId'>) => {
    setSending(true);
    try {
      msgs.add(await api().sendMessage(id, { ...input, replyToId: reply?.id ?? null }));
      setText('');
      setReply(null);
      tap('light');
    } catch (e) {
      toast({ title: 'لم تُرسل الرسالة', body: errorText(e), tone: 'error' });
    } finally {
      setSending(false);
    }
  };

  const pickImage = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return;
    // نسختان: كاملة واضحة التفاصيل (تُنزَّل لمن يفتحها) ومعاينة صغيرة حادة للفقاعة — بلا تكبير لصورة أصغر
    const jpeg = async (width: number, quality: number) => {
      const out = await ImageManipulator.manipulateAsync(a.uri, a.width > width ? [{ resize: { width } }] : [],
        { compress: quality, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      return out.base64 ? `data:image/jpeg;base64,${out.base64}` : null;
    };
    try {
      const [full, thumb] = await Promise.all([jpeg(MEDIA.chatImage.width, MEDIA.chatImage.quality), jpeg(MEDIA.chatPreview.width, MEDIA.chatPreview.quality)]);
      if (!full) return toast({ title: 'تعذّر تجهيز الصورة', tone: 'error' });
      send({ body: '', kind: 'image', mediaUrl: full, thumbUrl: thumb });
    } catch {
      toast({ title: 'تعذّر تجهيز الصورة', tone: 'error' });
    }
  };
  const imagesOff = settings.data?.chatImages === false;

  const title = cv?.title ?? 'المحادثة';
  return (
    <KeyboardView style={{ flex: 1, backgroundColor: c.bg }} bottomInset={insets.bottom}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.line, backgroundColor: c.bg }}>
        <Header title={title} subtitle={cv ? (cv.kind === 'direct' ? 'محادثة خاصة' : `${arDigits(cv.size)} عضواً${cv.readOnly ? ' · للإعلانات فقط' : ''}`) : undefined} />
      </View>
      {msgs.loading ? <Loading spinner /> : (
        <FlatList
          inverted
          data={list}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 12, gap: 6 }}
          renderItem={({ item, index }) => {
            const older = list[index + 1];
            const newDay = !older || older.createdAt.slice(0, 10) !== item.createdAt.slice(0, 10);
            const sameSender = older && older.senderId === item.senderId && !newDay;
            return (
              <View>
                {newDay ? <T dim center size={12} style={{ marginVertical: 8 }}>{dayMonth(item.createdAt)}</T> : null}
                <Bubble m={item} mine={item.senderId === me.profile.id} showName={!sameSender && cv?.kind !== 'direct'}
                  sender={people.get(item.senderId)} replyTo={item.replyToId ? msgs.data?.find((x) => x.id === item.replyToId) : undefined}
                  myId={me.profile.id} onLong={() => !item.deletedAt && setMenu(item)} onReact={(e) => api().react(item.id, e).catch(() => {})}
                  onOpenImage={() => setViewing(item)} />
              </View>
            );
          }}
        />
      )}

      {readOnly ? (
        <View style={{ padding: 14, paddingBottom: insets.bottom + 14, borderTopWidth: 1, borderTopColor: c.line, alignItems: 'center' }}>
          <T dim size={13}>هذه القناة لإعلانات الشيخ والمسؤولين فقط.</T>
        </View>
      ) : (
        <View style={{ borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card, paddingHorizontal: 10, paddingTop: 8, paddingBottom: insets.bottom + 8, gap: 6 }}>
          {reply ? (
            <Row style={{ backgroundColor: c.soft, borderRadius: 12, padding: 8 }}>
              <View style={{ flex: 1 }}>
                <T size={12} weight="bold" color={c.accent}>ردّ على {people.get(reply.senderId)?.displayName.split(' ')[0] ?? ''}</T>
                <T size={13} lines={1} dim>{preview(reply)}</T>
              </View>
              <Pressable onPress={() => setReply(null)} hitSlop={10}><Icon name="close" size={18} color={c.ink2} /></Pressable>
            </Row>
          ) : null}
          {recording ? (
            <VoiceRecorder
              onCancel={() => setRecording(false)}
              onSend={(url, ms) => { setRecording(false); send({ body: '', kind: 'voice', mediaUrl: url, durationMs: ms }); }}
            />
          ) : (
          <Row gap={8} style={{ alignItems: 'flex-end' }}>
            {imagesOff ? null : <IconButton name="image" label="إرسال صورة" onPress={pickImage} size={44} />}
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={setText}
              placeholder="اكتب رسالة…"
              placeholderTextColor={c.ink3}
              multiline
              maxLength={4000}
              style={{ flex: 1, minHeight: 44, maxHeight: 130, borderRadius: 22, backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, paddingHorizontal: 16, paddingVertical: 10, fontFamily: fonts.regular, fontSize: 16, color: c.ink, writingDirection: 'rtl', textAlign: 'right' }}
            />
            {text.trim() ? (
              <PressScale onPress={() => send({ body: text })} disabled={sending} accessibilityLabel="إرسال" accessibilityRole="button"
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="send" size={20} color={c.accentInk} />
              </PressScale>
            ) : (
              <PressScale onPress={() => setRecording(true)} disabled={sending} accessibilityLabel="تسجيل رسالة صوتية" accessibilityRole="button"
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="mic" size={20} color={c.accentInk} />
              </PressScale>
            )}
          </Row>
          )}
        </View>
      )}

      <Sheet visible={!!menu} onClose={() => setMenu(null)}>
        <Row gap={8} style={{ justifyContent: 'center', paddingVertical: 6 }}>
          {REACTIONS.map((e) => (
            <PressScale key={e} onPress={() => { if (menu) api().react(menu.id, e).catch(() => {}); setMenu(null); }}
              style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
              <T size={24}>{e}</T>
            </PressScale>
          ))}
        </Row>
        {!readOnly ? <SheetItem icon="reply" label="ردّ" onPress={() => { setReply(menu); setMenu(null); inputRef.current?.focus(); }} /> : null}
        {menu?.kind === 'text' ? <SheetItem icon="copy" label="نسخ" onPress={() => { Clipboard.setStringAsync(menu.body); setMenu(null); toast({ title: 'نُسخت الرسالة', tone: 'ok', icon: 'copy' }); }} /> : null}
        {menu && menu.senderId !== me.profile.id ? <SheetItem icon="user" label="الملف الشخصي" onPress={() => { const p = people.get(menu.senderId); setMenu(null); if (p?.memberId) router.push(`/profile/${p.memberId}`); }} /> : null}
        {menu && (menu.senderId === me.profile.id || isStaff(me.profile.role)) ? (
          <SheetItem icon="trash" label="حذف الرسالة" danger onPress={() => {
            const m = menu;
            setMenu(null);
            Alert.alert('حذف الرسالة؟', 'تُحذف عند الجميع.', [{ text: 'إلغاء', style: 'cancel' }, { text: 'حذف', style: 'destructive', onPress: () => api().deleteMessage(m.id).catch((e) => Alert.alert('تعذّر الحذف', errorText(e))) }]);
          }} />
        ) : null}
      </Sheet>
      <ImageViewer m={viewing} onClose={() => setViewing(null)} />
    </KeyboardView>
  );
}

function Bubble({ m, mine, showName, sender, replyTo, myId, onLong, onReact, onOpenImage }: {
  m: ChatMessage; mine: boolean; showName: boolean; sender?: { displayName: string; avatarUrl: string | null; role: string }; replyTo?: ChatMessage;
  myId: string; onLong: () => void; onReact: (e: string) => void; onOpenImage: () => void;
}) {
  const { c } = useTheme();
  const reactions = Object.entries(m.reactions);
  const deleted = !!m.deletedAt;
  return (
    <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 6, alignItems: 'flex-end' }}>
      {!mine ? <View style={{ width: 30 }}>{showName ? <Avatar name={sender?.displayName ?? '؟'} url={sender?.avatarUrl} size={30} /> : null}</View> : null}
      <View style={{ maxWidth: '80%' }}>
        <Pressable onLongPress={onLong} delayLongPress={280}
          style={{
            backgroundColor: mine ? c.bubbleMine : c.bubbleOther, borderRadius: 18, paddingHorizontal: m.kind === 'image' ? 4 : 12, paddingVertical: m.kind === 'image' ? 4 : 8,
            borderWidth: mine ? 0 : 1, borderColor: c.line, borderTopRightRadius: !mine && showName ? 6 : 18, borderTopLeftRadius: mine ? 18 : 18,
          }}>
          {showName && !mine ? (
            <T size={12} weight="bold" color={c.accent} style={{ paddingHorizontal: m.kind === 'image' ? 8 : 0 }}>
              {sender?.displayName.split(' ').slice(0, 2).join(' ') ?? 'عضو'}{sender && sender.role !== 'member' ? ` · ${ROLE_TEXT[sender.role as keyof typeof ROLE_TEXT]}` : ''}
            </T>
          ) : null}
          {replyTo ? (
            <View style={{ borderRightWidth: 3, borderRightColor: mine ? c.heroInk2 : c.accent, paddingRight: 8, marginVertical: 4, opacity: 0.85 }}>
              <T size={12} color={mine ? c.bubbleMineInk : c.ink2} lines={2}>{preview(replyTo)}</T>
            </View>
          ) : null}
          {deleted ? <T size={14} color={mine ? c.bubbleMineInk : c.ink3} style={{ fontStyle: 'italic' }}>حُذفت هذه الرسالة</T>
            : m.kind === 'image' ? (
              <ChatImage m={m} mine={mine} onOpen={onOpenImage} />
            ) : m.kind === 'voice' && m.mediaUrl ? (
              <VoiceBubble url={m.mediaUrl} cacheKey={m.mediaKey} durationMs={m.durationMs} mine={mine} />
            ) : m.kind === 'voice' ? (
              <T size={13} color={mine ? c.bubbleMineInk : c.ink3}>🎤 انتهت مدة حفظ هذه الرسالة الصوتية</T>
            ) : <T size={15} color={mine ? c.bubbleMineInk : c.ink} selectable>{m.body}</T>}
          <T size={10} color={mine ? 'rgba(255,255,255,0.7)' : c.ink3} style={{ alignSelf: 'flex-start', paddingHorizontal: m.kind === 'image' ? 8 : 0 }}>{clock(m.createdAt)}</T>
        </Pressable>
        {reactions.length ? (
          <Row gap={4} style={{ marginTop: -6, paddingHorizontal: 8, alignSelf: mine ? 'flex-start' : 'flex-end' }}>
            {reactions.map(([e, who]) => (
              <Pressable key={e} onPress={() => onReact(e)} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: who.includes(myId) ? c.soft : c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 6, height: 24 }}>
                <T size={12}>{e}</T>
                {who.length > 1 ? <T size={11} dim>{arDigits(who.length)}</T> : null}
              </Pressable>
            ))}
          </Row>
        ) : null}
      </View>
    </View>
  );
}

function preview(m: ChatMessage) {
  return m.kind === 'image' ? '📷 صورة' : m.kind === 'voice' ? '🎤 رسالة صوتية' : m.body;
}
