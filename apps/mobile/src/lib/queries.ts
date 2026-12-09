import type { Member } from '@albuomar/shared';
import { useMemo, useSyncExternalStore } from 'react';
import { api } from './backend';
import { useLoad } from './use-load';

/** قائمة الأفراد (١٧٤) تُحمَّل مرة وتُحفظ في الذاكرة، وتتحدث عند أي تغيير.
 * لقطة ثابتة (snapshot) تُستبدل عند التغيير — حتى يلتقطها مُجمِّع React (React Compiler) ولا يحتفظ بنسخة قديمة */
interface MembersSnap { members: Member[] | null; avatars: Record<number, string> }
let snap: MembersSnap = { members: null, avatars: {} };
const ls = new Set<() => void>();
let loading: Promise<void> | null = null;
let subscribed = false;

function loadMembers() {
  if (!loading) {
    loading = Promise.all([api().listMembers(), api().avatars()]).then(([members, avatars]) => {
      snap = { members, avatars };
      ls.forEach((l) => l());
    }).catch(() => {}).finally(() => { loading = null; });
  }
  return loading;
}

export function clearMembersCache() {
  snap = { members: null, avatars: {} };
  ls.forEach((l) => l());
}

function subscribe(cb: () => void) {
  ls.add(cb);
  if (!snap.members) loadMembers();
  if (!subscribed) {
    subscribed = true;
    api().subscribe((t) => { if (t === 'members' || t === 'profiles') loadMembers(); });
  }
  return () => { ls.delete(cb); };
}

export function useMembers() {
  const s = useSyncExternalStore(subscribe, () => snap);
  return useMemo(() => ({
    members: s.members,
    avatars: s.avatars,
    byId: (id: number | null | undefined) => (id ? s.members?.find((m) => m.id === id) : undefined),
  }), [s]);
}

export const useMyDues = () => useLoad(() => api().myDues(), [], { topics: ['events', 'payments'] });
export const useEvents = () => useLoad(() => api().listEvents(), [], { topics: ['events'] });
export const useProgress = () => useLoad(() => api().eventProgress(), [], { topics: ['events', 'payments', 'settings'] });
export const usePosts = () => useLoad(() => api().listPosts(), [], { topics: ['posts'] });
// التفاعلات لا تغيّر القائمة (آخر رسالة وغير المقروء)، فلا نعيد تحميلها لكل تفاعل
export const useConversations = () => useLoad(() => api().listConversations(), [], { topics: ['chat'], ignore: (_t, d) => d?.op === 'reaction' });
export const useNotifications = () => useLoad(() => api().listNotifications(), [], { topics: ['notifications'] });
export const useDirectory = () => useLoad(() => api().directory(), [], { topics: ['profiles'] });
export const useSettings = () => useLoad(() => api().settings(), [], { topics: ['settings'] });
