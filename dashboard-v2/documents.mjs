/* Riwaa printable documents: price quote / service agreement, and ad-funding invoice.
   Pure functions: data in, a complete standalone A4 HTML document out (printed through an
   isolated iframe by app.mjs). No ledger writes happen here. */
import {round, esc} from './core.mjs?v=20261130-reserve';

const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const MONTHS_EN = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];

export const usd = v => '$' + new Intl.NumberFormat('en-US', {minimumFractionDigits: Number.isInteger(round(v)) ? 0 : 2, maximumFractionDigits: 2}).format(round(v));
export const usd2 = v => '$' + new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(round(v));

export function arDate(iso, withYear = true) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso || '')) return iso || '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return String(d).padStart(2, '0') + ' ' + MONTHS[m - 1] + (withYear ? ' ' + y : '');
}
export const enMonth = iso => /^\d{4}-\d{2}/.test(iso || '') ? MONTHS_EN[Number(iso.slice(5, 7)) - 1] + ' / ' + iso.slice(0, 4) : '';

/* Amount in Arabic words (USD), e.g. 300 → «ثلاثمئة دولار أمريكي فقط». */
const ONES = ['','واحد','اثنان','ثلاثة','أربعة','خمسة','ستة','سبعة','ثمانية','تسعة','عشرة','أحد عشر','اثنا عشر','ثلاثة عشر','أربعة عشر','خمسة عشر','ستة عشر','سبعة عشر','ثمانية عشر','تسعة عشر'];
const TENS = ['','','عشرون','ثلاثون','أربعون','خمسون','ستون','سبعون','ثمانون','تسعون'];
const HUNDREDS = ['','مئة','مئتان','ثلاثمئة','أربعمئة','خمسمئة','ستمئة','سبعمئة','ثمانمئة','تسعمئة'];
function below1000(n) {
  const h = Math.floor(n / 100), r = n % 100, parts = [];
  if (h) parts.push(HUNDREDS[h]);
  if (r) parts.push(r < 20 ? ONES[r] : (r % 10 ? ONES[r % 10] + ' و' + TENS[Math.floor(r / 10)] : TENS[Math.floor(r / 10)]));
  return parts.join(' و');
}
export function arabicWords(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (!n) return 'صفر';
  const th = Math.floor(n / 1000) % 1000, mil = Math.floor(n / 1e6), rest = n % 1000, parts = [];
  if (mil) parts.push(mil === 1 ? 'مليون' : mil === 2 ? 'مليونان' : below1000(mil) + (mil <= 10 ? ' ملايين' : ' مليون'));
  if (th) parts.push(th === 1 ? 'ألف' : th === 2 ? 'ألفان' : th <= 10 ? below1000(th) + ' آلاف' : below1000(th) + ' ألف');
  if (rest) parts.push(below1000(rest));
  return parts.join(' و');
}
export function amountInWords(v) {
  const total = round(v), whole = Math.floor(total), cents = Math.round((total - whole) * 100);
  return (whole ? arabicWords(whole) + ' دولار أمريكي' : '') + (cents ? (whole ? ' و' : '') + arabicWords(cents) + ' سنتاً' : '') + ' فقط';
}

const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700;800&family=Arimo:wght@400;700&display=swap">';
const BASE_CSS = `@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;background:#fff}body{font-family:'Noto Sans Arabic',Tahoma,Arial,sans-serif;color:#17332a;font-size:11px;line-height:1.75}.en,.num{font-family:Arimo,Arial,sans-serif}.num{direction:ltr;unicode-bidi:isolate;white-space:nowrap}.page{width:210mm;min-height:297mm;position:relative;padding:0 14mm 22mm;page-break-after:always;break-after:page;overflow:hidden}.page:last-child{page-break-after:auto;break-after:auto}.foot{position:absolute;left:14mm;right:14mm;bottom:9mm;display:flex;justify-content:space-between;border-top:1px solid #dfe8e1;padding-top:7px;font-size:8.5px;color:#7d948a}.foot .en{letter-spacing:1px}.logo{width:76px;height:46px;object-fit:contain}h1,h2,h3,p{margin:0}`;
const page = (body, footRight, footMid, n, total) => `<section class="page">${body}<div class="foot"><span class="en">${esc(footRight)}</span><span>${esc(footMid)}</span><span class="en">${String(n).padStart(2, '0')} / ${String(total).padStart(2, '0')}</span></div></section>`;
const doc = (title, css, pages) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>${FONTS}<style>${BASE_CSS}${css}</style></head><body>${pages}</body></html>`;

/* ---------- Quote / service agreement ---------- */
export const DEFAULT_QUOTE_TERMS = [
  'يبدأ تنفيذ الخدمات من تاريخ البداية المذكور، وتستمر مدة الاتفاق حسب المدة المحددة. ويُنسَّق جدول جلسات التصوير والنشر بين الطرفين خلال هذه المدة.',
  'تتولى رِواء تنفيذ وتصميم ومونتاج المواد المدرجة في نطاق الخدمات، ثم إرسال المحتوى المناسب لاعتماده قبل النشر، وتتم مناقشة أي تغيير جوهري خارج نطاق الاتفاق بشكل منفصل.',
  'يلتزم العميل بتوفير المعلومات المطلوبة، والتنسيق لمواعيد التصوير والموقع، ومنح الصلاحيات اللازمة لإدارة الصفحة المتفق عليها.',
  'لا تشمل القيمة المذكورة ميزانيات الإعلانات الممولة أو خدمات إضافية غير منصوص عليها، إلا باتفاق مستقل بين الطرفين.',
  'وسم صفحة رِواء: يلتزم العميل بإضافة تاغ (Tag/Mention) واضح لحساب رِواء ستوديو الرسمي على كل بوست وكل ريل مشمول بهذا الاتفاق، والإبقاء على الوسم بعد النشر.'
];

export function quoteTotal(items = []) {
  return round(items.reduce((s, i) => s + Number(i.price || 0), 0));
}

const fill = (v, w) => v ? '<b>' + esc(v) + '</b>' : '<i class="line" style="min-width:' + w + 'px"></i>';
const sigBox = (src) => /^data:image\/(png|jpeg);base64,/.test(String(src || '')) ? '<span class="stamp signed"><img class="sig" src="' + src + '" alt="التوقيع">التوقيع</span>' : '<span class="stamp">التوقيع والختم</span>';
export function quoteDocument(q = {}, {logo = '/dashboard/riwa-logo.png'} = {}) {
  const isContract = q.kind === 'contract';
  const items = (q.items || []).filter(i => i.title || i.desc || Number(i.price));
  const total = quoteTotal(items);
  const cash = [...items.map(i => i.price), total].some(v => !Number.isInteger(round(v))) ? usd2 : usd;
  const label = isContract ? 'عقد خدمات' : 'عرض سعر';
  const badge = q.badge_en || (isContract ? 'SERVICE AGREEMENT' : 'PRICE QUOTATION');
  const client = q.client || 'العميل';
  const facts = [
    ['مدة ' + (isContract ? 'العقد' : 'الخدمة'), q.duration || 'شهر واحد'],
    ['بداية التنفيذ', q.start ? arDate(q.start) : 'عند الاعتماد'],
    [isContract ? 'القيمة الإجمالية' : 'قيمة العرض', '<span class="num">' + cash(total) + '</span>', true]
  ];
  const terms = (q.terms || []).filter(Boolean);
  const css = `.stamp.signed{border-top:0;padding-top:0;text-align:center}.stamp img.sig{display:block;height:62px;max-width:100%;object-fit:contain;margin:0 auto;border-bottom:1px solid #9fb4aa}.hero{margin:0 -14mm;padding:12mm 14mm 9mm;background:#0d3326;color:#fff;position:relative}.hero:after{content:'';position:absolute;left:-60px;top:-90px;width:300px;height:300px;border:1px solid #2c6a54;border-radius:50%}.hero-top{display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:1}.chip{border:1px solid #5f8f7d;border-radius:30px;padding:8px 16px;direction:ltr;text-align:left}.chip b{display:block;font-size:10px;letter-spacing:2px}.chip small{font-size:9px;color:#b8d2c6}.brand{text-align:right}.brand .mark{background:#fff;border-radius:10px;padding:5px 12px;display:inline-block}.brand small{display:block;margin-top:6px;font-size:7.5px;letter-spacing:1.5px;color:#a6c8ba}.eyebrow{color:#8ee0b8;font-size:10px;font-weight:700;margin-top:10px;position:relative;z-index:1}.hero h1{font-size:25px;line-height:1.45;font-weight:800;margin-top:6px;max-width:150mm;position:relative;z-index:1}.hero p{font-size:10.5px;color:#d6e7df;margin-top:6px;position:relative;z-index:1}.parties{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8mm}.box{border:1px solid #dbe6de;border-radius:12px;padding:11px 15px;background:#fbfdfb}.box small{display:block;color:#2f8a62;font-weight:700;font-size:9px}.box b{display:block;font-size:15px;margin-top:3px}.box .en{display:block;font-size:8.5px;color:#7e958b;letter-spacing:1px}.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}.fact{background:#edf6ef;border-radius:12px;padding:11px 15px}.fact small{display:block;color:#5b7b6e;font-size:9px}.fact b{display:block;font-size:15px;margin-top:3px}.fact.money b{font-size:18px;color:#0f4a36}.sec{display:flex;justify-content:space-between;align-items:center;margin:9mm 0 4mm}.sec h2{font-size:16px;font-weight:800;border-right:4px solid #2aa76f;padding-right:9px;line-height:1.3}.sec .en{font-size:8.5px;color:#8aa298;letter-spacing:2px}table{width:100%;border-collapse:separate;border-spacing:0;border-radius:12px 12px 0 0;overflow:hidden}thead th{background:#0d3326;color:#fff;font-weight:600;font-size:9.5px;padding:9px 12px;text-align:right}thead th:first-child{width:42px}thead th:last-child{width:90px;text-align:left}tbody td{padding:11px 12px;border-bottom:1px solid #e4ece6;vertical-align:top}tbody tr:nth-child(even) td{background:#f8fbf9}td.no{color:#2f8a62;font-weight:700;font-family:Arimo,Arial,sans-serif}td b{display:block;font-size:11.5px}td p{color:#5b7068;font-size:9.5px;margin-top:2px}td.price{text-align:left;font-weight:700;font-size:13px}.total{display:flex;justify-content:space-between;align-items:center;background:#e6f4ea;border-radius:0 0 12px 12px;padding:13px 16px}.total b{font-size:13px}.total small{display:block;color:#56756a;font-size:9px}.total .num{font-size:22px;font-weight:700;color:#0f4a36}.note{margin-top:5mm;border:1px solid #dbe6de;border-radius:10px;padding:10px 14px;font-size:9.5px;color:#4c6359;background:#fbfdfb}.head2{margin:0 -14mm;padding:10mm 14mm 7mm;background:#f3f7f4;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #e1e9e3}.head2 small{color:#2f8a62;font-size:9px;font-weight:700}.head2 h1{font-size:21px;font-weight:800}ol.terms{list-style:none;padding:0;margin:0;display:grid;gap:7px}ol.terms li{display:flex;gap:10px;font-size:10px;color:#2b463c}ol.terms li span{flex:none;width:22px;height:22px;border-radius:6px;background:#e6f4ea;color:#2f8a62;font-weight:700;font-size:9px;display:grid;place-items:center;font-family:Arimo,Arial,sans-serif}.pay{border:1px solid #dbe6de;border-radius:12px;padding:12px 16px}.pay-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.pay-top b{font-size:12px}.pay-top .num{font-size:18px;font-weight:700;color:#0f4a36}.pay-row{display:grid;grid-template-columns:1.1fr 1fr 1.2fr;gap:10px;font-size:10px;color:#4c6359;padding:6px 0}.line{display:inline-block;border-bottom:1px solid #9fb4aa;min-width:70px;height:12px;vertical-align:bottom}.signs{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:4mm}.sign{border:1px solid #dbe6de;border-radius:12px;padding:12px 16px;min-height:44mm;display:flex;flex-direction:column;gap:9px;font-size:10px;color:#4c6359}.sign b{font-size:12px;color:#17332a}.sign .stamp{margin-top:auto;border-top:1px solid #9fb4aa;padding-top:4px;font-size:8.5px}.small{font-size:9px;color:#7d948a;margin-top:5mm}`;
  const head = `<div class="hero"><div class="hero-top"><div class="brand"><span class="mark"><img class="logo" src="${esc(logo)}" alt="رِواء"></span><small class="en">RIWAA STUDIO · CREATIVE PRODUCTION</small></div><div class="chip en"><b>${esc(badge)}</b><small>${esc(q.month_en || enMonth(q.date || q.start))}${q.number ? ' · No. ' + esc(q.number) : ''}</small></div></div><div class="eyebrow">${esc(q.eyebrow || (isContract ? 'اتفاق تعاون وإنتاج محتوى' : 'عرض سعر خدمات إنتاج المحتوى'))}</div><h1>${esc(q.title || label)}</h1><p>${esc(q.subtitle || ('شراكة إبداعية بين رِواء ستوديو و' + client))}</p></div>`;
  const parties = `<div class="parties"><div class="box"><small>الطرف الأول · مقدّم الخدمة</small><b>رِواء ستوديو</b><span class="en">RIWAA STUDIO</span></div><div class="box"><small>${isContract ? 'الطرف الثاني · العميل' : 'مقدَّم إلى'}</small><b>${esc(client)}</b>${q.client_en ? '<span class="en">' + esc(q.client_en) + '</span>' : ''}</div></div><div class="facts">${facts.map(([k, v, money]) => `<div class="fact${money ? ' money' : ''}"><small>${esc(k)}</small><b>${money ? v : esc(v)}</b></div>`).join('')}</div>`;
  const table = `<div class="sec"><h2>${esc(q.scope_title || 'الخدمات المتفق عليها')}</h2><span class="en">THE SCOPE</span></div><table><thead><tr><th>رقم</th><th>وصف الخدمة</th><th>السعر</th></tr></thead><tbody>${items.map((i, n) => `<tr><td class="no">${String(n + 1).padStart(2, '0')}</td><td><b>${esc(i.title)}</b>${i.desc ? '<p>' + esc(i.desc) + '</p>' : ''}</td><td class="price num">${cash(i.price)}</td></tr>`).join('')}</tbody></table><div class="total"><div><b>المجموع الكلّي</b><small>${esc(q.total_words || amountInWords(total))}</small></div><span class="num">${cash(total)}</span></div>${q.scope_note ? '<div class="note">' + esc(q.scope_note) + '</div>' : ''}${!isContract && q.validity ? '<div class="note"><b>صلاحية العرض:</b> ' + esc(q.validity) + '</div>' : ''}`;
  const footMid = 'رِواء ستوديو · ' + (isContract ? 'عقد خدمات إنتاج محتوى' : 'عرض سعر');
  const p1 = page(head + parties + table, 'RIWAA.ME', footMid, 1, terms.length || isContract ? 2 : 1);
  if (!terms.length && !isContract) return doc(label + ' — ' + client, css, p1);
  const payRows = isContract ? `<div class="sec"><h2>القيمة وآلية الدفع</h2><span class="en">PAYMENT</span></div><div class="pay"><div class="pay-top"><b>المبلغ الإجمالي المستحق${q.duration ? ' عن ' + esc(q.duration) : ''}</b><span class="num">USD ${esc(new Intl.NumberFormat('en-US').format(total))}</span></div>${(q.payments && q.payments.length ? q.payments : [{label: 'الدفعة الأولى'}, {label: 'الدفعة المتبقية'}]).map(p => `<div class="pay-row"><span>${esc(p.label)}:</span><span>${p.amount ? '<b class="num">' + cash(p.amount) + '</b>' : '<i class="line"></i>'} دولار</span><span>تاريخ استحقاقها: ${p.date ? esc(arDate(p.date)) : '<i class="line"></i>'}</span></div>`).join('')}</div>` : '';
  const signs = q.signatures !== false ? `<div class="sec"><h2>${isContract ? 'إقرار الطرفين' : 'الموافقة على العرض'}</h2><span class="en">SIGNATURES</span></div><p style="font-size:10px;color:#4c6359">${isContract ? 'يُقر الطرفان باطلاعهما على الخدمات والأسعار والشروط المذكورة أعلاه، ويعتمد الاتفاق بتوقيعهما.' : 'توقيع العميل أدناه يعني الموافقة على الخدمات والأسعار والشروط المذكورة في هذا العرض.'}</p><div class="signs"><div class="sign"><b>الطرف الأول · رِواء ستوديو</b><span>اسم الممثل: ${fill(q.studio_rep, 120)}</span><span>تاريخ التوقيع: ${fill(q.studio_signed_date ? arDate(q.studio_signed_date) : '', 110)}</span>${sigBox(q.sign_studio)}</div><div class="sign"><b>${isContract ? 'الطرف الثاني · ' : 'العميل · '}${esc(client)}</b><span>اسم الممثل: ${fill(q.client_rep, 120)}</span><span>تاريخ التوقيع: ${fill(q.signed_date ? arDate(q.signed_date) : '', 110)}</span>${sigBox(q.sign_client)}</div></div>` : '';
  const head2 = `<div class="head2"><div><small>${isContract ? 'بنود العمل والاعتماد' : 'شروط العرض'}</small><h1>${isContract ? 'الشروط التنفيذية والتوقيع' : 'الشروط والموافقة'}</h1></div><img class="logo" src="${esc(logo)}" alt="رِواء"></div>`;
  const termsHtml = terms.length ? `<div class="sec"><h2>تنظيم العمل</h2><span class="en">TERMS &amp; DELIVERY</span></div><ol class="terms">${terms.map((t, n) => `<li><span>${String(n + 1).padStart(2, '0')}</span><div>${esc(t)}</div></li>`).join('')}</ol>` : '';
  const p2 = page(head2 + termsHtml + payRows + signs + (isContract && !q.sign_client ? '<p class="small">ملاحظة: تُملأ أسماء الممثلين وآلية دفع المستحقات قبل اعتماد النسخة الموقّعة.</p>' : ''), 'RIWAA.ME', 'رِواء ستوديو · ' + (isContract ? 'للاعتماد والتوقيع' : 'الشروط والموافقة'), 2, 2);
  return doc(label + ' — ' + client, css, p1 + p2);
}

/* ---------- Ad funding invoice ---------- */
export function fundingInvoiceTotals(groups = [], feePct = 25, paid = 0) {
  const rows = groups.flatMap(g => g.rows || []);
  const spend = round(rows.reduce((s, r) => s + Number(r.spent || 0), 0));
  // Use the ledger's per-ad fee when every row carries one, so the invoice equals the booked receivable.
  const fee = rows.length && rows.every(r => r.fee != null) ? round(rows.reduce((s, r) => s + Number(r.fee), 0)) : round(spend * Number(feePct) / 100);
  const total = round(spend + fee);
  return {count: rows.length, pages: groups.length, spend, fee, total, paid: round(paid), due: round(total - Number(paid || 0))};
}

export function fundingInvoiceDocument(inv = {}, {logo = '/dashboard/riwa-logo.png'} = {}) {
  const groups = (inv.groups || []).filter(g => (g.rows || []).length);
  const pctLabel = String(inv.fee_pct ?? 25), pct = Number.isFinite(Number(pctLabel)) ? Number(pctLabel) : 25;
  const t = fundingInvoiceTotals(groups, pct, inv.paid || 0);
  const title = inv.title || 'فاتورة تمويل الحملات';
  const subtitle = inv.subtitle || [t.count + ' ' + (t.count === 1 ? 'حملة' : t.count <= 10 ? 'حملات' : 'حملة'), t.pages + ' ' + (t.pages === 1 ? 'صفحة' : t.pages <= 10 ? 'صفحات' : 'صفحة'), inv.source || 'حسب صور الصرف المرسلة'].join(' · ');
  const notes = (inv.notes || [
    `تم احتساب صرف الحملات حسب الصور المرسلة، وإضافة أجور تمويل بنسبة ${pctLabel}% بقيمة ${usd2(t.fee).slice(1)} دولارًا.`,
    'التواريخ المذكورة هي التواريخ المعروضة في بطاقات الإعلانات وليست تواريخ إيقافها.'
  ]).filter(Boolean);
  const css = `.bar{height:5px;background:#1e6b52;margin:0 -14mm}.top{display:flex;justify-content:space-between;align-items:flex-start;padding-top:8mm}.top .brand{text-align:center}.top .brand small{display:block;font-family:Arimo,Arial,sans-serif;font-weight:700;letter-spacing:2.5px;font-size:8.5px;margin-top:2px}.meta{font-size:9.5px;color:#3c5249;line-height:1.9;text-align:left;direction:rtl}h1{font-size:22px;font-weight:800;margin-top:6mm}.sub{font-size:10px;color:#5b7068;margin-top:2px}.client{font-size:11px;color:#5b7068;margin-top:6px}.client b{color:#17332a}h3{font-size:12.5px;font-weight:800;margin:5mm 0 2mm}table{width:100%;border-collapse:collapse}th{background:#eef4f0;color:#5b7068;font-weight:600;font-size:8.5px;padding:7px 10px;text-align:right}th:last-child,td:last-child{text-align:left;width:90px}td{padding:5.5px 10px;border-bottom:1px solid #e4ece6;font-size:10px}td.st{color:#6a8077;font-size:9px}tr.sum td{background:#f4f8f5;font-weight:800;font-size:10.5px;border-bottom:0}.totals{margin-top:5mm;border-top:1px solid #dfe8e1}.totals div{display:flex;justify-content:space-between;padding:7px 10px;border-bottom:1px solid #e4ece6;font-size:10.5px}.due{margin-top:5mm;background:#16694f;color:#fff;border-radius:6px;padding:16px 22px;display:flex;justify-content:space-between;align-items:center}.due span{font-size:12px}.due .num{font-size:25px;font-weight:700}.notes{margin-top:6mm;font-size:8.8px;color:#5b7068;line-height:2.1}tr{break-inside:avoid}`;
  const body = `<div class="bar"></div><div class="top"><div class="brand"><img class="logo" src="${esc(logo)}" alt="رِواء"><small>RIWAA STUDIO</small></div><div class="meta">${inv.number ? 'رقم الفاتورة: <span class="num">' + esc(inv.number) + '</span><br>' : ''}تاريخ الإصدار: ${esc(arDate(inv.issue_date))}${inv.updated_date && inv.updated_date !== inv.issue_date ? '<br>آخر تحديث: ' + esc(arDate(inv.updated_date)) : ''}<br>العملة: الدولار الأمريكي (USD)</div></div><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div>${inv.customer ? '<div class="client">العميل: <b>' + esc(inv.customer) + '</b></div>' : ''}${groups.map(g => {
    const sum = round((g.rows || []).reduce((s, r) => s + Number(r.spent || 0), 0));
    return `<h3>${esc(g.page)}</h3><table><thead><tr><th>التاريخ الظاهر بالإعلان</th><th>نوع الحملة</th><th>الحالة</th><th>الصرف بالدولار</th></tr></thead><tbody>${g.rows.map(r => `<tr><td>${esc(r.date ? arDate(r.date, false) : 'غير محدد')}</td><td>${esc(r.type || 'رسائل')}</td><td class="st">${esc(r.status || 'موقوفة')}</td><td class="num">${usd2(r.spent)}</td></tr>`).join('')}<tr class="sum"><td colspan="3">إجمالي الصفحة</td><td class="num">${usd2(sum)}</td></tr></tbody></table>`;
  }).join('')}<div class="totals"><div><span>إجمالي صرف الحملات</span><span class="num">${usd2(t.spend)}</span></div><div><span>أجور التمويل (${esc(pctLabel)}%)</span><span class="num">${usd2(t.fee)}</span></div>${t.paid > 0 ? `<div><span>الإجمالي</span><span class="num">${usd2(t.total)}</span></div><div><span>دفعات مستلمة</span><span class="num">-${usd2(t.paid)}</span></div>` : ''}</div><div class="due"><span>الإجمالي المستحق</span><span class="num">${usd2(t.due)}</span></div><div class="notes">${notes.map(n => '<div>' + esc(n) + '</div>').join('')}</div>`;
  return doc(title + (inv.customer ? ' — ' + inv.customer : ''), css, page(body, inv.footer || 'تمويل إعلانات منصات Meta', '', 1, 1).replace('<span class="en">' + esc(inv.footer || 'تمويل إعلانات منصات Meta') + '</span>', '<span>' + esc(inv.footer || 'تمويل إعلانات منصات Meta') + '</span>'));
}
