import { describe, expect, it } from 'vitest';
import { formatBytes, mergeMessages, smallAvatarUrl, thumbPath } from './media';
import type { ChatMessage } from './model';

const msg = (id: string, at: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id, conversationId: 'c', senderId: 'p', kind: 'text', body: id, mediaUrl: null, durationMs: null, replyToId: null,
  createdAt: at, editedAt: null, deletedAt: null, reactions: {}, ...extra,
});

describe('media paths', () => {
  it('thumbPath inserts .t before the extension', () => {
    expect(thumbPath('conv/uid/abc.jpg')).toBe('conv/uid/abc.t.jpg');
    expect(thumbPath('conv/u.v/abc')).toBe('conv/u.v/abc.t');
  });
  it('smallAvatarUrl only rewrites stored avatar jpgs', () => {
    const u = 'https://x.supabase.co/storage/v1/object/public/avatars/uid/face-1.jpg';
    expect(smallAvatarUrl(u)).toBe('https://x.supabase.co/storage/v1/object/public/avatars/uid/face-1.s.jpg');
    expect(smallAvatarUrl(u.replace('.jpg', '.s.jpg'))).toBe(u.replace('.jpg', '.s.jpg'));
    expect(smallAvatarUrl('data:image/jpeg;base64,xx')).toBe('data:image/jpeg;base64,xx');
    expect(smallAvatarUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(smallAvatarUrl(null)).toBeNull();
  });
});

describe('mergeMessages', () => {
  it('appends new messages in order and replaces updated ones', () => {
    const cur = [msg('a', '2026-01-01T10:00:00Z'), msg('b', '2026-01-01T10:01:00Z')];
    const out = mergeMessages(cur, [msg('c', '2026-01-01T10:02:00Z'), msg('a', '2026-01-01T10:00:00Z', { reactions: { '👍': ['p'] } })]);
    expect(out.map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(out[0]!.reactions).toEqual({ '👍': ['p'] });
  });
  it('keeps the old signed URL when the file is the same (no re-download)', () => {
    const cur = [msg('a', '2026-01-01T10:00:00Z', { kind: 'image', mediaKey: 'k', mediaUrl: 'https://old?token=1', thumbUrl: 'https://oldt?token=1' })];
    const out = mergeMessages(cur, [msg('a', '2026-01-01T10:00:00Z', { kind: 'image', mediaKey: 'k', mediaUrl: 'https://new?token=2', thumbUrl: 'https://newt?token=2', reactions: { '❤️': ['q'] } })]);
    expect(out[0]!.mediaUrl).toBe('https://old?token=1');
    expect(out[0]!.thumbUrl).toBe('https://oldt?token=1');
    expect(out[0]!.reactions).toEqual({ '❤️': ['q'] });
  });
  it('drops the media of a deleted message', () => {
    const cur = [msg('a', '2026-01-01T10:00:00Z', { kind: 'image', mediaKey: 'k', mediaUrl: 'u' })];
    const out = mergeMessages(cur, [msg('a', '2026-01-01T10:00:00Z', { kind: 'image', deletedAt: '2026-01-02T00:00:00Z', mediaKey: null, mediaUrl: null })]);
    expect(out[0]!.mediaUrl).toBeNull();
  });
});

it('formatBytes', () => {
  expect(formatBytes(300 * 1024)).toBe('300 ك.ب');
  expect(formatBytes(5.5 * 1024 ** 2)).toBe('5.5 م.ب');
  expect(formatBytes(120 * 1024 ** 2)).toBe('120 م.ب');
  expect(formatBytes(1.5 * 1024 ** 3)).toBe('1.50 غ.ب');
  expect(formatBytes(1024 ** 3)).toBe('1 غ.ب');
});
