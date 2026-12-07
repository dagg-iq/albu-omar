import AsyncStorage from '@react-native-async-storage/async-storage';
import { BackendError, type RecordPaymentInput } from '@albuomar/shared';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { api } from './backend';

/**
 * صندوق الصادر للدفعات: إن سجّل مسؤول الأسرة دفعة بلا إنترنت تُحفظ على الجهاز وتُرسل وحدها عند عودة الاتصال.
 * كل دفعة لها clientId ثابت، فإعادة الإرسال لا تُنشئ دفعة مكررة أبداً (الخادم يتجاهل المكرر).
 */
const KEY = 'albuomar.outbox.v1';
export interface Pending extends RecordPaymentInput { clientId: string; memberName: string; at: string; error?: string }

let items: Pending[] = [];
let loaded = false;
const ls = new Set<() => void>();
const emit = () => ls.forEach((l) => l());

async function load() {
  if (loaded) return;
  loaded = true;
  try { items = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as Pending[]; } catch { items = []; }
  emit();
}
const save = () => AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {});

export const newClientId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** يحاول الإرسال فوراً؛ إن فشل بسبب الاتصال يُحفظ في الصادر. يعيد الدفعة أو null إن حُفظت للاحقاً */
export async function submitPayment(input: Pending) {
  try {
    return await api().recordPayment(input);
  } catch (e) {
    if (isNetwork(e)) {
      await load();
      items = [...items, input];
      save();
      emit();
      return null;
    }
    throw e;
  }
}

function isNetwork(e: unknown) {
  if (e instanceof BackendError) return e.code === 'offline';
  return e instanceof TypeError; // فشل fetch
}

let flushing = false;
export async function flushOutbox() {
  await load();
  if (flushing || !items.length) return;
  flushing = true;
  try {
    for (const it of [...items]) {
      try {
        await api().recordPayment(it);
        items = items.filter((x) => x.clientId !== it.clientId);
      } catch (e) {
        if (isNetwork(e)) break;
        it.error = e instanceof Error ? e.message : 'خطأ';
      }
    }
  } finally {
    flushing = false;
    items = [...items];
    save();
    emit();
  }
}

export function discardPending(clientId: string) {
  items = items.filter((x) => x.clientId !== clientId);
  save();
  emit();
}

export function startOutbox() {
  load().then(flushOutbox);
  const t = setInterval(() => { if (AppState.currentState === 'active') flushOutbox(); }, 20_000);
  const sub = AppState.addEventListener('change', (s) => s === 'active' && flushOutbox());
  return () => { clearInterval(t); sub.remove(); };
}

export function useOutbox(): Pending[] {
  return useSyncExternalStore((cb) => { ls.add(cb); load(); return () => { ls.delete(cb); }; }, () => items);
}
