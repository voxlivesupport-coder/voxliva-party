'use strict';
// Minimal dependency-free PDF writer (A4, Helvetica). Helvetica cannot draw Bengali, so non-ASCII characters print as '?'.
// Use IDs/numbers in reports; the CSV export keeps full Unicode names.
const esc = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
function buildPdf({ title, lines }) {
  const LINES_PER_PAGE = 52, pages = [];
  for (let i = 0; i < Math.max(lines.length, 1); i += LINES_PER_PAGE) pages.push(lines.slice(i, i + LINES_PER_PAGE));
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const kids = [];
  pages.forEach((pl, pi) => {
    let y = 800, s = `BT /F1 13 Tf 40 ${y} Td (${esc(title)}) Tj ET\n`; y -= 24;
    for (const l of pl) { s += `BT /F1 9 Tf 40 ${y} Td (${esc(l)}) Tj ET\n`; y -= 14; }
    s += `BT /F1 8 Tf 40 24 Td (Page ${pi + 1} / ${pages.length}) Tj ET\n`;
    const cid = add(`<< /Length ${Buffer.byteLength(s)} >>\nstream\n${s}endstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`));
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const pad = (s, n) => String(s).slice(0, n).padEnd(n);
const padL = (s, n) => String(s).slice(0, n).padStart(n);
function reportLines({ seller, report, range }) {
  const L = [];
  L.push(`Seller: ${seller.sellerCode || '-'}   User ID: ${seller.userPublicId}   Rate: ${seller.diamondsPer100} diamonds / 100 BDT`);
  L.push(`Period: ${(range && range.from) || 'start'} to ${(range && range.to) || 'now'}   Generated: ${new Date().toISOString().slice(0, 19)}Z`);
  L.push(`Total recharges: ${report.totals.recharges}   Total BDT: ${report.totals.total_bdt}   Total diamonds: ${report.totals.total_diamonds}`);
  L.push(''); L.push(pad('USER ID', 10) + padL('COUNT', 7) + padL('BDT', 14) + padL('DIAMONDS', 18) + '  LAST');
  L.push('-'.repeat(75));
  for (const r of report.perUser) L.push(pad(r.user_public_id, 10) + padL(r.recharges, 7) + padL(r.total_bdt, 14) + padL(r.total_diamonds, 18) + '  ' + new Date(r.last_at).toISOString().slice(0, 10));
  return L;
}
function reportCsv({ seller, report }) {
  const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';
  const rows = [['seller_code', 'user_id', 'user_name', 'recharges', 'total_bdt', 'total_diamonds', 'last_recharge']];
  for (const r of report.perUser) rows.push([seller.sellerCode, r.user_public_id, r.user_name, r.recharges, r.total_bdt, r.total_diamonds, new Date(r.last_at).toISOString()]);
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
module.exports = { buildPdf, reportLines, reportCsv };
