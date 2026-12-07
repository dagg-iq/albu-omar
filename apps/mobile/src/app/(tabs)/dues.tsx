import { arDigits, formatIQD, PAYMENT_METHOD_TEXT } from '@albuomar/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { EventCard, Stat } from '@/components/domain';
import { Icon } from '@/components/icon';
import { enter } from '@/components/motion';
import { Card, Empty, ErrorBox, Header, ListItem, Loading, Row, Screen, SectionTitle, Segmented, T } from '@/components/ui';
import { api } from '@/lib/backend';
import { useEvents, useMyDues, useProgress } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';
import { dayMonth } from '@/lib/util';

type Filter = 'open' | 'all' | 'paid';

export default function Dues() {
  const { c, status } = useTheme();
  const me = useMe();
  const dues = useMyDues();
  const progress = useProgress();
  const events = useEvents();
  const pays = useLoad(() => api().myPayments(), [], { topics: ['payments'] });
  const [filter, setFilter] = useState<Filter>('open');

  if (!me.member) {
    return (
      <Screen>
        <Header back={false} title="المبالغ" />
        <Empty icon="wallet" title="حسابك إداري" body="أنت خارج قائمة المبالغ. لإدارة المناسبات والدفعات استعمل «تسجيل دفعة» أو لوحة التحكم." />
      </Screen>
    );
  }

  const lines = (dues.data?.lines ?? []).filter((l) =>
    filter === 'all' ? true : filter === 'open' ? l.remaining > 0 : l.status === 'paid' || l.status === 'exempt');
  const titleOf = (id: string | null) => (id ? events.data?.find((e) => e.id === id)?.title ?? 'مناسبة' : 'دفعة عامة');

  return (
    <Screen onRefresh={() => { dues.refresh(); pays.reload(); }} refreshing={dues.refreshing}>
      <Header back={false} title="المبالغ" subtitle="كشف حسابك الشخصي — لا يراه غيرك" />
      {dues.error ? <ErrorBox message={dues.error} onRetry={dues.refresh} /> : !dues.data ? <Loading /> : (
        <>
          <Row gap={8}>
            <Stat label="عليك الآن" value={formatIQD(dues.data.outstanding)} tone={dues.data.outstanding ? 'bad' : 'good'} />
            <Stat label="دفعت كلياً" value={formatIQD(dues.data.totalPaid)} />
          </Row>
          {dues.data.credit ? (
            <Card tone="soft"><T size={14} color={c.softInk}>لك رصيد زائد {formatIQD(dues.data.credit)} يُحسب من المناسبة القادمة.</T></Card>
          ) : null}
          <Segmented<Filter> value={filter} onChange={setFilter}
            options={[{ key: 'open', label: 'عليّ' }, { key: 'paid', label: 'واصل' }, { key: 'all', label: 'الكل' }]} />
          {lines.length ? lines.map((l, i) => (
            <Animated.View key={l.event.id} entering={enter(i)}>
              <EventCard event={l.event} line={l} progress={l.event.status === 'published' ? progress.data?.find((p) => p.eventId === l.event.id) : undefined} />
            </Animated.View>
          )) : (
            <Empty icon="check" title={filter === 'open' ? 'لا شيء عليك' : 'لا شيء هنا'} body={filter === 'open' ? 'كل مبالغك واصلة. جزاك الله خيراً.' : undefined} />
          )}

          <SectionTitle title="وصولاتي" />
          {!pays.data ? <Loading /> : pays.data.length ? (
            <Card style={{ paddingVertical: 4 }}>
              {pays.data.map((p, i) => (
                <View key={p.id} style={i ? { borderTopWidth: 1, borderTopColor: c.line } : undefined}>
                  <ListItem
                    icon={p.reversesId ? 'refresh' : 'receipt'}
                    title={p.reversesId ? `إلغاء الوصل` : formatIQD(p.amount)}
                    subtitle={`${titleOf(p.eventId)} · ${dayMonth(p.createdAt)} · ${PAYMENT_METHOD_TEXT[p.method]} · رقم ${arDigits(p.receiptNo)}`}
                    onPress={() => router.push(`/receipt/${p.id}`)}
                    right={p.reversesId ? <T size={12} color={status.unpaid.ink}>ملغى</T> : <Icon name="forward" size={18} color={c.ink3} />}
                  />
                </View>
              ))}
            </Card>
          ) : <T dim center>لا وصولات بعد.</T>}
        </>
      )}
    </Screen>
  );
}
