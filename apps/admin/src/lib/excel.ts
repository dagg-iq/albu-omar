import { BRANCHES } from '@albuomar/shared';
import type { Report } from '../pages/Reports';
import { fmtDate } from './format';

/**
 * تصدير القائمة إلى Excel بنفس أعمدة قائمة الشيخ: ت، الاسم، المبلغ، الملاحظات.
 * ورقة من اليمين لليسار، رأس عريض بخلفية، المبالغ أرقاماً حقيقية بتنسيق آلاف (تُجمع في Excel).
 * المكتبة تُحمّل عند الطلب فقط (لا تثقل فتح اللوحة).
 */
export async function exportSheet(r: Report) {
  const mod = await import('xlsx-js-style');
  const XLSX = ('default' in mod && mod.default ? mod.default : mod) as typeof mod;

  const border = { style: 'thin', color: { rgb: 'BDB6A6' } };
  const borders = { top: border, bottom: border, left: border, right: border };
  const font = { name: 'Arial', sz: 12 };
  const center = { horizontal: 'center', vertical: 'center' };
  const right = { horizontal: 'right', vertical: 'center', readingOrder: 2 };
  type Cell = { v: string | number; t: 's' | 'n'; s: Record<string, unknown>; z?: string };
  const text = (v: string, s: Record<string, unknown> = {}): Cell => ({ v, t: 's', s: { font, alignment: right, ...s } });
  const money = (v: number, s: Record<string, unknown> = {}): Cell => ({ v, t: 'n', z: '#,##0', s: { font, alignment: center, numFmt: '#,##0', border: borders, ...s } });

  const rows: Cell[][] = [];
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
  const full = (cell: Cell) => { merges.push({ s: { r: rows.length, c: 0 }, e: { r: rows.length, c: 3 } }); rows.push([cell, text(''), text(''), text('')]); };

  full(text(`عشيرة البو عمر — ${r.title}`, { font: { ...font, sz: 16, bold: true, color: { rgb: '0F4C3A' } } }));
  full(text(`${r.sub} · ${fmtDate(new Date().toISOString())}`, { font: { ...font, sz: 11, color: { rgb: '5E5A52' } } }));
  rows.push([text(''), text(''), text(''), text('')]);
  const head = { font: { ...font, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '0F4C3A' } }, alignment: center, border: borders };
  rows.push(['ت', 'الاسم', r.amountLabel, 'الملاحظات'].map((h) => text(h, head)));
  let n = 0;
  for (const g of r.groups) {
    if (g.title) full(text(`${g.title} (${g.rows.length})`, { font: { ...font, bold: true, color: { rgb: '0F4C3A' } }, fill: { fgColor: { rgb: 'F6F3EC' } }, border: borders }));
    for (const row of g.rows) {
      n++;
      rows.push([
        { v: n, t: 'n', s: { font, alignment: center, border: borders } },
        text(row.name, { border: borders }),
        money(row.amount),
        text(row.notes, { border: borders, alignment: { ...right, wrapText: true } }),
      ]);
    }
  }
  const foot = { font: { ...font, bold: true }, fill: { fgColor: { rgb: 'EFEBE1' } }, border: borders };
  rows.push([text('', foot), text(`المجموع — ${r.count} فرداً`, foot), money(r.total, foot), text('', foot)]);
  if (r.extra.length) {
    rows.push([text(''), text(''), text(''), text('')]);
    full(text(r.extra.join(' · '), { font: { ...font, sz: 11, color: { rgb: '5E5A52' } } }));
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 6 }, { wch: 34 }, { wch: 16 }, { wch: 46 }];
  ws['!rows'] = [{ hpt: 26 }];
  // ورقة من اليمين لليسار
  (ws as Record<string, unknown>)['!views'] = [{ RTL: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'القائمة');
  wb.Workbook = { Views: [{ RTL: true }] };
  wb.Props = { Title: r.title, Author: 'البو عمر' };
  const safe = r.title.replace(/[\\/:*?"<>|]/g, ' ').trim();
  const branchHint = Object.values(BRANCHES).find((b) => r.sub.includes(b.title));
  const data = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true }) as ArrayBuffer;
  const blob = new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safe}${branchHint ? ` — ${branchHint.short}` : ''}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
