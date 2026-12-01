/* Renders a printable document from the link fragment (see print-link.mjs).
   Read-only: no Supabase client, no ledger calls. */
import {fundingInvoiceDocument, quoteDocument, DEFAULT_QUOTE_TERMS} from './documents.mjs?v=20261201-print';
import {decodeDoc} from './print-link.mjs?v=20261201-print';

const logo = () => new URL('../dashboard/riwa-logo.png', location.href).href;
const fail = msg => { document.body.innerHTML = '<main style="font:16px Tahoma,Arial;padding:40px;direction:rtl">' + msg + '</main>'; };

export function renderPayload(p, {logoUrl = logo()} = {}) {
  if (p.type === 'funding') return fundingInvoiceDocument(p.doc, {logo: logoUrl});
  if (p.type === 'quote') return quoteDocument({...p.doc, terms: p.doc.terms ?? DEFAULT_QUOTE_TERMS}, {logo: logoUrl});
  throw Error('نوع مستند غير معروف');
}

async function main() {
  let p;
  try { p = await decodeDoc(location.hash); } catch { return fail('رابط المستند غير صالح أو ناقص.'); }
  if (p.exp && p.exp < new Date().toISOString().slice(0, 10)) return fail('انتهت صلاحية رابط المستند. اطلب رابطاً جديداً.');
  const html = renderPayload(p);
  document.open(); document.write(html); document.close();
  const bar = document.createElement('div');
  bar.innerHTML = '<style>@media print{.riwaa-print-bar{display:none!important}}</style><div class="riwaa-print-bar" style="position:fixed;top:12px;left:12px;z-index:9;display:flex;gap:8px"><button style="font:14px Tahoma,Arial;padding:10px 16px;border:0;border-radius:8px;background:#1e6b52;color:#fff;cursor:pointer">طباعة / حفظ PDF</button></div>';
  document.body.append(bar);
  bar.querySelector('button').onclick = () => print();
  await Promise.all([...document.images].map(img => img.complete ? 0 : new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 2500); })));
  try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]); } catch {}
  if (new URLSearchParams(location.search).has('print')) print();
}
if (typeof window !== 'undefined' && typeof location !== 'undefined' && location.pathname.endsWith('/print.html')) main();
