import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { HttpError } from './cors.ts';

const url = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

/** عميل بصلاحية الخادم — يتجاوز RLS، فاستخدمه بحذر وبعد التحقق من المستخدم */
export const admin: SupabaseClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

export type Role = 'owner' | 'admin' | 'treasurer' | 'collector' | 'member';
export interface Caller {
  id: string;
  role: Role;
  status: string;
  display_name: string;
  member_id: number | null;
}

export const isStaff = (r: Role) => r === 'owner' || r === 'admin' || r === 'treasurer';
export const isManager = (r: Role) => r === 'owner' || r === 'admin';

/** المستخدم صاحب الطلب (من رمز الدخول)، معتمد وغير موقوف */
export async function getCaller(req: Request, opts: { staff?: boolean; manager?: boolean } = {}): Promise<Caller> {
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) throw new HttpError(401, 'سجّل الدخول أولاً.', 'unauthenticated');
  const client = createClient(url, anonKey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user }, error } = await client.auth.getUser(auth.slice(7));
  if (error || !user) throw new HttpError(401, 'انتهت الجلسة، سجّل الدخول من جديد.', 'unauthenticated');
  const { data: profile } = await admin.from('profiles').select('id, role, status, display_name, member_id').eq('id', user.id).maybeSingle();
  if (!profile) throw new HttpError(401, 'سجّل الدخول أولاً.', 'unauthenticated');
  if (profile.status === 'blocked') throw new HttpError(403, 'الحساب موقوف', 'blocked');
  if (profile.status !== 'approved') throw new HttpError(403, 'الحساب بانتظار الموافقة', 'pending');
  if (opts.staff && !isStaff(profile.role)) throw new HttpError(403, 'هذه العملية للمسؤولين فقط', 'forbidden');
  if (opts.manager && !isManager(profile.role)) throw new HttpError(403, 'هذه العملية للشيخ والمدير', 'forbidden');
  return profile as Caller;
}

export async function audit(actor: string | null, action: string, summary: string, target: string | null = null) {
  const { error } = await admin.rpc('log_service_action', { p_actor: actor, p_action: action, p_summary: summary, p_target: target });
  if (error) console.error('audit', error.message);
}
