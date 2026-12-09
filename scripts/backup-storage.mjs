#!/usr/bin/env node
// نسخ ملفات حاويات التخزين (صور الهويات والصور الشخصية) من Supabase إلى مجلد محلي، بمفتاح الخدمة.
// الاستعمال: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/backup-storage.mjs <المجلد> id-cards avatars
// يُستعمل في .github/workflows/backup-files.yml (ثم يُضغط ويُشفَّر هناك). لا يطبع أي سر.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const [out, ...buckets] = process.argv.slice(2);
const url = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
if (!out || !buckets.length || !url || !key) {
  console.error('usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/backup-storage.mjs <dir> <bucket…>');
  process.exit(2);
}
const headers = { apikey: key, authorization: `Bearer ${key}` };

async function list(bucket, prefix) {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`list ${bucket}/${prefix}: HTTP ${res.status}`);
    const page = await res.json();
    for (const e of page) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      // المجلدات بلا id ولا metadata
      if (e.id === null || !e.metadata) files.push(...(await list(bucket, path)));
      else files.push({ path, size: Number(e.metadata.size ?? 0) });
    }
    if (page.length < 1000) break;
  }
  return files;
}

let total = 0, count = 0;
for (const bucket of buckets) {
  const files = await list(bucket, '');
  for (const f of files) {
    const res = await fetch(`${url}/storage/v1/object/${bucket}/${f.path.split('/').map(encodeURIComponent).join('/')}`, { headers });
    if (!res.ok) throw new Error(`download ${bucket}/${f.path}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const dest = join(out, bucket, f.path);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, buf);
    total += buf.length;
    count++;
  }
  console.log(`${bucket}: ${files.length} files`);
}
console.log(`total: ${count} files, ${(total / 1024 / 1024).toFixed(1)} MB`);
