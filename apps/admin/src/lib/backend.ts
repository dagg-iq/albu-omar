import { MockBackend, SupabaseBackend, type Backend, type MockState } from '@albuomar/shared';
import { createClient } from '@supabase/supabase-js';

/**
 * مصدر البيانات الوحيد للوحة. كل الصفحات تتكلم مع `backend` فقط (واجهة Backend من packages/shared)،
 * فلا تعرف إن كانت البيانات تجريبية أو حقيقية.
 *
 * الآن: MockBackend في الذاكرة، تُحفظ حالته في localStorage بعد كل تغيير (تبقى بعد تحديث الصفحة).
 * إن وُجد VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY عند البناء: SupabaseBackend (البيانات الحقيقية)،
 * ولا يتغير شيء آخر في اللوحة.
 */

const STORAGE_KEY = 'albuomar-admin-mock-v1';

function restore(): MockState | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const st = JSON.parse(raw) as MockState;
    // فحص بسيط للشكل: حالة قديمة أو تالفة ← نبدأ من جديد
    if (!Array.isArray(st.members) || !Array.isArray(st.payments) || !st.settings) return undefined;
    return st;
  } catch {
    return undefined;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pending: MockState | null = null;
function persist(state: MockState) {
  // الحفظ يُجمع: عدة تغييرات متتالية ← كتابة واحدة
  pending = state;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!pending) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
    } catch {
      /* التخزين ممتلئ أو ممنوع: نكمل في الذاكرة */
    }
    pending = null;
  }, 50);
}
// لا تضيع آخر عملية إن أُغلقت الصفحة قبل الحفظ المؤجل
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (pending) localStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  });
}

function create(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (url && key) {
    return new SupabaseBackend(createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }), { appVersion: 'admin' });
  }
  return new MockBackend({ latencyMs: 120, state: restore(), onChange: persist });
}

export const backend: Backend = create();
export const isMock = backend.kind === 'mock';

/** يمسح البيانات التجريبية المحفوظة ويعيد تحميل اللوحة من البيانات الأصلية */
export function resetDemoData() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  pending = null;
  localStorage.removeItem(STORAGE_KEY);
  window.location.reload();
}
