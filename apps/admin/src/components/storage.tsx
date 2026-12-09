import { arDigits, formatBytes, STORAGE_ALERTS, type StorageUsage } from '@albuomar/shared';
import { Link } from 'react-router-dom';
import { backend } from '../lib/backend';
import { useQuery } from '../lib/hooks';
import { Pill, Progress } from './ui';

const BUCKET_TEXT: Record<string, string> = {
  'id-cards': 'صور الهويات',
  avatars: 'الصور الشخصية',
  chat: 'صور الدردشة والرسائل الصوتية',
  receipts: 'مرفقات المصروفات',
};

const size = (n: number) => arDigits(formatBytes(n));
const pctOf = (n: number, of: number) => (of > 0 ? Math.round((n * 1000) / of) / 10 : 0);
const pctText = (n: number) => `${arDigits(n.toFixed(n < 10 ? 1 : 0))}٪`;

/**
 * المساحة مقابل خطة Supabase المجانية (للشيخ والمدير). يصل إشعار تلقائي عند ٧٠٪ و٩٠٪.
 * حد التنزيل الشهري لا يُقرأ من داخل القاعدة: يُرى من لوحة Supabase ← Usage.
 */
export function StorageCard() {
  const q = useQuery(() => backend.storageUsage(), [], ['chat', 'verifications', 'profiles', 'settings']);
  if (q.error || !q.data) return null;
  const u: StorageUsage = q.data;
  const db = pctOf(u.dbBytes, u.dbLimit);
  const files = pctOf(u.filesBytes, u.filesLimit);
  const level = u.percent >= STORAGE_ALERTS[1] ? 'bad' : u.percent >= STORAGE_ALERTS[0] ? 'warn' : 'ok';
  return (
    <section className="card" aria-labelledby="storage-h">
      <div className="card-head">
        <h2 id="storage-h">المساحة</h2>
        <Pill tone={level}>{pctText(u.percent)} من الخطة المجانية</Pill>
      </div>
      <div className="stack">
        <div>
          <div className="row between small"><span>الملفات (الصور والصوت)</span><span className="dim"><bdi>{size(u.filesBytes)}</bdi> من <bdi>{size(u.filesLimit)}</bdi></span></div>
          <span className="progress-row"><Progress value={files} label="مساحة الملفات" /><b className="small">{pctText(files)}</b></span>
        </div>
        <div>
          <div className="row between small"><span>قاعدة البيانات (الأسماء والمال والرسائل)</span><span className="dim"><bdi>{size(u.dbBytes)}</bdi> من <bdi>{size(u.dbLimit)}</bdi></span></div>
          <span className="progress-row"><Progress value={db} label="مساحة قاعدة البيانات" /><b className="small">{pctText(db)}</b></span>
        </div>
        {u.buckets.length ? (
          <ul className="small" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {u.buckets.map((b) => (
              <li key={b.bucket} className="row between">
                <span>{BUCKET_TEXT[b.bucket] ?? b.bucket} <span className="dim">({arDigits(b.count)} ملفاً)</span></span>
                <bdi className="dim">{size(b.bytes)}</bdi>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="small dim">
          {level === 'ok'
            ? 'يصلك إشعار تلقائي إذا تجاوزت المساحة ٧٠٪ ثم ٩٠٪.'
            : <>اقتربت المساحة من الحد: من <Link to="/settings">الإعدادات</Link> أوقف الصور مؤقتاً أو احذف صور الدردشة القديمة، وخطّط للانتقال إلى Cloudflare.</>}
          {' '}حد التنزيل الشهري (٥ غ.ب) يُرى من لوحة Supabase ← Usage، مرة في الشهر.
        </p>
      </div>
    </section>
  );
}
