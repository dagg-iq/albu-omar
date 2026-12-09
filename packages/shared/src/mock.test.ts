import { describe, expect, it } from 'vitest';
import { BackendError } from './backend';
import { DEMO_PIN, MockBackend, buildMockState } from './mock';
import { effectivePayments } from './model';

const NOW = Date.parse('2026-12-07T09:00:00Z');
const fresh = () => new MockBackend({ state: buildMockState(NOW), now: () => NOW });
const as = async (phone: string) => {
  const b = fresh();
  await b.signIn(phone, DEMO_PIN);
  return b;
};

describe('البيانات التجريبية', () => {
  it('ثابتة البذرة', () => {
    expect(JSON.stringify(buildMockState(NOW))).toBe(JSON.stringify(buildMockState(NOW)));
  });
  it('مجموع حصص كل مناسبة صحيح', () => {
    const st = buildMockState(NOW);
    const sum = (id: string) => st.dues.filter((d) => d.eventId === id).reduce((a, d) => a + d.amount, 0);
    const e3 = st.events.find((e) => e.id === 'ev_3')!;
    expect(sum('ev_3')).toBe(e3.amount + e3.surplus);
    expect(sum('ev_4')).toBe(6_000_000);
    expect(st.dues.filter((d) => d.eventId === 'ev_2' && d.amount).every((d) => d.amount === 10000)).toBe(true);
  });
});

describe('الدخول', () => {
  it('رمز خاطئ', async () => {
    await expect(fresh().signIn('07700000005', '000000')).rejects.toMatchObject({ code: 'bad_credentials' });
  });
  it('رقم بصيغة دولية', async () => {
    const s = await fresh().signIn('+9647700000005', DEMO_PIN);
    expect(s.member?.id).toBe(23);
    expect(s.scope).toBeNull();
  });
});

describe('خصوصية الفرد (لا يرى من دفع)', () => {
  it('لا يستلم دفعات غيره ولا مستحقاتهم', async () => {
    const b = await as('07700000005');
    const pays = await b.listPayments();
    expect(pays.length).toBeGreaterThan(0);
    expect(pays.every((p) => p.memberId === 23)).toBe(true);
    const dues = await b.listDues('ev_3');
    expect(dues).toHaveLength(1);
    expect(await b.getPayment('pay_1')).toBeNull();
  });
  it('لا يصل لقائمة الحسابات ولا الصندوق ولا الطلبات', async () => {
    const b = await as('07700000005');
    await expect(b.listProfiles()).rejects.toBeInstanceOf(BackendError);
    await expect(b.fund()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(b.listVerifications()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(b.recordPayment({ memberId: 23, eventId: 'ev_3', amount: 1000, method: 'cash' })).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('نسبة الجمع بلا أسماء، وتختفي إن أُطفئ الإعداد', async () => {
    const b = await as('07700000005');
    const pr = await b.eventProgress();
    expect(pr.find((x) => x.eventId === 'ev_3')!.percent).toBeGreaterThan(0);
    expect(Object.keys(pr[0]!).sort()).toEqual(['collected', 'eventId', 'members', 'paidCount', 'percent', 'totalDue']);
    const admin = await as('07700000001');
    await admin.updateSettings({ showCollectedPercent: false });
    const b2 = new MockBackend({ state: { ...admin.snapshot(), sessionId: b.snapshot().sessionId }, now: () => NOW });
    expect(await b2.eventProgress()).toEqual([]);
  });
  it('المناسبة السرية: لا تفاصيل للفرد', async () => {
    const b = await as('07700000005');
    const e4 = (await b.listEvents()).find((e) => e.id === 'ev_4')!;
    expect(e4.body).toBe('تفاصيل هذه المناسبة عند الشيخ.');
    expect((await b.listEvents()).some((e) => e.status === 'draft')).toBe(false);
  });
  it('كشف حسابي: الأولى واصلة والدية جزئية', async () => {
    const b = await as('07700000005');
    const d = await b.myDues();
    const by = (id: string) => d.lines.find((l) => l.event.id === id)!;
    expect(by('ev_1').status).toBe('paid');
    expect(by('ev_3').status).toBe('partial');
    expect(by('ev_4').status).toBe('unpaid');
    expect(d.outstanding).toBe(d.lines.reduce((a, l) => a + l.remaining, 0));
  });
});

describe('مسؤول الأسرة', () => {
  it('يسجّل لأسرته فقط', async () => {
    const b = await as('07700000004');
    const s = await b.session();
    expect(s!.scope).toEqual(['qasim']);
    const members = await b.listMembers();
    const mine = members.find((m) => m.branch === 'qasim' && m.id !== s!.member!.id)!;
    const other = members.find((m) => m.branch === 'khalil')!;
    await expect(b.recordPayment({ memberId: other.id, eventId: 'ev_3', amount: 1000, method: 'cash' })).rejects.toMatchObject({ code: 'forbidden' });
    const p = await b.recordPayment({ memberId: mine.id, eventId: 'ev_3', amount: 1000, method: 'cash' });
    expect(p.receivedBy).toBe('p_collector');
    expect((await b.listPayments()).every((x) => members.find((m) => m.id === x.memberId)!.branch === 'qasim')).toBe(true);
  });
});

describe('المال', () => {
  it('نشر مناسبة ← حصص صحيحة وإشعارات', async () => {
    const b = await as('07700000003');
    const e = await b.createEvent({ title: 'اختبار', body: '', mode: 'total', method: 'round_up', amount: 1_000_000, step: 1000, deadline: null, beneficiary: null, confidential: false });
    const parts = (await b.listMembers()).slice(0, 7).map((m, i) => ({ memberId: m.id, weight: i === 0 ? 0 : 1 }));
    const pub = await b.publishEvent(e.id, parts);
    expect(pub.status).toBe('published');
    const dues = await b.listDues(e.id);
    expect(dues.map((d) => d.amount)).toEqual([0, 167000, 167000, 167000, 167000, 167000, 167000]);
    expect(pub.surplus).toBe(2000);
    await expect(b.publishEvent(e.id, parts)).rejects.toMatchObject({ code: 'conflict' });
    await expect(b.updateEvent(e.id, { amount: 5 })).rejects.toMatchObject({ code: 'conflict' });
  });
  it('الدفعة: وصل تسلسلي، منع التكرار، وإلغاء بقيد عكسي', async () => {
    const b = await as('07700000003');
    const before = await b.fund();
    const p1 = await b.recordPayment({ memberId: 23, eventId: 'ev_4', amount: 5000, method: 'cash', clientId: 'x1' });
    const again = await b.recordPayment({ memberId: 23, eventId: 'ev_4', amount: 5000, method: 'cash', clientId: 'x1' });
    expect(again.id).toBe(p1.id);
    expect((await b.fund()).income).toBe(before.income + 5000);
    const rev = await b.reversePayment(p1.id, 'خطأ');
    expect(rev.reversesId).toBe(p1.id);
    expect(rev.receiptNo).toBe(p1.receiptNo + 1);
    expect((await b.fund()).income).toBe(before.income);
    await expect(b.reversePayment(p1.id, 'مرة ثانية')).rejects.toMatchObject({ code: 'conflict' });
    await expect(b.reversePayment(rev.id, 'x')).rejects.toMatchObject({ code: 'conflict' });
  });
  it('«دفعتُ» ← تأكيد ← دفعة', async () => {
    const m = await as('07700000005');
    const c = await m.createClaim({ eventId: 'ev_4', amount: 3000, toProfileId: 'p_treasurer' });
    await expect(m.createClaim({ eventId: 'ev_4', amount: 3000, toProfileId: null })).rejects.toMatchObject({ code: 'conflict' });
    const t = new MockBackend({ state: { ...m.snapshot(), sessionId: 'p_treasurer' }, now: () => NOW });
    const done = await t.resolveClaim(c.id, true);
    expect(done.status).toBe('confirmed');
    const pay = (await t.listPayments({ memberId: 23 })).find((p) => p.id === done.paymentId)!;
    expect(pay.amount).toBe(3000);
  });
  it('رصيد الصندوق = الدفعات الفعّالة − المصروفات', async () => {
    const b = await as('07700000001');
    const st = b.snapshot();
    const f = await b.fund();
    expect(f.income).toBe(effectivePayments(st.payments).reduce((a, p) => a + p.amount, 0));
    expect(f.balance).toBe(f.income - f.expenses);
  });
});

describe('التسجيل', () => {
  it('مطابق تماماً ← قبول تلقائي وربط بالفرد', async () => {
    const b = fresh();
    const st = b.snapshot();
    const free = st.members.find((m) => !st.profiles.some((p) => p.memberId === m.id) && m.fullName.split(' ').length === 3)!;
    const [first, father, grandfather] = free.fullName.split(' ') as [string, string, string];
    const r = await b.register({ typedName: free.fullName, phone: '07811112222', pin: '246813', card: { first, father, grandfather }, cardImage: null, faceImage: 'face.jpg' });
    expect(r.profile.status).toBe('approved');
    expect(r.profile.memberId).toBe(free.id);
    expect(r.profile.avatarUrl).toBe('face.jpg');
    expect((await b.session())!.member!.id).toBe(free.id);
  });
  it('هوية غير مقروءة ← انتظار مراجعة ثم قبول المسؤول', async () => {
    const b = fresh();
    const r = await b.register({ typedName: 'سعد كريم ناصر', phone: '07811113333', pin: '246813', card: null, cardImage: null, faceImage: null });
    expect(r.profile.status).toBe('pending');
    await expect(b.myDues()).rejects.toMatchObject({ code: 'pending' });
    expect((await b.myVerification())!.reasons).toContain('card_unreadable');
    const a = new MockBackend({ state: { ...b.snapshot(), sessionId: 'p_owner' }, now: () => NOW });
    const st = a.snapshot();
    const free = st.members.find((m) => !st.profiles.some((p) => p.memberId === m.id))!;
    await a.decideVerification(r.verification.id, true, { memberId: free.id });
    const p = (await a.listProfiles()).find((x) => x.id === r.profile.id)!;
    expect(p.status).toBe('approved');
    expect(p.memberId).toBe(free.id);
  });
  it('رقم مكرر ورمز ضعيف', async () => {
    const b = fresh();
    await expect(b.register({ typedName: 'ا ب ج', phone: '07700000005', pin: '246813', card: null, cardImage: null, faceImage: null })).rejects.toMatchObject({ code: 'conflict' });
    await expect(b.register({ typedName: 'ا ب ج', phone: '07812345678', pin: '123456', card: null, cardImage: null, faceImage: null })).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('الدردشة', () => {
  it('الفرد يرى فرعه فقط، ولا يكتب في الإعلانات', async () => {
    const b = await as('07700000005');
    const s = await b.session();
    const cs = await b.listConversations();
    expect(cs[0]!.kind).toBe('announcements');
    expect(cs.filter((c) => c.kind === 'branch').every((c) => c.branch === s!.member!.branch)).toBe(true);
    await expect(b.sendMessage('c_ann', { body: 'مرحبا' })).rejects.toMatchObject({ code: 'forbidden' });
    const m = await b.sendMessage('c_tribe', { body: 'السلام عليكم' });
    expect((await b.listConversations()).find((c) => c.id === 'c_tribe')!.last!.id).toBe(m.id);
  });
  it('محادثة خاصة واحدة لكل شخصين', async () => {
    const b = await as('07700000005');
    const a = await b.openDirect('p_dev');
    expect(await b.openDirect('p_dev')).toBe(a);
  });
});

describe('الوسائط والمساحة (الخطة المجانية)', () => {
  it('الرسائل الأحدث فقط، أو رسائل محددة، مع تفاصيل التغيير', async () => {
    const b = await as('07700000005');
    const seen: { op?: string; messageId?: string }[] = [];
    b.subscribe((t, d) => { if (t === 'chat' && d) seen.push(d); });
    const all = await b.listMessages('c_tribe');
    const last = all.at(-1)?.createdAt ?? '2000-01-01T00:00:00Z';
    const m = await b.sendMessage('c_tribe', { body: 'جديدة' });
    expect(seen.at(-1)).toMatchObject({ op: 'insert', messageId: m.id });
    const fresh2 = await b.listMessages('c_tribe', undefined, { after: last });
    expect(fresh2.map((x) => x.id)).toContain(m.id);
    expect(fresh2.length).toBeLessThan(all.length + 1);
    await b.react(m.id, '👍');
    expect(seen.at(-1)).toMatchObject({ op: 'reaction', messageId: m.id });
    const one = await b.listMessages('c_tribe', undefined, { ids: [m.id] });
    expect(one).toHaveLength(1);
    expect(one[0]!.reactions['👍']).toHaveLength(1);
  });
  it('صورة بمعاينة، وإيقاف الصور يمنع الجديدة فقط', async () => {
    const admin = await as('07700000001');
    const img = await admin.sendMessage('c_tribe', { body: '', kind: 'image', mediaUrl: 'data:image/jpeg;base64,AAAA', thumbUrl: 'data:image/jpeg;base64,BB' });
    expect(img.thumbUrl).toBe('data:image/jpeg;base64,BB');
    expect(img.mediaKey).toBeTruthy();
    await admin.updateSettings({ chatImages: false });
    await expect(admin.sendMessage('c_tribe', { body: '', kind: 'image', mediaUrl: 'data:image/jpeg;base64,AAAA' })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(admin.sendMessage('c_tribe', { body: 'النص مسموح' })).resolves.toBeTruthy();
  });
  it('المساحة للشيخ والمدير فقط', async () => {
    const u = await (await as('07700000001')).storageUsage();
    expect(u.filesLimit).toBe(1024 ** 3);
    expect(u.percent).toBeGreaterThanOrEqual(0);
    await expect((await as('07700000005')).storageUsage()).rejects.toBeInstanceOf(BackendError);
  });
});
