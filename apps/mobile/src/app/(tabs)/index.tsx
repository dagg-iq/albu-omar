import { arDigits, canCollect, countOf, formatIQD, isStaff, POST_KIND_TEXT } from '@albuomar/shared';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { EventCard, Money } from '@/components/domain';
import { Icon, LogoMark } from '@/components/icon';
import { enter } from '@/components/motion';
import { Button, Card, ErrorBox, Header, IconButton, Loading, Row, Screen, SectionTitle, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useMyDues, useNotifications, usePosts, useProgress } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { dayMonth, firstName, fullDate, clock, greeting } from '@/lib/util';

export default function Home() {
  const { c } = useTheme();
  const me = useMe();
  const dues = useMyDues();
  const progress = useProgress();
  const posts = usePosts();
  const notes = useNotifications();
  const role = me.profile.role;
  const claims = useLoad(() => (canCollect(role) ? api().listClaims('pending') : Promise.resolve([])), [role], { topics: ['claims'] });
  const unreadNotes = (notes.data ?? []).filter((n) => !n.readAt).length;

  const open = (dues.data?.lines ?? []).filter((l) => l.event.status === 'published');
  const owing = open.filter((l) => l.remaining > 0);
  const nextGathering = (posts.data ?? [])
    .filter((p) => p.startsAt && Date.parse(p.endsAt ?? p.startsAt) > Date.now())
    .sort((a, b) => a.startsAt!.localeCompare(b.startsAt!))[0];
  const latest = (posts.data ?? []).find((p) => p.kind !== 'obituary' || p.id !== nextGathering?.id);

  const refresh = () => {
    dues.refresh();
    progress.reload();
    posts.reload();
  };

  return (
    <Screen onRefresh={refresh} refreshing={dues.refreshing}>
      <Header
        back={false}
        title={`${greeting()}، ${firstName(me.profile.displayName)}`}
        subtitle={fullDate(new Date().toISOString())}
        right={<IconButton name="bell" label="الإشعارات" badge={unreadNotes} onPress={() => router.push('/notifications')} />}
      />

      {dues.error ? <ErrorBox message={dues.error} onRetry={dues.refresh} /> : !dues.data ? <Loading /> : (
        <Animated.View entering={enter(0)}>
          <Card tone="hero" style={{ gap: 14, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: -26, bottom: -34, opacity: 0.12 }}>
              <LogoMark size={170} ink="#FFFFFF" dot={c.heroInk2} />
            </View>
            {me.member ? (
              <>
                <T size={14} weight="medium" color={c.heroInk2}>{dues.data.outstanding ? 'المستحق عليك الآن' : 'حسابك'}</T>
                {dues.data.outstanding ? (
                  <>
                    <Money amount={dues.data.outstanding} size={44} color={c.heroInk} />
                    <T size={14} color={c.heroInk}>
                      {owing.length === 1 ? `لمناسبة «${owing[0]!.event.title}»` : `من ${countOf(owing.length, 'مناسبة', 'مناسبتين', 'مناسبات')}`}
                    </T>
                  </>
                ) : (
                  <Row gap={10}>
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="check" size={22} color={c.heroInk2} strokeWidth={2.4} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <T display size={24} color={c.heroInk}>لا شيء عليك</T>
                      <T size={13} color={c.heroInk}>جزاك الله خيراً، كل مبالغك واصلة.</T>
                    </View>
                  </Row>
                )}
                {dues.data.credit ? <T size={13} color={c.heroInk2}>لك رصيد زائد: {formatIQD(dues.data.credit)}</T> : null}
                <Row gap={8}>
                  <Button title="كشف حسابي" small variant="secondary" icon="receipt" onPress={() => router.push('/dues')} style={{ backgroundColor: c.heroInk, borderWidth: 0 }} />
                  {dues.data.outstanding ? (
                    <Button title="أبلغ عن دفعة" small variant="ghost" color={c.heroInk} icon="hand" onPress={() => router.push(`/event/${owing[0]!.event.id}?claim=1`)} style={{ borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }} />
                  ) : null}
                </Row>
              </>
            ) : (
              <>
                <T size={14} weight="medium" color={c.heroInk2}>حساب إداري</T>
                <T display size={26} color={c.heroInk}>أنت خارج قائمة المبالغ</T>
                <T size={13} color={c.heroInk}>تدير التطبيق ولا تُحسب عليك حصص.</T>
              </>
            )}
          </Card>
        </Animated.View>
      )}

      {canCollect(role) ? (
        <Animated.View entering={enter(1)}>
          <Row gap={10}>
            <Card onPress={() => router.push('/collect')} style={{ flex: 1, gap: 6 }} tone="soft">
              <Icon name="coins" size={24} color={c.accent} />
              <T weight="bold" size={15} color={c.softInk}>تسجيل دفعة</T>
              <T size={12} color={c.softInk}>{isStaff(role) ? 'لكل الأفراد' : 'لأسرتك'}</T>
            </Card>
            <Card onPress={() => router.push('/claims')} style={{ flex: 1, gap: 6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Icon name="hand" size={24} color={c.accent} />
                {claims.data?.length ? (
                  <View style={{ minWidth: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
                    <T size={12} weight="bold" color={c.accentInk} style={{ lineHeight: 18 }}>{arDigits(claims.data.length)}</T>
                  </View>
                ) : null}
              </Row>
              <T weight="bold" size={15}>تبليغات الدفع</T>
              <T dim size={12}>{claims.data?.length ? 'بانتظار تأكيدك' : 'لا شيء ينتظر'}</T>
            </Card>
          </Row>
        </Animated.View>
      ) : null}

      {open.length ? (
        <>
          <SectionTitle title="المناسبات الجارية" action="الكل" onAction={() => router.push('/dues')} />
          {open.map((l, i) => (
            <Animated.View key={l.event.id} entering={enter(i + 2)}>
              <EventCard event={l.event} line={l} progress={progress.data?.find((p) => p.eventId === l.event.id)} />
            </Animated.View>
          ))}
        </>
      ) : null}

      {nextGathering ? (
        <>
          <SectionTitle title={nextGathering.kind === 'obituary' ? 'الفاتحة' : 'الموعد القادم'} />
          <Card onPress={() => router.push(`/post/${nextGathering.id}`)} style={{ gap: 8 }}>
            <T weight="bold" size={16}>{nextGathering.title}</T>
            <Row gap={16}>
              <Row gap={6}><Icon name="calendar" size={16} color={c.accent} /><T size={13}>{dayMonth(nextGathering.startsAt!)} · {clock(nextGathering.startsAt!)}</T></Row>
              {nextGathering.place ? <Row gap={6}><Icon name="map-pin" size={16} color={c.accent} /><T size={13} lines={1}>{nextGathering.place}</T></Row> : null}
            </Row>
          </Card>
        </>
      ) : null}

      {latest ? (
        <>
          <SectionTitle title="آخر الأخبار" action="الكل" onAction={() => router.push('/news')} />
          <Card onPress={() => router.push(`/post/${latest.id}`)} style={{ gap: 6 }}>
            <T size={12} weight="bold" color={c.gold}>{POST_KIND_TEXT[latest.kind]}</T>
            <T weight="bold" size={16}>{latest.title}</T>
            <T dim size={14} lines={3}>{latest.body}</T>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
