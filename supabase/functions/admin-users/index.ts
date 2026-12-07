// عمليات الحسابات التي تحتاج صلاحية الخادم (Auth Admin API). كل عملية تتحقق من دور صاحب الطلب أولاً.
// POST {action: 'reset_pin', profileId}                                ← {pin}   (المسؤولون)
// POST {action: 'create_staff', phone, displayName, role, memberId?, pin?} ← {profileId, pin}   (الشيخ والمدير)
// POST {action: 'purge_id_cards'}                                       ← {deleted}   (الشيخ والمدير، أو مهمة مجدولة بالسر CRON_SECRET)
import { handler, HttpError, json } from '../_shared/cors.ts';
import { normalizePhone, phoneToEmail, pinProblem, pinToPassword, randomPin } from '../_shared/pin.ts';
import { admin, audit, getCaller, isManager, type Role } from '../_shared/supabase.ts';

const ROLES: Role[] = ['owner', 'admin', 'treasurer', 'collector', 'member'];

Deno.serve(handler(async (req) => {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = body.action;

  if (action === 'purge_id_cards') {
    const cron = Deno.env.get('CRON_SECRET');
    const byCron = !!cron && req.headers.get('x-cron-secret') === cron;
    const caller = byCron ? null : await getCaller(req, { manager: true });
    const { data, error } = await admin.rpc('expired_id_cards');
    if (error) throw error;
    const rows = (data ?? []) as { id: string; card_key: string }[];
    if (rows.length) {
      const { error: rmError } = await admin.storage.from('id-cards').remove(rows.map((r) => r.card_key));
      if (rmError) throw rmError;
      await admin.rpc('forget_card_keys', { p_ids: rows.map((r) => r.id) });
      await audit(caller?.id ?? null, 'verification.purge', `حذف ${rows.length} صورة هوية بعد انتهاء مدة الحفظ`);
    }
    return json({ deleted: rows.length });
  }

  if (action === 'reset_pin') {
    const caller = await getCaller(req, { staff: true });
    const { data: target } = await admin.from('profiles').select('id, role, display_name').eq('id', String(body.profileId ?? '')).maybeSingle();
    if (!target) throw new HttpError(404, 'الحساب غير موجود', 'not_found');
    // لا يحصل أحد على رمز حساب أعلى منه
    if (target.role === 'owner' && caller.role !== 'owner') throw new HttpError(403, 'رمز الشيخ يغيّره الشيخ فقط', 'forbidden');
    if (target.role === 'admin' && !isManager(caller.role)) throw new HttpError(403, 'رمز المدير يغيّره الشيخ أو مدير', 'forbidden');
    const pin = randomPin();
    const { error } = await admin.auth.admin.updateUserById(target.id, { password: pinToPassword(pin) });
    if (error) throw error;
    await audit(caller.id, 'profile.reset_pin', `أعاد تعيين رمز ${target.display_name}`, target.id);
    return json({ pin });
  }

  if (action === 'create_staff') {
    const caller = await getCaller(req, { manager: true });
    const phone = normalizePhone(String(body.phone ?? ''));
    if (!phone) throw new HttpError(400, 'رقم الهاتف غير صحيح', 'invalid');
    const role = String(body.role ?? '') as Role;
    if (!ROLES.includes(role)) throw new HttpError(400, 'الدور غير صحيح', 'invalid');
    if (role === 'owner' && caller.role !== 'owner') throw new HttpError(403, 'دور الشيخ يغيّره الشيخ فقط', 'forbidden');
    const displayName = String(body.displayName ?? '').trim().slice(0, 120);
    if (!displayName) throw new HttpError(400, 'اكتب الاسم', 'invalid');
    const memberId = body.memberId == null ? null : Number(body.memberId);
    if (memberId !== null && !Number.isSafeInteger(memberId)) throw new HttpError(400, 'الفرد غير صحيح', 'invalid');
    const pin = body.pin ? String(body.pin) : randomPin();
    const bad = pinProblem(pin);
    if (bad) throw new HttpError(400, bad, 'invalid');
    const { data: created, error } = await admin.auth.admin.createUser({ email: phoneToEmail(phone), password: pinToPassword(pin), email_confirm: true });
    if (error || !created.user) {
      if (error && /already|exists|registered/i.test(error.message)) throw new HttpError(409, 'هذا الرقم مسجّل مسبقاً', 'conflict');
      throw error ?? new Error('createUser');
    }
    // الحساب أُنشئ «بانتظار الموافقة» بالمشغّل؛ نعتمده بالدور المطلوب
    const { error: upError } = await admin.from('profiles')
      .update({ role, status: 'approved', display_name: displayName, member_id: memberId }).eq('id', created.user.id);
    if (upError) {
      await admin.auth.admin.deleteUser(created.user.id);
      if (upError.code === '23505') throw new HttpError(409, 'هذا الفرد مرتبط بحساب آخر', 'conflict');
      throw upError;
    }
    await audit(caller.id, 'profile.create', `أنشأ حساباً (${role}): ${displayName}`, created.user.id);
    return json({ profileId: created.user.id, pin });
  }

  throw new HttpError(400, 'عملية غير معروفة', 'invalid');
}));
