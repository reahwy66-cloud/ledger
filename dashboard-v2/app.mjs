import {rpcWithSessionRecovery,authIssue,authErrorMessage} from './auth-recovery.mjs?v=20261116-session-recovery';
import {fundingAmounts, fundingRows, fundingSummary, fundingTable, fundingStatement, fundingStates} from './funding.mjs?v=20261130-reserve';
import {quoteDocument, quoteTotal, fundingInvoiceDocument, fundingInvoiceTotals, DEFAULT_QUOTE_TERMS} from './documents.mjs?v=20261228-sign';
import {
  money,
  round,
  uid,
  today,
  funding,
  endOfCycle,
  ledger,
  customerBalance,
  fundingReserve,
  employeeBalance,
  fundingBalance,
  trialBalance,
  liquidate,
  contractProgress,
  monthlyRetainerProgress,
  profitCycle,
  settleCycle,
  moveCostsData,
  cashBoxes,
  isRetainer,
  boxTransferData,
  currentCycleNo,
  esc,
  VERSION,
  keepUntouched,
} from "./core.mjs?v=20261229-finalize";
const URL='https://gvnpixjkcmbrdfefbamr.supabase.co';
const KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2bnBpeGprY21icmRmZWZiYW1yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ5MDAyNDAsImV4cCI6MjEwMDQ3NjI0MH0.PPuHBLPRwFPvjMgoIWHCubDTX9at5gSgn4QKxcgsbQI';
const app = document.querySelector("#app"),
  modal = document.querySelector("#modal");
const salesPortal = location.pathname.startsWith("/sales");
let sb,
  S = { records: [], journals: [], accounts: [], periods: [] },
  view = new URLSearchParams(location.search).get("view") || "overview",
  month = today().slice(0, 7),
  selected = null,
  search = "",
  report = "journal",
  account = "cash_usd",
  busy = false,
  lastLoad = 0,
  privateMoney = false,
  realtime = null,
  pendingUpdate = false,
  boxCycle = null;
let fundingFilters={customer:'',page:'',status:'',platform:'',month:''};
const chan = new BroadcastChannel("riwaa-v2-operations");
// Pages retired in the Dec 2026 simplification. Their data stays in the database untouched.
const HIDDEN_VIEWS = new Set(["production", "sales", "campaigns", "company_bank"]);
const titles = {
  overview: "الملخص",
  capital: "صندوق رأس المال",
  history: "تاريخ الشركة",
  customers: "العملاء",
  contracts: "العقود",
  production: "الإنتاج والتسليم",
  finance: "الصندوق والحركات",
  company_bank: "الحساب البنكي للشركة",
  partnership_reserve: "صندوق افتتاح الشراكة",
  personal_account: "حساب محمد الشخصي",
  payroll: "الفريق والرواتب",
  sales: "المبيعات",
  appointments: "مواعيدي",
  campaigns: "الحملات الإعلانية",
  partners: "الشركاء والحصص",
  reports: "دفتر الأستاذ والتقارير",
  settings: "الإعدادات والصلاحيات",
};
const names = {
  active: "فعال",
  paused: "موقوف",
  draft: "مسودة",
  pending: "بانتظار الاعتماد",
  closed: "مغلق",
  cancelled: "ملغى",
  new: "جديد",
  meeting: "موعد / متابعة",
  proposal: "عرض سعر",
  won: "تم الاتفاق",
  lost: "لم يتم الاتفاق",
  doing: "قيد التنفيذ",
  review: "للمراجعة",
  approved: "معتمد",
  monthly: "راتب شهري",
  per_video: "لكل فيديو",
  per_task: "لكل مهمة",
  percent: "شريك",
  owner: "المالك",
  finance: "محاسب",
  partner: "شريك",
  sales: "مبيعات",
  staff: "موظف",
  video: "فيديو",
  design: "تصميم",
  content: "كتابة محتوى",
  service: "خدمة إضافية",
  package: "باقة شهرية",
  units: "خدمات بالوحدة",
  project: "مشروع",
  retainer: "خدمة مستمرة",
};
const opnames = {
  invoice: "إصدار فاتورة",
  credit_note: "تخفيض / إلغاء خدمة غير منفذة",
  time_accrual: "إثبات إدارة مستمرة للفترة",
  supplier_payment: "دفع مستحق مورد",
  commission_accrual: "إثبات عمولة قبض",
  recognize: "تسليم خدمة / إثبات إيراد",
  receipt: "قبض عميل",
  allocate_credit: "تخصيص دفعة مقدمة",
  expense: "مصروف / تكلفة مورد",
  asset_purchase: "شراء معدات",
  rent_prepay: "دفع إيجار مقدم",
  advance: "سلفة موظف",
  draw: "سحب شريك",
  contribution: "مساهمة رأس مال",
  partner_loan: "تمويل مسترد من شريك",
  partner_repay: "رد مستحق شريك",
  customer_refund: "رد رصيد عميل",
  salary_accrual: "إثبات راتب الشهر",
  daily_payroll: "استحقاق راتب يومي",
  task_approve: "اعتماد أجر مهمة",
  salary_payment: "دفع أجر",
  advance_apply: "تطبيق سلفة على أجر",
  ad_receipt: "قبض حملة نقداً",
  ad_invoice: "إثبات مطالبة حملة",
  ad_payment: "قبض مطالبة حملة",
  ad_spend: "إنفاق حملة من الصندوق",
  ad_spend_funded: "تمويل حملة من بطاقة خارجية",
  ad_fee: "إثبات أتعاب الحملة",
  ad_refund: "رد متبقي ميزانية حملة",
  funded_expense: "مصروف من بطاقة تمويل",
  funder_payment: "تسديد صاحب بطاقة",
  funder_transfer: "تحويل رصيد تمويل لخدمة",
  distribution_transfer: "تحويل حصة أرباح لخدمة",
  rent_accrual: "استهلاك إيجار الشهر",
  depreciation: "إهلاك قطعة",
  opening: "رصيد افتتاحي",
  fx_transfer: "تحويل دولار / سوري",
  distribution: "اعتماد توزيع أرباح",
  distribution_payment: "دفع حصة أرباح",
  funding_reclass: "فصل رصيد التمويل",
  reverse: "قيد عكسي",
  owner_reconciliation: "مطابقة سحب شخصي",
  bad_debt: "شطب دين معدوم",
  partnership_opening: "افتتاح الشراكة",
  bank_expense: "مصروف من بنك الشركة",
};
const records = (k) => (S.records || []).filter((r) => r.kind === k),
  get = (id) => S.records.find((r) => r.id === id),
  name = (id) => get(id)?.data.name || get(id)?.data.title || "—",
  finance = () => ["owner", "finance", "partner"].includes(S.role),
  write = () => ["owner", "finance"].includes(S.role),
  owner = () => S.role === "owner",
  canSell = () => ["owner", "finance", "sales"].includes(S.role),
  visible = () =>
    S.role === "sales"
      ? ["sales", "customers", "appointments", "settings"]
      : S.role === "staff"
        ? ["production", "settings"]
        : Object.keys(titles).filter((k) => !HIDDEN_VIEWS.has(k) && (!["personal_account", "appointments"].includes(k) || S.role === "owner")),
  m = (v) => (privateMoney ? "••••" : money(v)),
  badge = (s) =>
    `<span class="badge ${["draft", "pending", "review"].includes(s) ? "warn" : ""}">${esc(names[s] || s || "—")}</span>`;
const icon = (k) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${{ overview: '<path d="M3 10 12 3l9 7v10H3Z"/><path d="M9 20v-7h6v7"/>', capital: '<path d="M3 21h18M5 21V10l7-6 7 6v11"/><path d="M10 21v-6h4v6"/>', history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', customers: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M2 21v-3c0-6 12-6 12 0v3m1-7c5-2 7 2 7 5v2"/>', contracts: '<path d="M5 3h14v18H5Z"/><path d="M8 8h8M8 12h8M8 16h5"/>', production: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="m10 9 5 4-5 4Z"/>', finance: '<rect x="2" y="6" width="20" height="14" rx="3"/><path d="M3 6V3h15v3m-2 6h6"/>', payroll: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-3c0-7 16-7 16 0v3"/>', sales: '<path d="m3 18 6-6 4 3 8-10m-6 0h6v6"/>', appointments: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>', campaigns: '<path d="m4 9 16-5v15L4 14Zm2 5 2 7h4l-2-6"/>', partners: '<path d="m3 9 5-5 4 3 4-3 5 5-3 10H6Z"/><path d="m7 12 5 4 5-4"/>', reports: '<path d="M4 3h16v18H4ZM8 7h8m-8 5h8m-8 5h5"/>', settings: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>' }[k] || ""}</svg>`;
const btn = (label, action, extra = "", cls = "") =>
  `<button class="btn ${cls}" data-action="${action}" ${extra}>${label}</button>`;
const empty = (text, cta = "") =>
  `<div class="empty"><strong>${text}</strong>ابدأ بسجل واضح، وكل حركة مالية بتأكيد مستقل.${cta}</div>`;
const stat = (title, value, note, cls = "") =>
  `<div class="card stat"><small>${title}</small><b class="${cls}">${value}</b><span>${note}</span></div>`;
const action = (op, label, idkey, id) =>
  btn(
    label || opnames[op],
    "post",
    `data-op="${op}" ${idkey ? `data-${idkey}="${id}"` : ""}`,
    "small",
  );
const toolbar = (addLabel, kind) =>
  `<div class="toolbar"><input id="search" type="search" value="${esc(search)}" placeholder="بحث بالاسم أو الوصف" aria-label="بحث">${addLabel && (write() || (S.role === "sales" && kind === "customer")) ? btn("+ " + addLabel, "record", `data-kind="${kind}"`, "primary") : ""}</div>`;
const filtered = (list) =>
  list.filter((r) =>
    JSON.stringify(r.data).toLowerCase().includes(search.toLowerCase()),
  );
const mapURL = (d = {}) => {
  const lat = Number(d.latitude),
    lng = Number(d.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng)
    ? `https://www.google.com/maps?q=${lat},${lng}`
    : "";
};
const socialURL = (value = "", network = "instagram") => {
  const raw = String(value).trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return safeURL(raw);
  const handle = raw.replace(/^@/, "").replace(/^\/+|\/+$/g, "");
  return network === "facebook"
    ? `https://www.facebook.com/${encodeURIComponent(handle)}`
    : `https://www.instagram.com/${encodeURIComponent(handle)}`;
};
const table = (headers, rows) =>
  `<div class="card table-card"><div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.join("") : `<tr><td colspan="${headers.length}">${empty("لا توجد سجلات لهذه الفترة")}</td></tr>`}</tbody></table></div></div>`;
function toast(msg, error = false) {
  const el = document.querySelector("#toast");
  el.className = "toast";
  el.textContent = msg;
  el.style.background = error ? "#9a443b" : "";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.textContent = "";
    el.className = "";
  }, 5000);
}
async function rpc(n, p = {}) {
  const { data, error } = await rpcWithSessionRecovery(sb,n,p,{
    onRetry:()=>toast("جاري إعادة الاتصال بخدمة تسجيل الدخول…")
  });
  if(error) throw Object.assign(new Error(authErrorMessage(error)),{code:error.code,authKind:authIssue(error)});
  return data;
}
async function load(force = false) {
  if (busy) return;
  busy = true;
  try {
    let d = await rpc("rwa2_snapshot");
    const syncKey = "riwaa-daily-" + today();
    if (
      ["owner", "finance"].includes(d.role) &&
      sessionStorage.getItem(syncKey) !== "1"
    ) {
      const synced = await rpc("rwa2_sync_daily");
      sessionStorage.setItem(syncKey, "1");
      if (synced?.changed) d = await rpc("rwa2_snapshot");
    }
    if (!force && d.revision === S.revision) {
      lastLoad = Date.now();
      return;
    }
    S = d;
    lastLoad = Date.now();
    startEvents();
    if (S.role === "sales" && !salesPortal) {
      location.replace("../sales/");
      return;
    }
    if (!visible().includes(view)) view = visible()[0];
    render();
    registerAppToken().catch(() => {});
  } catch (e) {
    if (!S.role) blocked(e);
    else toast("تعذر تحميل آخر البيانات: " + e.message, true);
  } finally {
    busy = false;
  }
}
async function mutate(fn) {
  if (busy) throw Error("عملية أخرى قيد الحفظ");
  busy = true;
  try {
    const result = await fn();
    if (!result?.ok) throw Error("الخادم لم يؤكد الحفظ");
    const fresh = await rpc("rwa2_snapshot");
    S = fresh;
    lastLoad = Date.now();
    modal.close();
    render();
    chan.postMessage({ revision: S.revision });
    toast(
      result.duplicate
        ? "العملية محفوظة سابقاً؛ لم تتكرر"
        : "تم الحفظ واعتماد العملية",
    );
    return result;
  } finally {
    busy = false;
    if (pendingUpdate && !modal.open) {
      pendingUpdate = false;
      queueMicrotask(() => load());
    }
  }
}
// Mobile: thumb-reach bottom bar with the 4 daily pages + "more" for the rest.
function bottomNav() {
  const main = ["overview", "customers", "contracts", "appointments"].filter((k) => visible().includes(k));
  const short = { overview: "الملخص", customers: "الزباين", contracts: "العقود", appointments: "مواعيدي" };
  return `<nav class="bottom-nav" aria-label="تنقل سريع">${main.map((k) => `<button data-action="nav" data-view="${k}" class="${view === k ? "active" : ""}">${icon(k)}<span>${short[k]}</span></button>`).join("")}<button data-action="menu" class="${main.includes(view) ? "" : "active"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>المزيد</span></button></nav>`;
}
function render() {
  if (salesPortal) {
    renderSalesPortal();
    return;
  }
  const closed = S.periods?.some((p) => p.month === month && p.closed),
    migrated = records("config").find(
      (x) => x.data.key === "migration_cutover",
    );
  app.innerHTML = `<div class="layout"><aside class="sidebar"><div class="brand"><img src="../dashboard/riwa-logo.png" alt="شعار رواء"><div><b>رواء ستوديو</b><small>دفتر الشركة · ${VERSION}</small></div></div><nav class="nav" aria-label="الأقسام">${visible()
    .map(
      (k) =>
        `<button data-action="nav" data-view="${k}" class="${view === k ? "active" : ""}" aria-current="${view === k ? "page" : "false"}">${icon(k)}${titles[k]}</button>`,
    )
    .join(
      "",
    )}</nav><div class="sidebar-footer"><div><b>${esc(S.name)}</b> ${badge(S.role)}</div>${S.role !== "partner" ? '<a href="../dashboard/" target="_blank" rel="noopener">↗ فتح الداش بورد السابق</a>' : ""}<button data-action="logout">تسجيل الخروج</button></div></aside><main class="main"><header class="topbar"><div><div class="breadcrumbs">مساحة العمل / ${titles[view]}</div><h1>${selected && view === "customers" ? esc(name(selected)) : titles[view]}</h1></div><div class="top-actions">${btn("☰", "menu", "", "mobile-menu")}${finance() || S.role === "sales" ? `<input type="month" id="month" value="${month}" aria-label="الفترة المعروضة">` : ""}${closed ? badge("closed") : ""}${btn(privateMoney ? "إظهار المبالغ" : "إخفاء المبالغ", "privacy", "", "small")}${btn("تحديث", "refresh", "", "small")}<span class="sync">محفوظ · بعد كل عملية</span></div></header><div id="content">${{ overview: overview, capital: capitalPage, history: historyPage, customers: customers, contracts: agreements, production: production, finance: cash, payroll: payroll, sales: sales, appointments: appointments, campaigns: campaigns, partners: partners, company_bank: companyBank, partnership_reserve: partnershipReserve, personal_account: personalAccount, reports: reports, settings: settings }[view]()}</div></main><div class="nav-backdrop" data-action="menu"></div>${bottomNav()}</div>`;
  bind();
}
function renderSalesPortal() {
  const allowed = ["owner", "finance", "sales"].includes(S.role),
    portalViews = ["sales", "customers", "contracts", "appointments"],
    portalTitles = {
      sales: "متابعة المبيعات",
      customers: "داتا العملاء",
      contracts: "العقود",
      appointments: "المواعيد",
    };
  if (!allowed) {
    app.innerHTML = `<section class="card login"><img src="../dashboard/riwa-logo.png" alt="رواء"><h1>بوابة فريق المبيعات</h1><p class="error" style="margin:20px 0">هذا الحساب غير مخوّل لفتح بوابة المبيعات.</p><button class="btn primary" data-action="logout">تسجيل الخروج</button></section>`;
    bind();
    return;
  }
  if (!portalViews.includes(view)) view = "sales";
  const page = {
    sales,
    customers: salesCustomers,
    contracts: salesContracts,
    appointments,
  }[view];
  app.innerHTML = `<div class="sales-portal"><header class="sales-portal-header"><a class="sales-portal-brand" href="./" aria-label="بوابة مبيعات رواء"><img src="../dashboard/riwa-logo.png" alt="شعار رواء"><span><b>رواء ستوديو</b><small>بوابة فريق المبيعات</small></span></a><nav class="sales-portal-nav" aria-label="أقسام بوابة المبيعات">${portalViews
    .map(
      (k) =>
        `<button data-action="nav" data-view="${k}" class="${view === k ? "active" : ""}" aria-current="${view === k ? "page" : "false"}">${icon(k)}<span>${portalTitles[k]}</span></button>`,
    )
    .join("")}</nav><div class="sales-portal-account"><span><b>${esc(S.name)}</b><small>حساب ${esc(names[S.role] || S.role)}</small></span>${btn("خروج", "logout", "", "small")}</div></header><main class="sales-portal-main"><div class="sales-portal-top"><div><small>مساحة المبيعات</small><h1>${portalTitles[view]}</h1></div><div class="top-actions"><input type="month" id="month" value="${month}" aria-label="الفترة المعروضة">${btn("تحديث", "refresh", "", "small")}<span class="sync">محفوظ · بعد كل عملية</span></div></div><div id="content">${page()}</div></main></div>`;
  bind();
}
function overview() {
  const l = ledger(S, month),
    clients = records("customer"),
    due = round(
      clients.reduce(
        (s, c) => s + Math.max(0, customerBalance(S, c.id, month).due),
        0,
      ),
    ),
    credit = round(
      clients.reduce(
        (s, c) => s + Math.max(0, customerBalance(S, c.id, month).credit),
        0,
      ),
    ),
    tasks = records("task").filter((t) =>
      ["doing", "review"].includes(t.data.status),
    ),
    agreement = records("agreement").find(
      (a) => a.data.status === "active" && a.data.start_date <= month + "-31",
    ),
    pct = agreement?.data.partner_pct ?? 35,
    cyc = profitCycle(S),
    cycleLabel = "من " + cyc.start + " حتى اليوم",
    boxes = cashBoxes(S);
  if (boxes?.model === 2) return boxesOverview2(boxes, cyc);
  if (boxes) return (owner() ? boxesUpgradeNotice() : "") + boxesOverview(boxes, cyc, agreement);
  return `<div class="welcome"><div><h2>أهلاً، ${esc(S.name)}.</h2><p>المال، العمل، والالتزامات في مكان واضح.</p></div>${write() ? btn("+ تسجيل عملية", "choose-post", "", "primary") : badge("partner")}</div><div class="grid">${stat("إيراد الدورة", m(cyc.revenue), "باقات وتمويل · " + cycleLabel, "positive")}${stat("تكاليف الدورة", m(cyc.expenses), "تشمل المستحق والمدفوع", "negative")}${stat("نتيجة الدورة", m(cyc.profit), cyc.ready ? "جاهزة للاعتماد والتقسيم" : cyc.open.length + " باقة/حملة لسا مفتوحة", cyc.profit < 0 ? "negative" : "positive")}${stat("مطلوب من العملاء", m(due), "رصيد لصالحهم: " + m(credit))}</div><div class="hero-grid"><section class="card cash-card"><div class="section-title"><h2>الموجود في الصندوق</h2><small>المبالغ الأصلية</small></div><div class="cash-values"><div><small>الدولار الأمريكي</small><b>${m(l.usd)}</b></div><div><small>الليرة السورية</small><b>${privateMoney ? "••••" : money(l.syp, "SYP")}</b></div></div><div class="cash-footer"><div><small>أجور مستحقة</small><b>${m(-l.balance("wages_due"))}</b></div><div><small>ميزانيات حملات متبقية</small><b>${m(-l.balance("ad_funds"))}</b></div><div><small>بنك / بطاقة</small><b>${m(l.bank)}</b></div></div></section>${partnerShares(cyc, l, agreement)}</div>${cycleCard(cyc)}<div class="two"><section class="card"><div class="section-title"><h2>اللي يحتاج متابعة</h2></div><div class="row"><span>مخرجات قيد التنفيذ أو المراجعة</span><b>${tasks.reduce((s, t) => s + Number(t.data.qty || 1), 0)}</b></div><div class="row"><span>عقود انتهت وتحتاج تسوية</span><b>${records("contract").filter((c) => c.data.end_date < today() && c.data.status === "active").length}</b></div><div class="row"><span>رصيد خدمات مؤجلة</span><b>${m(-l.balance("deferred"))}</b></div><div class="row"><span>مستحقات موردين وشركاء وتمويل</span><b>${m(-l.balance("supplier_due") - l.balance("partner_due") - l.balance("funder_due"))}</b></div></section><section class="card"><div class="section-title"><h2>آخر الحركات</h2>${btn("السجل الكامل", "nav", 'data-view="reports"', "small")}</div>${
    l.journals
      .slice(-4)
      .reverse()
      .map(
        (j) =>
          `<div class="row"><div><b>${esc(j.note)}</b><small>${esc(j.date)} · ${opnames[j.op] || esc(j.op)}</small></div><b class="amount">${m(j.lines.reduce((s, x) => s + Number(x.debit), 0))}</b></div>`,
      )
      .join("") || empty("أول عملية تبدأ من هنا")
  }</section></div>`;
}
/* Partner shares come from the whole cycle's profit after every cost (salaries, admin, ad
   faces…), never from the cash box. Beside each share: the advances the partner owes the
   company (deducted) and what the company owes the partner (added). Mohammad's personal
   advances stay owner-only. */
/* Simple summary: three cash boxes, where the money physically is, what is owed, and the
   expected partner shares. Everything else (cycle accounting, month figures) is one click away. */
const BOX_NAMES = { packages: "صندوق الباقات", capital: "صندوق رأس المال", campaigns: "صندوق الحملات", campaign_profits: "صندوق ربح الحملات" };
function boxesOverview(bx, cyc, agreement) {
  const now = ledger(S, today().slice(0, 7)), b = bx.boxes;
  const partners = records("partner"), me = partners.find((x) => x.data.name?.includes("محمد")), ay = partners.find((x) => x !== me);
  const myAdv = me ? round(now.balance("owner_advance", me.id) + now.balance("advance", me.id)) : 0, ayDebt = ay ? round(-now.balance("partner_due", ay.id)) : 0;
  const excluded = new Set(records("config").find((r) => r.data.key === "profit_cycles")?.data.excluded || []);
  // packages invoiced before the partnership start belong to the old books, not to the boxes
  const floor = agreement?.data.start_date || "2026-11-02", firstInvoice = new Map();
  for (const j of S.journals || []) if (j.op === "invoice" && j.payload?.contract_id && !(firstInvoice.get(j.payload.contract_id) <= j.date)) firstInvoice.set(j.payload.contract_id, j.date);
  const pkgDue = round(records("contract").filter((c) => !excluded.has(c.id) && c.data.status !== "cancelled" && (isRetainer(c) || (firstInvoice.get(c.id) || "") >= floor)).reduce((s, c) => s + Math.max(0, now.balance("receivable", null, c.id)), 0));
  const wages = round(-now.balance("wages_due"));
  const campaignCredit = round(records("customer").reduce((s, c) => s + Math.max(0, customerBalance(S, c.id, today().slice(0, 7)).credit), 0));
  const fundingDue = round(records("campaign").filter((c) => c.data.managed_funding).reduce((s, c) => s + Math.max(0, now.balance("receivable", null, null, c.id)), 0));
  const pkgEnd = round(b.packages + pkgDue - wages), pool = round(pkgEnd + Math.max(0, b.campaign_profits)), pct = Number(agreement?.data.partner_pct ?? 35);
  const ayShare = round(pool * pct / 100), myShare = round(pool - ayShare);
  const card = (key, sub, rows, tone = "") => `<section class="card box-card ${tone}"><div class="section-title"><h2>${BOX_NAMES[key]}</h2></div><div class="stat"><b>${m(b[key])}</b><span>${sub}</span></div>${rows.map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join("")}</section>`;
  const recent = bx.moves.slice(-6).reverse().map((x) => `<div class="row"><span>${esc(x.note)}<small>${esc(x.date)} · ${BOX_NAMES[x.box]}</small></span><b>${x.amount > 0 ? "+" : ""}${m(x.amount)}</b></div>`).join("");
  return `<div class="boxes-page"><div class="welcome"><div><h2>أهلاً، ${esc(S.name)}.</h2><p>كل المصاري بثلاث صناديق: الباقات، الحملات، وربح الحملات.</p></div><div class="actions">${write() ? btn("+ تسجيل عملية", "choose-post", "", "primary") : ""}${owner() ? btn("نقل بين الصناديق", "box-transfer", "", "") : ""}</div></div>
  <div class="grid boxes-grid">
   ${card("packages", "دفعات الباقات · منه الرواتب والتكسي والقهوة", [["كاش بإيدك", m(b.packages)], ["رواتب لسا مطلوبة", m(wages)], ["باقي عالزباين من الباقات", m(pkgDue)], ["المتوقع بعد ما يتسكروا", m(pkgEnd)]], b.packages < 0 ? "negative" : "")}
   ${card("campaigns", "مصاري إعلانات الزباين · منه إيداعات البطاقة", [["عالبطاقة", m(now.bank)], ["كاش بإيدك", m(round(b.campaigns - now.bank))], ["رصيد زباين مقدّم", m(campaignCredit)], ["مطلوب عالحملات (متل فاخوري)", m(fundingDue)], ["دين أيهم بالبطاقة", m(ayDebt)]], b.campaigns < 0 ? "negative" : "")}
   ${card("campaign_profits", "أجور الحملات · منه الاشتراكات · ما بينقسم إلا إذا في فائض", [["كاش بإيدك", m(b.campaign_profits)], ["فائض قابل للتقسيم", m(Math.max(0, b.campaign_profits))]], b.campaign_profits < 0 ? "negative" : "")}
  </div>
  <div class="grid three">${stat("الصندوق (كاش)", m(now.usd), "بإيدك")}${stat("البطاقة", m(now.bank), "مسحوبة من صندوق الحملات")}${stat("المجموع", m(round(now.usd + now.bank)), bx.total === round(now.usd + now.bank) ? "مطابق للصناديق ✓" : "الصناديق: " + m(bx.total) + " — في فرق للمراجعة", Math.abs(bx.total - round(now.usd + now.bank)) > 0.01 ? "negative" : "positive")}</div>
  <div class="two"><section class="card"><div class="section-title"><h2>ديون لازم ترجع</h2></div><div class="row"><span>للأيهم (حطّ من جيبه)</span><b>${m(ayDebt)}</b></div>${owner() ? `<div class="row"><span>سلف محمد (عليه للشركة)</span><b>${m(myAdv)}</b></div>` : ""}${Object.entries(bx.loans).map(([k, v]) => `<div class="row"><span>${esc(BOX_NAMES[k.split(">")[1]] || k)} مستلف من ${esc(BOX_NAMES[k.split(">")[0]] || "")}</span><b>${m(v)}</b></div>`).join("")}${bx.review.length ? `<p class="hint">${bx.review.length} حركة ما عرفت لأي صندوق — بتحتاج مراجعة.</p>` : ""}</section>
  <section class="card"><div class="section-title"><h2>الحصص المتوقعة بآخر الدورة</h2></div><small>صندوق الباقات بعد ما يتسكروا (${m(pkgEnd)}) + فائض ربح الحملات (${m(Math.max(0, b.campaign_profits))}) = ${m(pool)}</small><div class="row"><span><b>محمد ${100 - pct}%</b></span><b>${m(myShare)}</b></div>${owner() ? `<div class="row"><span>بعد السلف (−${m(myAdv)})</span><b>${m(round(myShare - myAdv))}</b></div>` : ""}<div class="row"><span><b>أيهم ${pct}%</b></span><b>${m(ayShare)}</b></div><div class="row"><span>مع دينه (+${m(ayDebt)})</span><b>${m(round(ayShare + ayDebt))}</b></div><small>تقديري · قبل رواتب الأيام الجاية</small></section></div>
  <section class="card"><div class="section-title"><h2>آخر حركات الصناديق</h2></div>${recent || '<p class="muted">ما في حركات بعد المطابقة (' + esc(bx.from) + ')</p>'}</section>
  <details><summary>تفاصيل الدورة المحاسبية والباقات والحملات المفتوحة</summary>${cycleCard(cyc)}</details></div>`;
}
/* ===== Two-box model (Dec 2026) ===== */
const MY_PARTY = () => records("partner").find((x) => x.data.name?.includes("محمد"));
function packagesDue() {
  const mo = today().slice(0, 7);
  const fundingDue = round(records("campaign").reduce((s, c) => s + Math.max(0, ledger(S, mo).balance("receivable", null, null, c.id)), 0));
  const all = round(records("customer").reduce((s, c) => s + Math.max(0, customerBalance(S, c.id, mo).due), 0));
  return { packages: round(all - fundingDue), campaigns: fundingDue };
}
function itemCycle(c) {
  return c.data.profit_cycle ? Number(c.data.profit_cycle) : (c.data.start_date || c.data.ad_date || "") >= "2026-11-02" ? 1 : 0;
}
function duesByCycle() {
  // per customer: split what he owes by the cycle of each unpaid package/campaign; anything left is old debt
  const mo = today().slice(0, 7), l = ledger(S, mo), out = {};
  const items = [...records("contract"), ...records("campaign")].filter((c) => c.data.status !== "cancelled");
  for (const cu of records("customer").filter((c) => c.data.status !== "cancelled")) {
    const total = Math.max(0, customerBalance(S, cu.id, mo).due);
    if (total <= 0.005) continue;
    const mine = items.filter((c) => c.data.customer_id === cu.id).map((c) => ({ k: itemCycle(c), d: l.balance("receivable", null, c.kind === "contract" ? c.id : null, c.kind === "campaign" ? c.id : null) })).filter((x) => x.d > 0.005);
    const tagged = mine.reduce((s, x) => s + x.d, 0), scale = tagged > total ? total / tagged : 1;
    for (const x of mine) out[x.k] = round((out[x.k] || 0) + x.d * scale);
    if (total - tagged > 0.005) out[0] = round((out[0] || 0) + total - tagged);
  }
  return out;
}
function boxesUpgradeNotice() {
  return `<div class="notice"><b>صار في صندوقين بس: الباقات ورأس المال.</b> البطاقة تسكّرت وصندوق الحملات صار رأس مال. ${btn("تفعيل الصندوقين", "boxes-v2", "", "primary small")}</div>`;
}
function settleCard(st) {
  if (!st || st.left <= 0) return "";
  const me = MY_PARTY();
  const rows = [
    ...st.partners.filter((p) => owner() || p.party_id !== me?.id).map((p) => ({ ...p, name: p.party_id === me?.id ? "محفظة محمد" : p.name })),
    { name: "صندوق رأس المال", ...st.capital },
  ];
  const next = rows.find((r) => r.left > 0);
  return `<section class="card"><div class="section-title"><h2>تسكير الدورة ${st.cycle}</h2><small>بالترتيب: الحصص أول، بعدين رأس المال</small></div>${rows.map((r) => `<div class="row"><span><b>${esc(r.name)}</b><small>من أصل ${m(r.amount)} · اندفع ${m(r.paid)}</small></span><b class="${r.left > 0 ? "" : "positive"}">${r.left > 0 ? m(r.left) : "✓ خالص"}</b></div>`).join("")}${next ? `<p class="hint">أول ما يدفع زبون، الدفعة بتروح لـ <b>${esc(next.name)}</b>.</p>` : ""}</section>`;
}
// Mohamad's fixed monthly salary (taken from his own share) and what he can still withdraw this cycle.
function ownerWallet(bx) {
  const plan = { salary: 150, from: "2027-01-01", debt_plan: { 2: 200, 3: 205 }, ayham_first: 86.41, cycles: { 2: { start: "2027-01-01", end: "2027-02-01" } }, ...(bx.config.data.owner_plan || {}) };
  const me = MY_PARTY(), k = bx.active, cyc = plan.cycles?.[k] || {}, start = cyc.start > plan.from ? cyc.start : plan.from, t = today();
  const months = t < start ? 0 : (Number(t.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(t.slice(5, 7)) - Number(start.slice(5, 7)) + 1;
  const reversed = new Set((S.journals || []).filter((j) => j.reversal_of).map((j) => j.reversal_of));
  const drawn = me ? round((S.journals || []).filter((j) => !j.reversal_of && !reversed.has(j.id) && j.date >= start && (!cyc.end || j.date < cyc.end)).flatMap((j) => j.lines || []).filter((l) => l.account === "drawings" && l.party_id === me.id).reduce((a, l) => a + Number(l.debit) - Number(l.credit), 0)) : 0;
  const earned = round(plan.salary * Math.max(0, months));
  return { plan, start, end: cyc.end, months, earned, drawn, available: round(earned - drawn), debt: Number(bx.config.data.owner_deferred_debt || 0), repay: Number(plan.debt_plan?.[k] || 0), cycle: k };
}
function walletCard(bx) {
  if (!owner()) return "";
  const w = ownerWallet(bx), next = w.start > today() ? `راتب أول شهر بينفتح ${esc(w.start)}` : `${w.months} شهر × ${m(w.plan.salary)} · سحبت هالدورة ${m(w.drawn)}`;
  const toAyham = Math.min(w.repay, Number(w.plan.ayham_first || 0)), toCap = round(w.repay - toAyham);
  return `<section class="card wallet-card"><div class="section-title"><h2>متاح إلك تسحب</h2><small>راتبك ${m(w.plan.salary)} بالشهر من حصتك · الباقي من حصتك بعد نهاية الدورة ${w.cycle}</small></div>
   <div class="money-grid"><div><small>متاح هلّق</small><b class="${w.available < 0 ? "negative" : "positive"}">${m(w.available)}</b><small>${next}</small></div><div><small>دينك لرأس المال</small><b>${m(w.debt)}</b><small>بترجّع منو ${m(w.repay)} من حصة الدورة ${w.cycle}${w.repay ? ` (${m(toAyham)} لأيهم أول، ${m(toCap)} لرأس المال)` : ""}</small></div></div>
   ${w.available < 0 ? `<div class="notice"><b>سحبت أكتر من راتبك هالدورة بـ ${m(-w.available)}.</b> هالمبلغ بينخصم من حصتك آخر الدورة.</div>` : ""}</section>`;
}
function boxesOverview2(bx, cyc) {
  const mo = today().slice(0, 7), now = ledger(S, mo), st = bx.settle;
  const open = st && st.left > 0 ? [bx.settling, bx.active] : [bx.active];
  const k = open.includes(boxCycle) ? boxCycle : open[0];
  const dues = duesByCycle(), cash = round(bx.cycles[k] || 0);
  const due = round((dues[k] || 0) + (k === bx.active ? dues[0] || 0 : 0));
  const wages = k === bx.active ? round(-now.balance("wages_due")) : 0, owed = k === bx.settling && st ? st.left : 0;
  const expected = round(cash + due - wages - owed);
  const label = (n) => n === bx.active ? `الدورة ${n} · الشغل الحالي` : `الدورة ${n} · عم تتسكّر`;
  const tabs = open.length > 1 ? `<div class="cycle-tabs">${open.map((n) => `<button class="btn ${n === k ? "primary" : ""}" data-action="box-cycle" data-cycle="${n}">${label(n)}</button>`).join("")}</div>` : "";
  const recent = bx.moves.filter((x) => x.cycle === k).slice(-8).reverse().map((x) => `<div class="row"><span>${esc(x.note)}<small>${esc(x.date)}</small></span><b class="${x.amount < 0 ? "negative" : "positive"}">${x.amount > 0 ? "+" : ""}${m(x.amount)}</b></div>`).join("");
  return `<div class="boxes-page"><div class="welcome"><div><h2>أهلاً، ${esc(S.name)}.</h2><p>كل دورة إلها صندوق لحالها.</p></div><div class="actions">${write() ? btn("✍️ عقد جديد", "contract-new", "", "primary") + btn("+ تسجيل عملية", "choose-post", "", "") : ""}${owner() ? btn("نقل لرأس المال", "box-transfer", "", "") : ""}</div></div>
  ${owner() && bx.settling === 1 && currentCycleNo(S) === 1 ? `<div class="notice"><b>الدورة 1 خلص شغلها.</b> اعتمد إغلاقها لحتى كل زبون أو باقة أو راتب جديد يروح عالدورة 2. ${btn("اعتماد إغلاق الدورة 1", "close-cycle1", "", "primary small")}</div>` : ""}
  ${k === bx.active ? walletCard(bx) : ""}
  ${tabs}
  <section class="card box-card main-box"><div class="section-title"><h2>صندوق ${label(k)}</h2><small>${k === bx.settling ? "خلص شغلها · عم ينقبض ويتوزّع" : "الشغل اليومي: قبض، رواتب، مصاريف"}</small></div>
   <div class="money-grid"><div><small>معك هلّق</small><b class="${cash < 0 ? "negative" : ""}">${m(cash)}</b></div><div><small>${k === bx.settling ? "بيضل بعد التسكير" : "بيضل معك بآخر الدورة"}</small><b class="${expected < 0 ? "negative" : ""}">${m(expected)}</b></div></div>
   <div class="row"><span><b>+ جاي من الزباين</b></span><b>${m(due)}</b></div>${k === bx.active && dues[0] ? `<div class="row sub"><span>منها ديون قديمة من قبل الدورات</span><b>${m(dues[0])}</b></div>` : ""}
   ${owed ? `<div class="row"><span><b>− تسكير الدورة</b> (حصص ورأس مال)</span><b>${m(owed)}</b></div>` : ""}
   ${k === bx.active ? `<div class="row"><span><b>− رواتب لسا ما اندفعت</b></span><b>${m(wages)}</b></div>` : ""}
  </section>
  ${cycleButtons(bx, k)}
  ${k === bx.settling ? settleCard(st) : ""}
  <section class="card"><div class="section-title"><h2>آخر عمليات ${label(k)}</h2>${btn("السجل الكامل", "nav", 'data-view="reports"', "small")}</div>${recent || '<p class="muted">ما في عمليات بعد.</p>'}</section>
  <details><summary>تفاصيل الدورة المحاسبية</summary>${cycleCard(cyc)}</details></div>`;
}
/* ===== Cycle end / finalize / history ===== */
const CYCLE1_SUMMARY = { cycle: 1, start: "2026-11-02", end: "2026-12-11", revenue: 1847.97, expenses: 477.85, profit: 1370.12, salary: 0, owner: 890.58, partner: 479.54, capital: 360.73, note: "باقات 1,620$ + أجور حملات 227.97$ · قبل نظام الراتب 10%" };
const isCost = (code) => /_cost$/.test(code);
function cycleEstimate(k) {
  // estimated profit of cycle k: full price of its packages + campaign fees − every cost that belongs to it
  const bx = cashBoxes(S), from = bx?.from || "9999", moved = records("config").find((r) => r.data.key === "profit_cycles")?.data?.journal_cycles || {};
  const byId = new Map(S.records.map((r) => [r.id, r])), tag = (l) => { const r = byId.get(l.contract_id) || byId.get(l.campaign_id); return r ? itemCycle(r) : 0; };
  const pkgs = records("contract").filter((c) => c.data.status !== "cancelled" && Number(c.data.profit_cycle || 0) === k);
  const revenue = round(pkgs.reduce((s, c) => s + Number(c.data.price || 0), 0) + records("campaign").filter((c) => c.data.status === "closed" && Number(c.data.profit_cycle || 0) === k).reduce((s, c) => s + Number(c.data.fee || 0), 0));
  let expenses = 0; const lines = [];
  for (const j of S.journals || []) {
    const sign = j.op === "reverse" || j.reversal_of ? -1 : 1;
    for (const l of j.lines || []) {
      if (!isCost(l.account)) continue;
      const amt = (Number(l.debit) - Number(l.credit));
      const c = moved[j.id] != null ? Number(moved[j.id]) : tag(l) || (j.date > from ? bx.active : 0);
      if (c !== k) continue;
      expenses += amt; lines.push({ date: j.date, note: j.note, amount: round(amt) });
    }
    void sign;
  }
  expenses = round(expenses);
  const profit = round(revenue - expenses), salary = round(profit * 0.10), owner = round(profit * 0.55), partner = round(profit - salary - owner);
  return { cycle: k, revenue, expenses, profit, salary, owner, partner, packages: pkgs.length, lines };
}
function cycleButtons(bx, k) {
  if (!owner()) return "";
  if (k === bx.settling) {
    const st = bx.settle, dues = duesByCycle()[k] || 0, ready = dues <= 0.005, carry = st?.left || 0;
    return `<div class="cycle-actions">${btn("تصفية الدورة " + k, "cycle-finalize", `data-cycle="${k}" ${ready ? "" : "disabled"}`, ready ? "primary" : "")}<small class="muted">${!ready ? "بتشتغل لما ينقبض كلشي (" + m(dues) + " لسا عالزباين)" : carry > 0.005 ? "كلشي انقبض · الباقي من الحصص (" + m(carry) + ") بيترحّل عالدورة " + bx.active : "كل شي انقبض وتوزّع · فيك تسكّرها نهائياً"}</small></div>`;
  }
  return `<div class="cycle-actions">${btn("إنهاء الدورة " + k, "cycle-end", `data-cycle="${k}"`, "primary")}<small class="muted">بيحسب الربح والحصص هلّق، وكل شي جديد بيروح عالدورة ${k + 1}. فيك تضيف مصاريف عليها بعدين.</small></div>`;
}
function historyPage() {
  const bx = cashBoxes(S), cfg = bx?.config?.data || {}, hist = [...(cfg.history || [])];
  if (!hist.some((h) => h.cycle === 1)) hist.unshift({ ...CYCLE1_SUMMARY, status: bx?.settle?.cycle === 1 ? "ending" : "closed" });
  if (bx?.settle && !hist.some((h) => h.cycle === bx.settle.cycle)) hist.push({ ...(cfg.settlement?.summary || {}), cycle: bx.settle.cycle, status: "ending" });
  const live = bx ? cycleEstimate(bx.active) : null;
  const row = (h, liveRow) => `<tr><td><b>الدورة ${h.cycle}</b><br><small>${esc(h.start || "")}${h.end ? " → " + esc(h.end) : " → لهلّق"}</small></td><td>${liveRow ? badge("active") : h.status === "ending" ? '<span class="badge warn">عم تتسكّر</span>' : badge("closed")}</td><td class="amount">${m(h.revenue)}</td><td class="amount negative">${m(h.expenses)}</td><td class="amount ${h.profit < 0 ? "negative" : "positive"}"><b>${m(h.profit)}</b></td><td><small>${h.salary ? "راتب محمد " + m(h.salary) + "<br>" : ""}محمد ${m(h.owner)} · أيهم ${m(h.partner)}${h.capital ? "<br>رأس مال " + m(h.capital) : ""}</small></td></tr>`;
  const rows = hist.map((h) => row(h, false));
  if (live) rows.push(row({ ...live, start: bx.from }, true));
  return `<div class="welcome"><div><h2>تاريخ الشركة</h2><p>كل دورة: قديش دخل، قديش انصرف، وقديش طلع ربح بعد كل مصروف وراتب.</p></div></div>${table(["الدورة", "الحالة", "الدخل", "المصاريف", "الربح", "التوزيع"], rows)}${live ? `<details class="card"><summary>مصاريف الدورة ${live.cycle} لهلّق (${m(live.expenses)})</summary>${live.lines.map((x) => `<div class="row"><span>${esc(x.note || "")}<small>${esc(x.date)}</small></span><b>${m(x.amount)}</b></div>`).join("") || '<p class="muted">ما في مصاريف بعد.</p>'}</details>` : ""}`;
}
function capitalPage() {
  const bx = cashBoxes(S);
  if (bx?.model !== 2) return `<div class="empty"><strong>صندوق رأس المال بيشتغل بعد تفعيل الصندوقين.</strong>${owner() ? btn("تفعيل الصندوقين", "boxes-v2", "", "primary") : ""}</div>`;
  const b = bx.boxes, st = bx.settle, deferred = Number(bx.config.data.owner_deferred_debt || 0);
  const moves = bx.moves.filter((x) => x.box === "capital" || x.from === "capital").slice().reverse().map((x) => `<div class="row"><span>${esc(x.note)}<small>${esc(x.date)}</small></span><b class="${x.box === "capital" && x.amount > 0 ? "positive" : "negative"}">${x.box === "capital" ? (x.amount > 0 ? "+" : "") + m(x.amount) : "−" + m(x.amount)}</b></div>`).join("");
  return `<div class="boxes-page"><div class="welcome"><div><h2>صندوق رأس المال</h2><p>مصاري الشركة لتطويرها: معدات وغيرها. ما بينقسم على الشركا.</p></div><div class="actions">${owner() ? btn("نقل لرأس المال", "box-transfer", "", "primary") : ""}</div></div>
  <section class="card box-card main-box"><div class="money-grid"><div><small>بالصندوق هلّق</small><b>${m(b.capital)}</b></div><div><small>بيصير بعد ما يرجعلو كلشي</small><b>${m(round(b.capital + (st?.capital.left || 0) + (owner() ? deferred : 0)))}</b></div></div>
   ${st?.capital.left ? `<div class="row"><span>+ باقيلو من تسكير الدورة ${st.cycle}</span><b>${m(st.capital.left)}</b></div>` : ""}
   ${owner() && deferred ? `<div class="row"><span>+ دين مؤجّل على محمد</span><b>${m(deferred)}</b></div>` : ""}
  </section>
  <section class="card"><div class="section-title"><h2>حركات رأس المال</h2></div>${moves || '<p class="muted">ما في حركات بعد.</p>'}</section></div>`;
}
function partnerShares(cyc, l, agreement) {
  const partners = records("partner"), me = partners.find((x) => x.data.name?.includes("محمد")), other = partners.find((x) => x !== me);
  const block = (p, pct, share, privateRow) => {
    if (!p) return "";
    const adv = round(l.balance("owner_advance", p.id) + l.balance("advance", p.id)), debt = round(-l.balance("partner_due", p.id)), hide = privateRow && !owner();
    const net = round(share - adv + debt);
    return `<div class="partner-share"><div class="row"><span><b>${esc(p.data.name)}</b><small>${pct}% من ربح الدورة</small></span><b>${m(share)}</b></div>${hide ? "" : `<div class="row"><span>سلف عليه (بتنخصم)</span><b>${adv ? "− " + m(adv) : m(0)}</b></div><div class="row"><span>دين الشركة إله (لازم ينرد)</span><b>${debt ? "+ " + m(debt) : m(0)}</b></div><div class="row"><span><b>الصافي إله عند التسوية</b></span><b>${m(net)}</b></div>`}</div>`;
  };
  return `<section class="card"><div class="section-title"><h2>حصص الشركاء — الدورة ${cyc.no}</h2>${badge(agreement ? "active" : "draft")}</div><small>من ربح الدورة كاملة بعد كل المصاريف (رواتب، مصاريف إدارية، وجوه إعلانية) · مش من الصندوق الحالي · ${cyc.ready ? "الدورة جاهزة للتقسيم" : "تقديرية لحد ما تتسكر كل باقات وحملات الدورة"}</small>${block(me, 100 - cyc.pct, cyc.owner, true)}${block(other, cyc.pct, cyc.partner, false)}</section>`;
}
function cycleSelect(preferred) {
  const no = currentCycleNo(S), pick = Number(preferred) > no ? no + 1 : no;
  return select("profit_cycle", "الدورة", [[String(no), "الدورة الحالية (" + no + ")"], [String(no + 1), "الدورة الجاية (" + (no + 1) + ")"]], String(pick));
}
function cycleCard(cyc) {
  const item = (o) => `<div class="row"><span><b>${esc(o.name)}</b><small>${esc(o.customer)} · ${o.kind === "contract" ? "باقة" : "حملة تمويل"}${o.end ? " · تنتهي " + esc(o.end) : ""}</small></span>${btn("فتح", o.kind === "contract" ? "record" : "funding-edit", o.kind === "contract" ? `data-kind="contract" data-id="${o.id}"` : `data-id="${o.id}"`, "small")}</div>`;
  const accName = (code) => S.accounts.find((a) => a.code === code)?.name || code;
  const costRow = (x, to, label) => `<div class="row"><span><b>${esc(x.name)}</b><small>${esc(accName(x.account))} · ${esc(x.month)}</small></span><span class="actions"><b>${m(x.amount)}</b>${owner() ? btn(label, "cycle-move", `data-to="${to}" data-journals="${esc(x.journals.join(","))}"`, "small") : ""}</span></div>`;
  const costs = cyc.costs.length ? `<details><summary>رواتب وتكاليف الدورة (${m(cyc.expenses - cyc.funding.expenses)})</summary><p class="muted">الرواتب شهرية وبتنحسم من الدورة الحالية. إذا الراتب اندفع من مصاري الدورة الجاية، انقله.</p>${cyc.costs.map((x) => costRow(x, cyc.no + 1, "من مصاري الدورة الجاية")).join("")}</details>` : "";
  const movedCosts = cyc.next.costs.length ? `<details><summary>تكاليف منقولة عالدورة الجاية (${m(cyc.next.costs.reduce((t, x) => t + x.amount, 0))})</summary>${cyc.next.costs.map((x) => costRow(x, cyc.no, "رجّعها للحالية")).join("")}</details>` : "";
  const history = cyc.closed.slice().reverse().map((c) => `<div class="row"><span>${esc(c.start)} → ${esc(c.end)}<small>باقات ${m(c.packages_profit ?? 0)} · تمويل ${m(c.funding_profit ?? 0)} · إيراد ${m(c.revenue)} · تكاليف ${m(c.expenses)}</small></span><b>${m(c.profit)}<small>أيهم ${m(c.partner_share)} · محمد ${m(c.owner_share)}</small></b></div>`).join("");
  return `<section class="card cycle-card" style="margin-top:22px"><div class="section-title"><div><h2>دورة الأرباح الحالية</h2><small>الدورة رقم ${cyc.no} · من ${esc(cyc.start)} · بتضل مفتوحة لحد ما تتسكر كل باقاتها وحملاتها، مش حسب الشهر</small></div>${owner() ? btn(cyc.ready ? "اعتماد الدورة وتقسيم الربح" : "بانتظار إغلاق " + cyc.open.length, "cycle-settle", cyc.ready ? "" : "disabled", cyc.ready ? "primary" : "small") : ""}</div><div class="two"><section class="card"><div class="section-title"><h3>صندوق الباقات</h3><small>تصوير وبوستات وتصاميم · سعر الباقة كله إيراد · وعليها كل التكاليف العامة</small></div><div class="row"><span>إيراد الباقات</span><b>${m(cyc.packages.revenue)}</b></div><div class="row"><span>تكاليف (رواتب، تشغيل…)</span><b>${m(cyc.packages.expenses)}</b></div><div class="row"><span><b>ربح الباقات</b></span><b>${m(cyc.packages.profit)}</b></div></section><section class="card"><div class="section-title"><h3>صندوق التمويل</h3><small>الحملات الإعلانية الممولة · بس نسبة الأجور إيراد، ميزانية الإعلان للزبون</small></div><div class="row"><span>أجور التمويل</span><b>${m(cyc.funding.revenue)}</b></div><div class="row"><span>تكاليف مربوطة بحملات</span><b>${m(cyc.funding.expenses)}</b></div><div class="row"><span><b>ربح التمويل</b></span><b>${m(cyc.funding.profit)}</b></div></section></div><div class="money-grid"><div><small>ربح الدورة كاملة</small><b>${m(cyc.profit)}</b></div><div><small>محمد ${100 - cyc.pct}%</small><b>${m(cyc.owner)}</b></div><div><small>أيهم ${cyc.pct}%</small><b>${m(cyc.partner)}</b></div></div>${(() => { const pk = cyc.open.filter((o) => o.kind === "contract"), cp = cyc.open.filter((o) => o.kind === "campaign"); return cyc.open.length ? `${pk.length ? `<details><summary>باقات تصوير وبوستات لسا مفتوحة: ${pk.length}${cyc.expectedEnd ? " · آخرها " + esc(cyc.expectedEnd) : ""}</summary>${pk.map(item).join("")}</details>` : ""}${cp.length ? `<details><summary>حملات إعلانية ممولة لسا شغّالة: ${cp.length}</summary>${cp.map(item).join("")}</details>` : ""}` : `<p class="muted">كل الباقات والحملات مسكّرة. فيك تعتمد الدورة وتقسم الربح.</p>`; })()}${costs}${movedCosts}${cyc.next.items.length ? `<details><summary>للدورة الجاية (${cyc.no + 1}): ${cyc.next.items.length} باقة/حملة · إيرادها لهلق ${m(cyc.next.revenue)}</summary><p class="muted">هدول اخترت يروحوا عالدورة الجاية لما فتحتهن، فما بينحسبوا ولا بيأخروا الدورة الحالية، حتى لو انقبض مبلغهن مقدماً.</p>${cyc.next.items.map(item).join("")}</details>` : ""}${history ? `<details><summary>الدورات المعتمدة</summary>${history}</details>` : ""}</section>`;
}
function customerCycles(id) {
  // which profit cycle each unpaid contract of this customer belongs to
  const mo = today().slice(0, 7), l = ledger(S, mo), floor = "2026-11-02", out = new Set();
  for (const c of records("contract").filter((c) => c.data.customer_id === id && c.data.status !== "cancelled")) {
    if (l.balance("receivable", null, c.id) <= 0.005) continue;
    out.add(itemCycle(c));
  }
  for (const c of records("campaign").filter((c) => c.data.customer_id === id)) if (l.balance("receivable", null, null, c.id) > 0.005) out.add(itemCycle(c));
  const tagged = [...records("contract"), ...records("campaign")].filter((c) => c.data.customer_id === id).reduce((s, c) => s + Math.max(0, l.balance("receivable", null, c.kind === "contract" ? c.id : null, c.kind === "campaign" ? c.id : null)), 0);
  if (customerBalance(S, id, mo).due - tagged > 0.005) out.add(0);
  return [...out].sort();
}
function customers() {
  if (selected) return customerDetail();
  const mo = today().slice(0, 7);
  const list = filtered(records("customer").filter((c) => c.data.status !== "cancelled")).map((c) => ({ c, b: customerBalance(S, c.id, mo) })).sort((x, y) => (y.b.due > 0.005) - (x.b.due > 0.005) || y.b.due - x.b.due || String(x.c.data.name).localeCompare(String(y.c.data.name), "ar"));
  const cyc = (n) => n === 0 ? `<span class="badge warn">قديم · مع الدورة ${active}</span>` : `<span class="badge">الدورة ${n}</span>`;
  const bx = cashBoxes(S), dues = duesByCycle(), active = bx?.active || currentCycleNo(S);
  const cycNos = [...new Set(Object.keys(dues).map(Number).map((n) => (n === 0 ? active : n)))].sort((x, y) => x - y);
  const sum = (n) => round((dues[n] || 0) + (n === active ? dues[0] || 0 : 0));
  const totals = `<div class="totals-row">${cycNos.map((n) => stat("مستحقات الدورة " + n, m(sum(n)), n === bx?.settling ? "عم تتسكّر" : n === active ? "الشغل الحالي" + (dues[0] ? " · منها " + m(dues[0]) + " قديمة" : "") : "")).join("")}${stat("المجموع", m(round(cycNos.reduce((t, n) => t + sum(n), 0))), "كل اللي عالزباين")}</div>`;
  return (
    totals +
    toolbar("إضافة عميل", "customer") +
    table(
      ["العميل", "عليه", "الدورة", "رصيد لصالحه", ""],
      list.map(({ c, b }) => {
        const owes = b.due > 0.005;
        return `<tr class="${owes ? "" : "muted-row"}"><td><div class="identity"><span class="avatar">${esc(c.data.name?.[0])}</span><div><b>${esc(c.data.name)}</b><br><small>${esc(c.data.phone || "بدون رقم")}</small></div></div></td><td class="amount ${owes ? "negative" : ""}">${owes ? m(b.due) : "—"}</td><td>${owes ? customerCycles(c.id).map(cyc).join(" ") : ""}</td><td class="amount">${b.credit > 0.005 ? m(b.credit) : "—"}</td><td>${btn("كشف العميل", "customer", `data-id="${c.id}"`, "small")}</td></tr>`;
      }),
    )
  );
}
function salesCustomers() {
  return (
    toolbar("إضافة عميل", "customer") +
    `<div class="sales-contact-grid">${
      filtered(records("customer"))
        .map((c) => {
          const d = c.data,
            links = [
              d.phone ? `<a href="tel:${esc(d.phone)}">اتصال</a>` : "",
              d.instagram
                ? `<a href="${socialURL(d.instagram)}" target="_blank" rel="noopener">Instagram</a>`
                : "",
              d.facebook
                ? `<a href="${socialURL(d.facebook, "facebook")}" target="_blank" rel="noopener">Facebook</a>`
                : "",
              mapURL(d)
                ? `<a href="${mapURL(d)}" target="_blank" rel="noopener">الموقع على الخريطة</a>`
                : "",
            ].filter(Boolean);
          return `<article class="card sales-contact"><div class="section-title"><div class="identity"><span class="avatar">${esc(d.name?.[0] || "ع")}</span><div><h3>${esc(d.name)}</h3><small>${esc(d.profession || "المهنة غير محددة")}</small></div></div>${badge(d.status)}</div><div class="sales-contact-phone">${esc(d.phone || "لا يوجد رقم موبايل")}</div><div class="lead-links">${links.join("") || "<small>لا توجد روابط محفوظة</small>"}</div><p>${esc(d.note || "")}</p><div class="actions">${btn("تعديل الداتا", "record", `data-kind="customer" data-id="${c.id}"`, "small")}${btn("موعد جديد", "record", `data-kind="appointment" data-customer="${c.id}"`, "small")}${btn("عقد جديد", "record", `data-kind="contract" data-customer="${c.id}"`, "small")}</div></article>`;
        })
        .join("") || empty("لا توجد داتا عملاء بعد")
    }</div>`
  );
}
function salesContracts() {
  return `<div class="toolbar"><p class="muted">العقد يُرسل للإدارة للمراجعة، والمبلغ المكتوب لا يدخل الصندوق تلقائياً.</p>${btn("+ عقد جديد", "record", 'data-kind="contract"', "primary")}</div>${table(
    ["العميل", "الخدمة", "القيمة", "الدفعة المذكورة", "الحالة", ""],
    filtered(records("contract")).filter((c) => !c.data.merged_into).map(
      (q) =>
        `<tr><td><b>${esc(name(q.data.customer_id))}</b></td><td>${esc(q.data.service_name || q.data.name)}</td><td class="amount">${m(q.data.price)}</td><td class="amount">${m(q.data.declared_payment || 0)}</td><td>${badge(q.data.status)}</td><td><div class="actions">${btn("معاينة", "contract-preview", `data-id="${q.id}"`, "small")}${!["active", "closed"].includes(q.data.status) ? btn("تعديل", "record", `data-kind="contract" data-id="${q.id}"`, "small") : ""}</div></td></tr>`,
    ),
  )}`;
}
function customerDetail() {
  const c = get(selected),
    b = customerBalance(S, selected, month),
    l = ledger(S, month),
    list = l.lines.filter(
      (x) =>
        x.party_id === selected &&
        ["receivable", "customer_credit"].includes(x.account),
    ),
    history = c?.data.opening_history || [];
  return `<div class="toolbar">${btn("رجوع للعملاء", "back-customers")}${write() ? btn("تعديل العميل", "record", `data-kind="customer" data-id="${selected}"`) : ""}</div><div class="grid">${stat("عليه دفع", m(b.due), "رصيد معتمد بعد التسويات")}${stat("له رصيد مالي", m(b.credit), "دفعات غير مخصصة")}${b.reserved ? stat("محجوز لإعلانات نشطة", m(b.reserved), "ميزانية مخططة + أجور التمويل") + stat("الرصيد المتاح", m(b.available), b.available < 0 ? "الحجز أكبر من الرصيد المقدم" : "بعد الحجز") : ""}${stat("التزامات خدمات متبقية", m(b.deferred), "قيمة مثبتة مالياً")}${stat("أموال حملاته المتبقية", m(b.ad), "ميزانية منصات للغير")}</div><div class="actions" style="margin:20px 0">${write() ? action("receipt", null, "party", selected) + action("allocate_credit", null, "party", selected) + btn("عقد / باقة جديدة", "record", `data-kind="contract" data-customer="${selected}"`) : ""}${btn("طباعة الكشف", "print")}</div>${history.length ? `<section class="card"><div class="section-title"><h2>البيانات المرحلة والمعتمدة</h2><small>حتى 13 تشرين الأول</small></div>${history.map((x) => `<div class="row"><span>${esc(x)}</span></div>`).join("")}</section>` : ""}<div class="section-title"><h2>الفواتير والدفعات</h2><small>${esc(c?.data.note || "")}</small></div>${table(
    ["التاريخ", "الوصف", "الحساب", "مدين", "دائن"],
    list.map(
      (x) =>
        `<tr><td>${esc(x.date)}</td><td>${esc(x.note)}</td><td>${esc(S.accounts.find((a) => a.code === x.account)?.name)}</td><td>${m(x.debit)}</td><td>${m(x.credit)}</td></tr>`,
    ),
  )}<div class="section-title" style="margin-top:25px"><h2>عقود العميل</h2></div>${contractCards(records("contract").filter((x) => x.data.customer_id === selected))}${fundingPanel(selected,true)}`;
}
function contractCards(list) {
  return `<div class="entity-grid">${
    list
      .filter((c) => !c.data.merged_into)
      .map((c) => {
        const l = ledger(S, month),
          locked = c.data.migrated,
          monthly =
            c.data.type === "retainer" && c.data.monthly_recurring
              ? monthlyRetainerProgress(c, month)
              : null,
          pr = monthly ? [] : contractProgress(S, c),
          dates = monthly
            ? monthly.start + " ← " + monthly.end
            : esc(c.data.start_date) + " ← " + esc(c.data.end_date);
        return `<article class="card"><div class="section-title"><div><h3>${esc(c.data.name)}</h3><small>${esc(name(c.data.customer_id))}</small></div>${badge(c.data.status)}</div><small>${dates}${c.data.date_pending ? " · التاريخ بحاجة تأكيد" : ""}</small><b class="amount" style="font-size:23px">${m(c.data.price)}</b>${monthly ? `<div><small>عداد إيراد الشهر · ${m(monthly.earned)} / ${m(monthly.goal)}</small><div class="progress"><i style="width:${monthly.percent}%"></i></div><div class="hint">يزيد حسب أيام الشهر، يصل ${m(monthly.goal)} في نهايته، ثم يبدأ عداد الشهر الجديد تلقائياً.</div></div>` : pr.map((i) => `<div><small>${names[i.service]} · ${i.done} / ${i.qty}</small><div class="progress"><i style="width:${Math.min(100, (i.done / i.qty) * 100)}%"></i></div></div>`).join("")}${c.data.allocation_pending ? `<div class="hint">توزيع سعر الباقة على أنواع التسليم بانتظار الاعتماد؛ العدّ تشغيلي ولا يثبت إيراداً تلقائياً.</div>` : ""}<div class="money-grid"><div><small>المطلوب</small><b>${m(l.balance("receivable", null, c.id))}</b></div><div><small>غير منفذ مالياً</small><b>${m(-l.balance("deferred", null, c.id))}</b></div><div><small>نوع الاتفاق</small><b style="font-size:12px">${names[c.data.type] || "خدمات"}</b></div></div><div class="actions">${btn("طباعة كعقد / عرض", "doc-quote", `data-id="${c.id}"`, "small")}${write() ? (!locked ? action("invoice", "فوترة", "contract", c.id) + action(c.data.type === "retainer" ? "time_accrual" : "recognize", c.data.type === "retainer" ? "إيراد الفترة" : "تسليم", "contract", c.id) : "") + (!locked ? action("credit_note", "تخفيض", "contract", c.id) : "") + btn("تعديل", "record", `data-kind="contract" data-id="${c.id}"`, "small") : ""}</div></article>`;
      })
      .join("") || empty("لا توجد عقود بعد")
  }</div>`;
}
function contracts() {
  return (
    `<div class="notice">الباقة لها فترة محددة. التسليم المتأخر يبقى على عقده الأصلي مع سبب موثق، والتجديد يفتح عقداً جديداً دون تداخل.</div>` +
    `<div class="actions" style="margin-bottom:14px">${btn("+ عرض سعر / عقد للطباعة", "doc-quote", "", "primary")}</div>` +
    toolbar("عقد / باقة", "contract") +
    contractCards(filtered(records("contract")))
  );
}
function production() {
  const tasks = filtered(records("task"));
  return `${S.role === "staff" ? `<div class="summary-strip"><div><small>مستحقك المتبقي</small><b>${money(S.own_wages?.owed || 0)}</b></div><div><small>سلفة متبقية</small><b>${money(S.own_wages?.advance || 0)}</b></div></div>` : ""}<div class="toolbar"><p class="muted">مهمة لكل منفذ · الخدمة النهائية تُسلَّم مرة واحدة على العقد</p>${write() ? btn("+ إسناد مهمة", "record", 'data-kind="task"', "primary") : ""}</div><div class="entity-grid">${tasks.map((t) => `<article class="card"><div class="section-title"><h3>${esc(t.data.name || t.data.title)}</h3>${badge(t.data.status)}</div><small>${esc(name(t.data.employee_id))} · ${names[t.data.service] || "مهمة"} · ${esc(t.data.due_date || "")}</small><p>${esc(t.data.note || "")}</p>${t.data.url ? `<a href="${safeURL(t.data.url)}" target="_blank" rel="noopener">↗ ملف التسليم</a>` : ""}${finance() ? `<b>${m(t.data.pay)} أجر المهمة</b>` : ""}<div class="actions">${(write() || S.role === "staff") && t.data.status !== "approved" ? btn("تحديث التسليم", "record", `data-kind="task" data-id="${t.id}"`, "small") : ""}${write() && t.data.status !== "approved" && Number(t.data.pay) > 0 ? action("task_approve", "اعتماد الأجر", "reference", t.id) : ""}</div></article>`).join("") || empty("ما في مهام مسندة حالياً")}</div>`;
}
function cash() {
  const l = ledger(S, month),
    quick = [
      ["transport_cost", "مواصلات"],
      ["hospitality_cost", "قهوة وضيافة"],
      ["outsourced_service_cost", "مقدم خدمة خارجي"],
      ["production_cost", "إنتاج / وجه"],
      ["operating_cost", "تشغيل / اشتراك"],
    ];
  return `<div class="grid">${stat("صندوق الدولار", m(l.usd), "رصيد فعلي بالدولار")}${stat("بنك الشركة", m(l.balance("bank_usd")), "حساب منفصل")}${stat("احتياطي افتتاح الشراكة", m(l.balance("partnership_reserve_cash")), "خارج النقد التشغيلي")}${stat("صندوق السوري", privateMoney ? "••••" : money(l.syp, "SYP"), "رصيد فعلي بالليرة")}${stat("داخل الفترة", m(l.cashIn), "يشمل المساهمات والتحويلات؛ ليس الإيراد")}${stat("خارج الفترة", m(l.cashOut), "يشمل شراء الأصول؛ ليس المصروف فقط")}</div>${write() ? `<section class="card" style="margin-top:22px"><div class="section-title"><div><h2>مصروف سريع</h2><small>اختَر النوع وأدخل المبلغ والدافع؛ اسم مقدم الخدمة لا يضيفه للفريق.</small></div></div><div class="actions" style="margin-top:15px">${quick.map(([code, label]) => btn(label, "quick-expense", `data-category="${code}" data-label="${label}"`, "small")).join("")}</div></section>` : ""}<div class="toolbar" style="margin-top:22px"><p class="muted">كل عملية بوثيقتها وتاريخها وعملتها.</p>${write() ? btn("+ تسجيل عملية", "choose-post", "", "primary") : ""}</div><div class="two"><section class="card"><h2>الالتزامات</h2>${["wages_due", "supplier_due", "funder_due", "partner_due", "ad_funds", "customer_credit", "distribution_due"].map((a) => `<div class="row"><span>${esc(S.accounts.find((x) => x.code === a)?.name)}</span><b>${m(-l.balance(a))}</b></div>`).join("")}</section><section class="card"><h2>إجراءات واضحة</h2><div class="actions" style="margin-top:20px">${write() ? ["receipt", "expense", "salary_payment", "fx_transfer", "contribution", "draw"].map((op) => action(op)).join("") : ""}</div><p class="security-note" style="margin-top:25px">الأرصدة تتغير فقط بعد تأكيد الخادم. تحويل العملة له طرفان، وأموال الحملات والمساهمات ليست مبيعات.</p></section></div>`;
}
function financeRows(code) {
  const l = ledger(S, month);
  return l.lines.filter((x) => x.account === code).slice().reverse();
}
function accountHistory(code) {
  return table(["التاريخ", "الحركة", "مدين", "دائن"], financeRows(code).map((x) =>
    `<tr><td>${esc(x.date)}</td><td>${esc(x.note || "—")}</td><td>${m(x.debit)}</td><td>${m(x.credit)}</td></tr>`
  ));
}
function companyBank() {
  const l = ledger(S, month);
  return `<div class="notice">حساب البنك ملك للشركة. أي إيداع جديد يُصنّف بحسب مصدره: نقد الشركة عبر أيهم أو أموال أيهم الخاصة. التسوية شهرية ولا تُسجّل الإيداعات تلقائياً كإيراد.</div>
  <div class="grid">${stat("رصيد البنك الحالي", m(l.balance("bank_usd")), "يشمل الحركات المثبتة")}
  ${stat("الرصيد قبل إعلان رواء", m(125), "افتتاح الحساب — 27 أكتوبر")}
  ${stat("خصم إعلان رواء", m(8), "رصيد 117$ بعد الإعلان")}
  ${stat("مصاريف لاحقة مقدّرة", m(42.78), "80 درهماً اشتراك + 21$ تمويل مصطفى")}</div>
  <section class="card" style="margin-top:22px"><h2>حركات الحساب البنكي</h2>${accountHistory("bank_usd")}
  <p class="security-note">خصم مصطفى 21$ واشتراك ChatGPT 21.78$ تقديريان، ويجب مطابقتهما مع كشف البنك.</p></section>`;
}
function partnershipReserve() {
  const l = ledger(S, month);
  const ayham = records("partner").find((x) => x.data.name?.includes("أيهم"));
  const data = ayham?.data || {};
  return `<div class="notice">صندوق افتتاح الشراكة نقد مستقل محفوظ عند محمد ديب، مخصص للطوارئ والرواتب عند الحاجة، ولا يدخل في صندوق تشغيل الشركة النقدي.</div>
  <div class="grid">${stat("نقد احتياطي للشراكة", m(l.balance("partnership_reserve_cash")), "خارج صندوق التشغيل")}
  ${stat("معدات الشركة", m(l.balance("equipment")), "أصول مملوكة للشركة")}
  ${stat("مساهمة أيهم المقيدة", m(-l.balance("capital", ayham?.id)), "من أصل 4,000$")}
  ${stat("المتبقي على أيهم", m(data.remaining_contribution ?? 0), Number(data.remaining_contribution || 0) ? "لم يُقبض بعد" : "مساهمة الشراكة مكتملة")}</div>
  <div class="two" style="margin-top:22px"><section class="card"><h2>توزيع الافتتاح</h2>
  <div class="row"><span>معدات جديدة</span><b>${m(3200)}</b></div>
  <div class="row"><span>رصيد البنك قبل إعلان رواء</span><b>${m(125)}</b></div>
  <div class="row"><span>احتياطي نقدي محفوظ</span><b>${m(l.balance("partnership_reserve_cash"))}</b></div>
  <div class="row"><span>التزام باقٍ</span><b>${m(data.remaining_contribution ?? 0)}</b></div>
  <p class="security-note">إجمالي مساهمة الشراكة المتفق عليها 4,000$. المتبقي لا يتحول إلى نقد قبل قبضه.</p></section>
  <section class="card"><h2>حركات صندوق الاحتياطي</h2>${accountHistory("partnership_reserve_cash")}</section></div>`;
}
function personalAccount() {
  if (!owner()) return '<div class="notice">هذا الحساب متاح لمالك الشركة فقط.</div>';
  const l = ledger(S, month);
  const me = records("partner").find((x) => x.data.name?.includes("محمد"));
  const meId = me?.id;
  const drawings = l.balance("drawings", meId);
  const advances = l.balance("owner_advance", meId);
  const reimbursementDue = -l.balance("partner_due", meId);
  const ayham = records("partner").find((x) => x.data.name?.includes("أيهم"))?.data || {};
  const rentReceived = Number(ayham.rent_personal_paid || 0);
  const pendingReturn = Number(ayham.overpayment_pending_return || 0);
  return `<div class="notice"><b>خاص بمحمد ديب فقط.</b> هذا القسم لا يُعرض للشريك أو المحاسب أو الموظفين، وتُحجب تفاصيله من بياناتهم عبر الخادم. السحب النهائي منفصل عن السلف القابلة للتسوية.</div>
  <div class="grid">${stat("سحب شخصي نهائي", m(drawings), "200$ محوّلة لحسابك")}
  ${stat("سلف شخصية", m(advances), "سلف مصروف شخصي — راجع حركات الحساب")}
  ${stat("مصاريف دفعتها للشركة من جيبك", m(reimbursementDue), "مستحقة إلك من الشركة — منها 50$ راتب فؤاد")}
  ${stat("الإجمالي المستلم من الصندوق", m(drawings + advances), "ليس مصروفاً تشغيلياً")}
  ${stat("إيجار مقبوض من أيهم", m(rentReceived), "دُفع شخصياً خارج صندوق الشركة")}${stat("إيجار غير مقبوض", m(ayham.rent_personal_due ?? 0), "المتبقي عليك تحصيله")}${stat("مبلغ بانتظار الإرجاع لأيهم", m(pendingReturn), "زيادة ليست ملكك ولا للشركة")}</div>
  <section class="card" style="margin-top:22px"><h2>السحب الشخصي النهائي</h2>${accountHistory("drawings")}</section>
  <section class="card" style="margin-top:22px"><h2>السلف الشخصية</h2>${accountHistory("owner_advance")}</section>
  <section class="card" style="margin-top:22px"><h2>مستحقاتك المدفوعة نيابة عن الشركة</h2>${accountHistory("partner_due")}</section>`;
}
function payroll() {
  return (
    `<div class="notice">أجر العمل يخص شهره، والدفع من1 إلى5 يسدد المستحق دون تسجيل تكلفة ثانية. السلفة مستقلة وتُطبَّق على الأجر.</div>` +
    toolbar("عضو فريق", "employee") +
    table(
      ["الموظف", "الاتفاق", "مستحق متراكم", "سلفة متبقية", ""],
      filtered(records("employee").filter((e) => e.data.status === "active" && (!e.data.end_date || e.data.end_date >= today()))).map((e) => {
        const b = employeeBalance(S, e.id, month),
          sales = (S.sales_summary || []).find(
            (x) => x.employee_id === e.id && x.month === month,
          );
        return `<tr><td><b>${esc(e.data.name)}</b><br><small>${esc(e.data.role)}</small>${sales ? `<br><small>تارغت ${m(sales.target)} · مبيعات ${m(sales.signed_sales)}</small>` : ""}</td><td>${names[e.data.pay_type] || e.data.pay_type}<br><small>${m(e.data.rate)}${sales ? ` + ${sales.commission_pct}% عمولة` : ""}</small></td><td>${m(b.owed)}${sales ? `<br><small>عمولة محسوبة ${m(sales.commission_expected)}</small>` : ""}</td><td>${m(b.advance)}</td><td><div class="actions">${write() ? action("salary_accrual", "إثبات الشهر", "party", e.id) + action("salary_payment", "دفع", "party", e.id) + action("advance", "سلفة", "party", e.id) + action("advance_apply", "حسم سلفة", "party", e.id) + (sales ? btn("اعتماد عمولة الشهر", "accrue-commission", `data-employee="${e.id}"`, "small") : "") + btn("تعديل", "record", `data-kind="employee" data-id="${e.id}"`, "small") : ""}</div></td></tr>`;
      }),
    )
  );
}
function sales() {
  const metrics = (S.sales_summary || []).find(
      (x) => x.month === month && (S.role !== "sales" || x.employee_id === S.person_id),
    ) || {},
    target = Number(metrics.target || 0),
    signed = Number(metrics.signed_sales || 0),
    pct = target > 0 ? Math.min(100, round((signed / target) * 100)) : 0;
  return `<div class="sales-hero"><div><small>راتب هذا الشهر</small><b>${m(metrics.salary || 0)}</b></div><div><small>نسبة المبيعات</small><b>${esc(metrics.commission_pct ?? 10)}%</b></div><div><small>عمولة على المقبوض</small><b>${m(metrics.commission_expected || 0)}</b></div><div class="target-card"><small>التارغت · ${m(signed)} من ${m(target)}</small><b>${pct}%</b><div class="progress"><i style="width:${pct}%"></i></div></div></div><div class="notice"><b>قاعدة العمولة:</b> تُحسب على مبالغ الخدمات المقبوضة والمربوطة بعقدك، ولا تشمل ميزانية تمويل الإعلانات. كتابة دفعة أولى في العقد لا تغيّر الصندوق حتى يعتمدها الحساب المالي.</div><div class="toolbar"><p class="muted">داتا العملاء، المتابعة، المواعيد، والعقود الموقعة بمكان واحد.</p>${canSell() ? btn("+ عميل محتمل", "record", 'data-kind="lead"', "primary") : ""}</div><div class="kanban">${[
    ["new", "جديدة"],
    ["meeting", "موعد ومتابعة"],
    ["proposal", "عروض وتفاوض"],
    ["won", "اتفاقات ناجحة"],
  ]
    .map(
      ([s, t]) =>
        `<section class="kanban-column"><h3>${t}<span>${records("lead").filter((x) => x.data.status === s).length}</span></h3>${
          records("lead")
            .filter((x) => x.data.status === s)
            .map(
              (x) =>
                `<div class="card"><div class="lead-source">${esc(x.data.profession || x.data.source || "استقطاب مباشر")}</div><h3>${esc(x.data.name)}</h3><small>${esc(x.data.phone || "")}</small><div class="lead-links">${mapURL(x.data) ? `<a href="${mapURL(x.data)}" target="_blank" rel="noopener">● الموقع</a>` : ""}${x.data.instagram ? `<a href="${socialURL(x.data.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ""}${x.data.facebook ? `<a href="${socialURL(x.data.facebook, "facebook")}" target="_blank" rel="noopener">Facebook</a>` : ""}</div><p style="margin:10px 0">${esc(x.data.next_action || "حدد خطوة المتابعة")}</p><small>${esc(x.data.follow_date || "")}</small>${canSell() ? `<div class="actions" style="margin-top:12px">${btn("تعديل الداتا", "record", `data-kind="lead" data-id="${x.id}"`, "small")}${btn("موعد", "record", `data-kind="appointment" data-customer="${x.id}"`, "small")}${btn("تحويل لعميل وعقد", "convert-lead", `data-id="${x.id}"`, "small")}</div>` : ""}</div>`,
            )
            .join("") || "<small>لا توجد فرص بهذه المرحلة</small>"
        }</section>`,
    )
    .join(
      "",
    )}</div><div class="section-title" style="margin-top:25px"><h2>عقود المبيعات</h2>${canSell() ? btn("+ عقد جديد", "record", 'data-kind="contract"', "small") : ""}</div>${table(
    ["العميل", "الخدمة", "القيمة", "الدفعة المصرح بها", "الحالة", ""],
    records("contract").filter((c) => !c.data.merged_into).map((q) =>
      `<tr><td>${esc(name(q.data.customer_id))}</td><td>${esc(q.data.service_name || q.data.name)}</td><td>${m(q.data.price)}</td><td>${m(q.data.declared_payment || 0)}</td><td>${badge(q.data.status)}</td><td><div class="actions">${btn("معاينة", "contract-preview", `data-id="${q.id}"`, "small")}${canSell() && !["active", "closed"].includes(q.data.status) ? btn("تعديل", "record", `data-kind="contract" data-id="${q.id}"`, "small") : ""}</div></td></tr>`,
    ),
  )}`;
}
/* ===== Appointments (owner page + secretary via the sales portal) ===== */
const APPT_TYPES = { meeting: { label: "لقاء زبون", icon: "🤝" }, shoot: { label: "تصوير", icon: "🎬" }, delivery: { label: "تسليم فيديوهات", icon: "📦" }, publish: { label: "نشر", icon: "📣" } };
const PUSH_API = "https://studio-ledger-mcp.reahwy66.workers.dev";
let apptFilter = "all";
const ownerUserId = () => (S.members || []).find((u) => u.role === "owner")?.user_id || records("config").find((r) => r.data.key === "notify")?.data.owner_user_id || (S.role === "owner" ? S.user_id : null);
async function scheduleAppointmentPush(id, d, isNew) {
  try {
    const at = new Date(`${d.date}T${d.time || "12:00"}:00+03:00`), now = Date.now(), uidOwner = ownerUserId();
    const type = APPT_TYPES[d.type]?.label || "موعد", who = name(d.customer_id), title = `${APPT_TYPES[d.type]?.icon || "📅"} ${type}${who !== "—" ? " · " + who : ""}`;
    const rows = [];
    const row = (key, dueAt, body) => rows.push({ id: `scheduled_v2appt_${id}_${key}`, data: { type: "scheduled_push", status: "pending", title, body, dueAt: new Date(dueAt).toISOString(), url: "/dashboard-v2/?view=appointments", tag: `v2appt-${id}-${key}`, userId: uidOwner, v2AppointmentId: id, createdAt: new Date().toISOString() }, updated_at: new Date().toISOString() });
    if (isNew && S.role !== "owner") row("new", now + 5000, `موعد جديد من ${S.name}: ${d.date} الساعة ${d.time}`);
    if (d.status === "active" && at.getTime() - 3600e3 > now) row("1h", at.getTime() - 3600e3, `بعد ساعة: ${d.name || type} الساعة ${d.time}`);
    if (d.status === "active" && at.getTime() > now) row("now", at.getTime(), `هلّق: ${d.name || type}`);
    // cancel old reminders of this appointment, then save the fresh ones
    for (const k of ["1h", "now"]) await sb.from("notifications").update({ data: { type: "scheduled_push", status: "cancelled", v2AppointmentId: id }, updated_at: new Date().toISOString() }).eq("id", `scheduled_v2appt_${id}_${k}`);
    if (rows.length) { const { error } = await sb.from("notifications").upsert(rows); if (error) throw error; }
  } catch (e) { toast("انحفظ الموعد بس الإشعار ما انسجّل: " + e.message, true); }
}
// Android app (Flutter shell) hands us its FCM token; save it for the logged-in user.
const inApp = () => typeof window.RiwaaApp !== "undefined";
let fcmSaved = "";
async function registerAppToken(t = window.__RIWAA_FCM__) {
  if (!t || !sb || !S?.user_id || fcmSaved === t + S.user_id) return;
  const now = new Date().toISOString();
  const { error } = await sb.from("notifications").upsert({ id: "fcm_" + t.slice(-40).replace(/[^A-Za-z0-9_-]/g, ""), data: { type: "fcm_token", userId: S.user_id, token: t, platform: "android", active: true, name: S.name || "", updatedAt: now }, updated_at: now });
  if (!error) { fcmSaved = t + S.user_id; localStorage.setItem("riwaa-v2-push", "1"); }
}
window.riwaaOnFcm = (t) => registerAppToken(t).catch(() => {});
async function enablePush() {
  if (inApp()) { window.RiwaaApp.postMessage("token"); await new Promise((r) => setTimeout(r, 800)); await registerAppToken(); toast("الإشعارات شغّالة على التطبيق ✓"); return; }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw Error("هالجهاز ما بيدعم الإشعارات. على أندرويد افتح الصفحة من Chrome ونزّلها كتطبيق.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") throw Error("لازم تسمح بالإشعارات من إعدادات المتصفح");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const cfg = await fetch(PUSH_API + "/push/config", { cache: "no-store" }).then((r) => r.json());
    const key = Uint8Array.from(atob(cfg.publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(cfg.publicKey.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }
  const { data } = await sb.auth.getSession();
  const r = await fetch(PUSH_API + "/push/subscribe", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + data.session.access_token }, body: JSON.stringify({ subscription: sub.toJSON(), userAgent: navigator.userAgent }) });
  if (!r.ok) throw Error("ما قدرت احفظ الجهاز للإشعارات");
  if (owner()) {
    const cfg = records("config").find((x) => x.data.key === "notify");
    if (cfg?.data.owner_user_id !== S.user_id) await rpc("rwa2_save_record", { p: { id: cfg?.id || uid(), kind: "config", version: cfg?.version || 0, data: { key: "notify", owner_user_id: S.user_id } } });
  }
  localStorage.setItem("riwaa-v2-push", "1");
  toast("تفعّلت الإشعارات على هالجهاز ✓");
}
function appointments() {
  const canSell = ["owner", "finance", "sales"].includes(S.role), t = today();
  const all = records("appointment").filter((a) => a.data.v === 2 || a.data.date >= t).filter((a) => a.data.status !== "cancelled");
  const list = all.filter((a) => apptFilter === "all" || (a.data.type || "meeting") === apptFilter).sort((a, b) => (a.data.date + a.data.time).localeCompare(b.data.date + b.data.time));
  const upcoming = list.filter((a) => a.data.date >= t && a.data.status !== "closed"), done = list.filter((a) => a.data.date < t || a.data.status === "closed").reverse().slice(0, 20);
  const dayName = (d) => d === t ? "اليوم" : new Date(d + "T12:00:00").toLocaleDateString("ar-SY", { weekday: "long", day: "numeric", month: "long" });
  const card = (a) => { const ty = APPT_TYPES[a.data.type || "meeting"]; return `<div class="appt-card ${a.data.status === "closed" ? "done" : ""}"><div class="appt-time"><b>${esc(a.data.time)}</b><small>${esc(a.data.minutes || 60)} د</small></div><div class="appt-body"><b>${ty.icon} ${esc(a.data.name)}</b><small>${ty.label}${a.data.customer_id ? " · " + esc(name(a.data.customer_id)) : ""} · مع ${esc(a.data.assignee || "محمد")}</small>${a.data.note ? `<small>${esc(a.data.note)}</small>` : ""}<small class="muted">عملها: ${esc(a.data.created_by || "محمد")}</small></div><div class="actions">${canSell ? btn("تعديل", "record", `data-kind="appointment" data-id="${a.id}"`, "small") + (a.data.status !== "closed" ? btn("✓ تم", "appt-done", `data-id="${a.id}"`, "small") : "") : ""}</div></div>`; };
  const groups = [...new Set(upcoming.map((a) => a.data.date))].map((d) => `<section class="card"><div class="section-title"><h3>${esc(dayName(d))}</h3><small>${esc(d)}</small></div>${upcoming.filter((a) => a.data.date === d).map(card).join("")}</section>`).join("");
  const counts = Object.fromEntries(Object.keys(APPT_TYPES).map((k) => [k, all.filter((a) => (a.data.type || "meeting") === k && a.data.date >= t && a.data.status !== "closed").length]));
  const tabs = [["all", "الكل"], ...Object.entries(APPT_TYPES).map(([k, v]) => [k, `${v.icon} ${v.label} (${counts[k]})`])].map(([k, l]) => `<button class="btn small ${apptFilter === k ? "primary" : ""}" data-action="appt-filter" data-type="${k}">${l}</button>`).join("");
  const pushOn = localStorage.getItem("riwaa-v2-push") === "1";
  return `<div class="welcome"><div><h2>المواعيد</h2><p>لقاءات، تصوير، تسليم ونشر · السكرتيرة بتضيف وإنت بتتابع</p></div><div class="actions">${canSell ? btn("+ موعد", "record", 'data-kind="appointment"', "primary") : ""}${btn(pushOn ? "🔔 الإشعارات شغّالة" : "🔔 فعّل الإشعارات على هالجهاز", "enable-push", "", pushOn ? "small" : "")}</div></div><div class="cycle-tabs">${tabs}</div>${groups || empty("ما في مواعيد جاية")}${done.length ? `<details class="card"><summary>مواعيد خلصت (${done.length})</summary>${done.map(card).join("")}</details>` : ""}`;
}

function fundingPanel(customerId='',compact=false){
 const filters=customerId?{customer:customerId}:fundingFilters,all=fundingRows(S),rows=fundingRows(S,filters),t=fundingSummary(rows);
 if(compact&&!rows.length)return '';
 const opt=(v,label,current)=>'<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(label)+'</option>';
 const clients=records('customer').filter(c=>c.data.service_mode==='ads_only'||all.some(r=>r.data.customer_id===c.id));
 const pages=[...new Set(all.filter(r=>!filters.customer||r.data.customer_id===filters.customer).map(r=>r.page))];
 const months=[...new Set(all.map(r=>r.date.slice(0,7)).filter(Boolean))].sort().reverse();
 const control=(key,label,values)=>'<label>'+label+'<select data-funding-filter="'+key+'">'+values.map(([v,l])=>opt(v,l,filters[key])).join('')+'</select></label>';
 const controls=compact?'':'<div class="funding-filters">'+control('customer','الزبون',[['','كل الزبائن'],...clients.map(c=>[c.id,c.data.name])])+control('page','الصفحة',[['','كل الصفحات'],...pages.map(p=>[p,p])])+control('status','الحالة',[['','كل الحالات'],...Object.entries(fundingStates).filter(([k])=>k!=='paused')])+control('platform','المنصة',[['','كل المنصات'],...['Facebook','Instagram','Meta'].map(p=>[p,p])])+control('month','شهر الإعلان',[['','كل التواريخ'],...months.map(p=>[p,p]),['unknown','تاريخ غير محدد']])+'</div>';
 const actions=r=>write()?btn('تفاصيل / تعديل','funding-edit','data-id="'+r.id+'"','small')+(!r.completed&&r.data.status!=='cancelled'?btn('انتهى التمويل','funding-complete','data-id="'+r.id+'"','small primary'):'')+(r.due>0?action('ad_payment','تسجيل قبض','campaign',r.id):''):'';
 const groups=new Map();for(const r of rows){const key=r.customer+' — '+r.page;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 const summaries=clients.filter(c=>!filters.customer||filters.customer===c.id).map(c=>{const x=fundingSummary(rows.filter(r=>r.data.customer_id===c.id));return '<article class="card"><div class="section-title"><h3>'+esc(c.data.name)+'</h3>'+'<div class="actions">'+btn('طباعة كشف الحساب','funding-print','data-customer="'+c.id+'"','small')+btn('فاتورة تمويل','doc-funding','data-customer="'+c.id+'"','small')+'</div></div><div class="money-grid"><div><small>المنتهي مع الأجور</small><b>'+m(x.total)+'</b></div><div><small>المقبوض المسجل</small><b>'+m(x.paid)+'</b></div><div><small>المتبقي المعتمد</small><b>'+m(x.due)+'</b></div></div>'+(x.reserved?(()=>{const b=customerBalance(S,c.id,month);return '<small>رصيد مقدم '+m(b.credit)+' · محجوز '+m(b.reserved)+' · متاح '+m(b.available)+'</small>';})():'')+'<small>'+x.active+' إعلان نشط · صرف ظاهر '+m(x.activeSpend)+' خارج الحساب'+(x.pendingSpend?' · مبالغ بانتظار الحالة '+m(x.pendingSpend):'')+'</small></article>';}).join('');
 const content=[...groups].map(([key,list])=>{const x=fundingSummary(list);return '<section class="card funding-page"><div class="section-title"><div><h3>'+esc(key)+'</h3><small>التمويل المنتهي '+m(x.spend)+' + الأجور '+m(x.fee)+' = '+m(x.total)+'</small></div><b>'+list.length+' إعلان</b></div>'+fundingTable(list,{actions,moneyFormat:m})+'<details><summary>مصدر البيانات وسجل التحديثات</summary>'+list.map(r=>'<div class="funding-evidence"><b>'+esc(r.data.name)+'</b><p>'+esc(r.data.note||'')+'</p><small>آخر متابعة: '+esc(r.data.observed_on||'غير محدد')+' · '+esc(r.data.source_status||r.data.status)+(r.data.views!=null?' · مشاهدات '+esc(r.data.views):'')+(r.data.reach!=null?' · وصول '+esc(r.data.reach):'')+(r.data.messages!=null?' · محادثات '+esc(r.data.messages):'')+'</small>'+(r.data.spend_history||[]).map(h=>'<small>'+esc(h.at)+' — '+m(h.spent)+' — '+esc(fundingStates[h.status]||h.status)+'</small>').join('')+'</div>').join('')+'</details></section>';}).join('');
 return '<section class="funding-workspace"><div class="section-title"><div><h2>متابعة التمويل وكشف الحساب</h2><small>كل صفحة وإعلان بحسابه · التواريخ غير المتوفرة تبقى غير محددة</small></div><div class="actions">'+(write()?btn('+ إضافة تمويل','funding-new',customerId?'data-customer="'+customerId+'"':'','primary'):'')+btn('طباعة كشف الحساب','funding-print',customerId?'data-customer="'+customerId+'"':'')+btn('فاتورة تمويل','doc-funding',customerId?'data-customer="'+customerId+'"':'')+'</div></div><div class="notice">الـ<strong>Active خارج الحساب</strong>، والـ<strong>Paused منتهي</strong>. عند اعتماد الانتهاء يُثبّت الصرف النهائي وتُضاف النسبة مرة واحدة. صرف الإعلان النشط هو لقطة متابعة، ولا يخصم من الصندوق تلقائياً.</div>'+controls+'<div class="grid funding-stats">'+stat('تمويل منتهي',m(t.spend),t.completed+' إعلانات')+stat('أجور التمويل',m(t.fee),'مضافة فوق التمويل')+stat('المتبقي المعتمد',m(t.due),'بعد الدفعات المسجلة')+stat('صرف نشط — خارج الحساب',m(t.activeSpend),t.active+' إعلانات نشطة')+'</div>'+(compact?'':'<div class="entity-grid funding-clients">'+summaries+'</div>')+(content||empty('لا توجد إعلانات مطابقة'))+'<p class="muted">إجماليات التمويل حسب المرشحات أعلاه، وتعرض كل التواريخ افتراضياً. الدفعات تُسجّل فقط بعد تأكيد الاستلام الفعلي.</p><div class="actions">'+btn('طباعة كشف الحساب / حفظ PDF','funding-print',customerId?'data-customer="'+customerId+'"':'','primary')+'</div></section>';
}
function fundingForm(id='',preset={}){
 const rec=get(id),d={status:'active',fee_pct:25,platform:'Facebook',...rec?.data,...preset},rid=id||uid();
 const fields=select('customer_id','الزبون',[['','اختر الزبون'],...opts('customer')],d.customer_id||'')+input('name','وصف الإعلان',d.name||'','text',true)+input('page_name','اسم الصفحة',d.page_name||'','text',false,'list="funding-page-names"')+input('page_reference','مرجع الصفحة عند غياب الاسم',d.page_reference||'')+select('platform','المنصة',[['Facebook','Facebook'],['Instagram','Instagram'],['Meta','Meta']],d.platform)+select('status','حالة التمويل',Object.entries(fundingStates).filter(([k])=>k!=='paused'),d.status)+input('ad_date','تاريخ الإعلان الظاهر / البداية',d.ad_date||'','date')+input('end_date','تاريخ الانتهاء — إذا كان معروفاً',d.end_date||'','date')+input('observed_spend','الصرف الظاهر / النهائي بالدولار',d.observed_spend??0,'number',true)+input('fee_pct','أجور التمويل % فوق المبلغ',d.fee_pct,'number',true,'max="100"')+input('planned_budget','الميزانية المخططة بالدولار (للحجز)',d.planned_budget??'','number')+select('reserve_credit','الحجز من الرصيد المقدم',[['','بدون حجز'],['1','محجوز — يُخصم من الرصيد المقدم']],d.reserve_credit?'1':'')+input('observed_on','تاريخ متابعة الصرف',d.observed_on||today(),'date',true)+input('billing_date','تاريخ تسجيل الحساب عند الانتهاء',d.billing_date||today(),'date',true)+(rec?'':cycleSelect(get(d.customer_id)?.data.profit_cycle))+'<label class="full">ملاحظات المصدر<textarea name="note">'+esc(d.note||'')+'</textarea></label><div class="hint full" id="funding-preview"></div>';
 showModal('إضافة / تحديث التمويل','<datalist id="funding-page-names">'+records('customer').filter(c=>!d.customer_id||c.id===d.customer_id).flatMap(c=>c.data.ad_pages||[]).map(p=>'<option value="'+esc(p)+'"></option>').join('')+'</datalist><div class="form-grid">'+fields+'</div><div class="hint">اختيار «منتهي» وحفظه يعتمد الإنفاق النهائي والأجور في ذمة الزبون مرة واحدة. لا يسجّل قبضاً أو دفعاً من البنك. بعد الاعتماد تُحمى المبالغ من التعديل؛ التصحيح المالي يتم بقيد عكسي.</div>',async v=>{if(!v.customer_id)throw Error('اختر الزبون');const data={...d,...v,observed_spend:Number(v.observed_spend),fee_pct:Number(v.fee_pct),planned_budget:Number(v.planned_budget||0),reserve_credit:v.reserve_credit==='1',managed_funding:true};if('profit_cycle' in v)data.profit_cycle=Number(v.profit_cycle)||currentCycleNo(S);if(data.reserve_credit&&data.status==='active'&&!(data.planned_budget>0))throw Error('حدد الميزانية المخططة للحجز');await mutate(()=>rpc('rwa2_save_funding_campaign',{p:{id:rid,version:rec?.version||0,data}}));},d.status==='closed'?'حفظ واعتماد الحساب':'حفظ التمويل');
 const preview=()=>{const v=Object.fromEntries(new FormData(modal.querySelector('form'))),a={...fundingAmounts(v),reserve:v.reserve_credit==='1',reserved:fundingReserve({...v,managed_funding:true,reserve_credit:v.reserve_credit==='1'})},b=v.customer_id?customerBalance(S,v.customer_id,month):null,other=b?round(b.reserved-(rec&&rec.data.customer_id===v.customer_id?fundingReserve(rec.data):0)):0,free=b?round(b.credit-other):0;let t=a.completed?'تمويل '+money(a.spent)+' + أجور '+money(a.fee)+' = إجمالي '+money(a.total):'صرف ظاهر '+money(a.spent)+' — خارج المبلغ المستحق حتى انتهاء التمويل';if(b&&a.reserve){if(a.completed)t+=' · يُسدد من الرصيد المقدم '+money(Math.max(0,Math.min(a.total,free)))+(a.total>free?' والباقي '+money(round(a.total-Math.max(0,free)))+' عليه':'')+' ويُفك الحجز';else t+=' · رصيد مقدم '+money(b.credit)+' · محجوز '+money(round(other+a.reserved))+' · متاح '+money(round(free-a.reserved))+(a.reserved>free?' (الحجز أكبر من الرصيد)':'');}modal.querySelector('#funding-preview').textContent=t;};
 modal.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',preview));
 modal.querySelector('[name=customer_id]').addEventListener('change',e=>{modal.querySelector('#funding-page-names').innerHTML=(get(e.target.value)?.data.ad_pages||[]).map(p=>'<option value="'+esc(p)+'"></option>').join('');if(!rec){modal.querySelector('[name=fee_pct]').value=get(e.target.value)?.data.ad_fee_pct??25;preview();}});preview();
}
async function printFunding(customerId=''){
 const filters={...fundingFilters,...(customerId?{customer:customerId}:{})},rows=fundingRows(S,filters);
 if(!rows.length){toast('لا توجد إعلانات ضمن الفلترة الحالية',true);return;}
 const customer=filters.customer?name(filters.customer):'كل العملاء',filtersLabel=[filters.month||'كل التواريخ',filters.page||'كل الصفحات',fundingStates[filters.status]||'كل الحالات',filters.platform||'كل المنصات'].join(' · ');
 const frame=document.createElement('iframe');frame.className='funding-print-frame';frame.title='كشف حساب التمويل';document.body.append(frame);
 frame.contentDocument.open();frame.contentDocument.write(fundingStatement(rows,{customer,filtersLabel,asOf:today()}));frame.contentDocument.close();
 await Promise.all([...frame.contentDocument.images].map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=img.onerror=resolve;setTimeout(resolve,2000);})));
 frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);
}

async function printDocument(html,title='مستند رواء'){
 const frame=document.createElement('iframe');frame.className='funding-print-frame';frame.title=title;document.body.append(frame);
 frame.contentDocument.open();frame.contentDocument.write(html);frame.contentDocument.close();
 await Promise.all([...frame.contentDocument.images].map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=img.onerror=resolve;setTimeout(resolve,2500);})));
 try{await Promise.race([frame.contentDocument.fonts.ready,new Promise(r=>setTimeout(r,2500))]);}catch{}
 frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);
}
const docPrefs={get(){try{return JSON.parse(localStorage.getItem('riwaa-doc-prefs')||'{}');}catch{return {};}},set(v){try{localStorage.setItem('riwaa-doc-prefs',JSON.stringify({...docPrefs.get(),...v}));}catch{}}};
function quoteForm(contractId=''){
 const c=get(contractId),d=c?.data||{},prefs=docPrefs.get();
 const items=c?((d.items||[]).length?(d.items||[]).map(i=>({title:(names[i.service]||i.service)+(Number(i.qty)>1?' × '+i.qty:''),desc:'',price:round(Number(i.qty||1)*Number(i.rate||0))})):[{title:d.service_name||d.name||'',desc:'',price:d.price||0}]):[{title:'',desc:'',price:''}];
 const customers=records('customer').filter(x=>!['cancelled'].includes(x.data.status));
 const row=(i={})=>'<div class="doc-item"><input data-f="title" placeholder="اسم الخدمة" value="'+esc(i.title||'')+'"><input data-f="price" type="number" step="0.01" min="0" placeholder="السعر $" value="'+esc(i.price??'')+'"><button type="button" class="btn small" data-remove-item aria-label="حذف البند">×</button><textarea data-f="desc" placeholder="وصف مختصر (اختياري)">'+esc(i.desc||'')+'</textarea></div>';
 const body='<datalist id="doc-clients">'+customers.map(x=>'<option value="'+esc(x.data.name)+'"></option>').join('')+'</datalist><div class="form-grid">'+select('kind','نوع المستند',[['quote','عرض سعر'],['contract','عقد خدمات (مع الدفع والتوقيع)']],c?'contract':(prefs.kind||'quote'))+input('client','اسم العميل',c?name(d.customer_id):'','text',true,'list="doc-clients"')+input('client_en','اسم العميل بالإنجليزي (اختياري)','')+input('title','عنوان المستند',d.service_name||d.name||'','text',false,'placeholder="مثال: عقد خدمات صناعة المحتوى وإدارة الصفحة"')+input('subtitle','سطر تعريفي (اختياري)','')+input('number','رقم المستند (اختياري)','')+input('date','تاريخ الإصدار',today(),'date',true)+input('start','بداية التنفيذ',d.start_date||'','date')+input('duration','المدة',prefs.duration||'شهر واحد')+input('validity','صلاحية العرض',prefs.validity||'سبعة أيام من تاريخ الإصدار')+'</div><div><div class="section-title" style="margin:6px 0 8px"><b>البنود والأسعار</b><button type="button" class="btn small" data-add-item>+ بند</button></div><div id="doc-items">'+items.map(row).join('')+'</div><div class="hint" id="doc-total"></div></div><label>ملاحظة تحت الجدول (اختياري)<textarea name="scope_note">'+esc(prefs.scope_note||'')+'</textarea></label><label>الشروط — كل سطر بند<textarea name="terms" rows="7">'+esc((prefs.terms||DEFAULT_QUOTE_TERMS).join('\n'))+'</textarea></label><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="signatures" checked style="width:auto"> إضافة خانات التوقيع</label>';
 showModal('عرض سعر / عقد للطباعة',body,async v=>{
  const list=[...modal.querySelectorAll('.doc-item')].map(el=>({title:el.querySelector('[data-f=title]').value.trim(),desc:el.querySelector('[data-f=desc]').value.trim(),price:Number(el.querySelector('[data-f=price]').value||0)})).filter(i=>i.title||i.price);
  if(!list.length)throw Error('أضف بنداً واحداً على الأقل');
  const terms=String(v.terms||'').split('\n').map(x=>x.trim()).filter(Boolean);
  docPrefs.set({kind:v.kind,duration:v.duration,validity:v.validity,scope_note:v.scope_note,terms});
  const html=quoteDocument({...v,items:list,terms,signatures:!!v.signatures,validity:v.kind==='quote'?v.validity:''},{logo:new globalThis.URL('../dashboard/riwa-logo.png',location.href).href});
  modal.close();await printDocument(html,v.kind==='contract'?'عقد خدمات':'عرض سعر');
 },'طباعة / حفظ PDF');
 const box=modal.querySelector('#doc-items'),total=()=>{modal.querySelector('#doc-total').textContent='المجموع: '+money(quoteTotal([...box.querySelectorAll('[data-f=price]')].map(x=>({price:x.value}))));};
 modal.querySelector('[data-add-item]').onclick=()=>{box.insertAdjacentHTML('beforeend',row());total();};
 box.addEventListener('click',e=>{if(e.target.closest('[data-remove-item]')&&box.children.length>1){e.target.closest('.doc-item').remove();total();}});
 box.addEventListener('input',total);total();
}
function fundingInvoiceForm(customerId=''){
 const clients=records('customer').filter(c=>c.data.service_mode==='ads_only'||fundingRows(S).some(r=>r.data.customer_id===c.id));
 const cid=customerId||clients[0]?.id||'';
 const body=select('customer_id','الزبون',clients.map(c=>[c.id,c.data.name]),cid)+'<div class="form-grid">'+input('title','عنوان الفاتورة','فاتورة تمويل الحملات','text',true)+input('number','رقم الفاتورة (اختياري)','')+input('issue_date','تاريخ الإصدار',today(),'date',true)+input('updated_date','آخر تحديث (اختياري)','','date')+input('type','نوع الحملة','رسائل')+select('status_label','حالة الحملات بالفاتورة',[['auto','حسب الحالة'],['موقوفة','موقوفة'],['منتهية','منتهية']],'auto')+'</div><div><div class="section-title" style="margin:6px 0 8px"><b>الحملات المنتهية</b><span class="actions"><button type="button" class="btn small" data-pick="due">غير المدفوعة</button><button type="button" class="btn small" data-pick="all">الكل</button><button type="button" class="btn small" data-pick="none">لا شيء</button></span></div><div id="doc-campaigns" class="doc-campaigns"></div><div class="hint" id="doc-inv-total"></div></div><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="deduct" style="width:auto"> خصم الدفعات المسجلة على الحملات المختارة</label><label>ملاحظات أسفل الفاتورة — كل سطر ملاحظة (اتركها فارغة للنص التلقائي)<textarea name="notes"></textarea></label>';
 const selected=()=>[...modal.querySelectorAll('#doc-campaigns input:checked')].map(x=>fundingRows(S).find(r=>r.id===x.value)).filter(Boolean);
 showModal('فاتورة تمويل للطباعة',body,async v=>{
  const rows=selected();if(!rows.length)throw Error('اختر حملة منتهية واحدة على الأقل');
  const groups=new Map();for(const r of rows.slice().sort((a,b)=>a.page.localeCompare(b.page,'ar')||b.date.localeCompare(a.date))){if(!groups.has(r.page))groups.set(r.page,[]);groups.get(r.page).push({date:r.date,spent:r.spent,fee:r.fee,type:v.type||'رسائل',status:v.status_label==='auto'?(/paus/i.test(r.data.source_status||'')?'موقوفة':'منتهية'):v.status_label});}
  const pcts=[...new Set(rows.map(r=>r.pct))];
  const notes=String(v.notes||'').split('\n').map(x=>x.trim()).filter(Boolean);
  const html=fundingInvoiceDocument({title:v.title,number:v.number,issue_date:v.issue_date,updated_date:v.updated_date,customer:name(v.customer_id),fee_pct:pcts.length===1?pcts[0]:pcts.join('/'),paid:v.deduct?round(rows.reduce((s,r)=>s+r.paid,0)):0,groups:[...groups].map(([page,rows])=>({page,rows})),...(notes.length?{notes}:{})},{logo:new globalThis.URL('../dashboard/riwa-logo.png',location.href).href});
  modal.close();await printDocument(html,v.title);
 },'طباعة / حفظ PDF');
 const box=modal.querySelector('#doc-campaigns');
 const fill=()=>{const id=modal.querySelector('[name=customer_id]').value,rows=fundingRows(S,{customer:id}).filter(r=>r.completed);
  box.innerHTML=rows.length?rows.map(r=>'<label class="doc-campaign"><input type="checkbox" value="'+r.id+'" '+(r.due>0?'checked':'')+'><span><b>'+esc(r.page)+'</b> · '+esc(r.data.name)+'<small>'+esc(r.date||'تاريخ غير محدد')+' · صرف '+money(r.spent)+' + '+r.pct+'% = '+money(r.total)+(r.due>0?' · متبقي '+money(r.due):' · مدفوعة')+'</small></span></label>').join(''):empty('لا توجد حملات منتهية لهذا الزبون');sum();};
 const sum=()=>{const rows=selected(),t=fundingInvoiceTotals([{rows:rows.map(r=>({spent:r.spent,fee:r.fee}))}],25,modal.querySelector('[name=deduct]').checked?rows.reduce((s,r)=>s+r.paid,0):0);modal.querySelector('#doc-inv-total').textContent=rows.length+' حملة · صرف '+money(t.spend)+' + أجور '+money(t.fee)+(t.paid?' − مدفوع '+money(t.paid):'')+' = المستحق '+money(t.due);};
 modal.querySelector('[name=customer_id]').addEventListener('change',fill);
 modal.querySelector('[name=deduct]').addEventListener('change',sum);
 box.addEventListener('change',sum);
 modal.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{const rows=fundingRows(S);box.querySelectorAll('input').forEach(x=>{x.checked=b.dataset.pick==='all'||(b.dataset.pick==='due'&&(rows.find(r=>r.id===x.value)?.due||0)>0);});sum();});
 fill();
}

function campaigns() {
  const l = ledger(S, month),
    funders = records("funding_account");
  return fundingPanel() + `<div class="notice"><b>فصل كامل بين العميل وصاحب البطاقة.</b> ميزانية المنصة ليست إيراداً؛ أتعاب التمويل تظهر وحدها. استخدام بطاقة Sai أو أيهم ينشئ مستحقاً لصاحب البطاقة ويمكن تحويله لاحقاً لخدمة موثقة.</div><div class="section-title"><h2>حسابات التمويل الخارجي</h2>${owner() ? btn("+ حساب تمويل", "record", 'data-kind="funding_account"', "primary") : ""}</div><div class="entity-grid">${
    funders
      .map((f) => {
        const b = fundingBalance(S, f, month);
        return `<article class="card"><div class="section-title"><div><h3>${esc(f.data.name)}</h3><small>${esc(name(f.data.owner_party_id))} · ${esc(f.data.card_label || "بطاقة خارجية")}</small></div>${badge(f.data.status)}</div><div class="money-grid"><div><small>تمويل البطاقة المستحق</small><b>${m(b.card)}</b></div><div><small>حصة أرباح مستحقة</small><b>${m(b.profit)}</b></div><div><small>إجمالي قابل للتحويل</small><b>${m(b.total)}</b></div></div><small>أتعاب افتراضية: ${esc(f.data.default_fee_value || 0)}${f.data.default_fee_mode === "percent" ? "%" : "$"} · قابلة للتخصيص بكل حملة</small><div class="actions">${write() ? action("ad_spend_funded", "تمويل حملة", "funding", f.id) + action("funded_expense", "مصروف بالبطاقة", "funding", f.id) + action("funder_transfer", "تحويل لخدمة", "funding", f.id) + action("funder_payment", "تسديد نقدي", "funding", f.id) : ""}${owner() ? btn("تعديل", "record", `data-kind="funding_account" data-id="${f.id}"`, "small") : ""}</div></article>`;
      })
      .join("") || empty("أضف بطاقة Sai أو أيهم")
  }</div><div class="section-title" style="margin-top:25px"><h2>الحملات المالية السابقة</h2></div><div class="entity-grid">${
    filtered(records("campaign").filter(c=>!c.data.managed_funding))
      .map(
        (c) =>
          `<article class="card"><div class="section-title"><h3>${esc(c.data.name)}</h3>${badge(c.data.status)}</div><small>${esc(name(c.data.customer_id))} · ${esc(c.data.platform || "Meta")}</small><div class="money-grid"><div><small>الميزانية</small><b>${m(c.data.budget)}</b></div><div><small>أتعابنا</small><b>${m(c.data.fee)}</b></div><div><small>الإجمالي</small><b>${m(Number(c.data.budget) + Number(c.data.fee))}</b></div></div><div class="row"><span>أموال منصة متبقية</span><b>${m(-l.balance("ad_funds", null, null, c.id))}</b></div><div class="actions">${write() ? ["ad_invoice", "ad_payment", "ad_receipt", "ad_spend", "ad_spend_funded", "ad_fee", "ad_refund"].map((op) => action(op, null, "campaign", c.id)).join("") : ""}</div></article>`,
      )
      .join("") || empty("لا توجد حملات في الدفتر الجديد")
  }</div>`;
}
function partners() {
  const l = ledger(S, month),
    agreement = records("agreement")[0],
    requests = records("withdrawal_request").sort((a, b) =>
      String(b.data.requested_at).localeCompare(String(a.data.requested_at)),
    ),
    own = records("partner").find((p) => p.id === S.person_id),
    available = own ? Math.max(0, -l.balance("distribution_due", own.id)) : 0,
    pending = requests
      .filter(
        (x) =>
          x.data.status === "pending" && (!own || x.data.partner_id === own.id),
      )
      .reduce((s, x) => s + Number(x.data.amount || 0), 0);
  return `<div class="two"><section class="card"><div class="section-title"><h2>اتفاق الشراكة</h2>${badge(agreement?.data.status || "draft")}</div><p>محمد ديب ريحاوي <b>65%</b> · أيهم شاكر <b>35%</b></p><div class="row"><span>بدء النسبة</span><b>${esc(agreement?.data.start_date || "غير معتمد")}</b></div><p class="security-note">الحصة تبدأ من الاتفاق المعتمد. بيانات الشركة ظاهرة للشريك للقراءة فقط، ولا تتغير الأرصدة بطلب السحب حتى يؤكد المالك الدفع.</p><div class="actions" style="margin-top:15px">${owner() ? btn("اعتماد / تعديل الاتفاق", "record", `data-kind="agreement" data-id="${agreement?.id || ""}"`, "small") : ""}${write() ? action("contribution") + action("draw") + action("distribution") : ""}</div></section><section class="card"><h2>الإيجار المدفوع مقدماً</h2><div class="stat"><small>الرصيد الدفتري المتبقي</small><b>${m(l.balance("prepaid_rent"))}</b></div><small>خطة افتتاح:1,600$ /6أشهر · تسوية أيهم560$</small><div class="actions" style="margin-top:15px">${records(
    "lease",
  )
    .map((a) =>
      owner()
        ? btn(
            "عقد الإيجار",
            "record",
            `data-kind="lease" data-id="${a.id}"`,
            "small",
          ) + action("rent_accrual", "إثبات مصروف الشهر", "reference", a.id)
        : "",
    )
    .join(
      "",
    )}${owner() ? btn("إيجار افتتاحي", "rent-opening", "", "small") : ""}</div></section></div>${S.role === "partner" ? `<section class="card" style="margin-top:22px"><div class="section-title"><div><h2>سحب حصتي</h2><small>طلب فقط؛ الدفع النهائي يعتمده المالك.</small></div>${available - pending > 0 ? btn("طلب سحب", "request-withdrawal", "", "primary") : ""}</div><div class="money-grid"><div><small>حصة معتمدة متاحة</small><b>${m(available)}</b></div><div><small>طلبات معلقة</small><b>${m(pending)}</b></div><div><small>متاح لطلب جديد</small><b>${m(Math.max(0, available - pending))}</b></div></div></section>` : ""}<div class="section-title" style="margin-top:24px"><h2>حسابات الشركاء</h2></div>${table(
    [
      "الشريك",
      "رأس مال مقيد",
      "تمويل مسترد / مستحق",
      "سحوبات",
      "توزيعات مستحقة",
    ],
    records("partner").map(
      (p) =>
        `<tr><td>${esc(p.data.name)}</td><td>${m(-l.balance("capital", p.id))}</td><td>${m(-l.balance("partner_due", p.id))}</td><td>${m(l.balance("drawings", p.id))}</td><td>${m(-l.balance("distribution_due", p.id))}</td></tr>`,
    ),
  )}<div class="section-title" style="margin-top:25px"><h2>طلبات سحب الحصص</h2></div>${table(
    ["الشريك", "الشهر", "المبلغ", "الحالة", ""],
    requests.map(
      (r) =>
        `<tr><td>${esc(name(r.data.partner_id))}</td><td>${esc(r.data.month)}</td><td>${m(r.data.amount)}</td><td>${badge(r.data.status)}</td><td>${write() && r.data.status === "pending" ? btn("تأكيد الدفع", "approve-withdrawal", `data-id="${r.id}"`, "small") : ""}</td></tr>`,
    ),
  )}`;
}
function reports() {
  const l = ledger(S, month),
    tabs = [
      ["journal", "اليومية"],
      ["general", "دفتر الأستاذ"],
      ["trial", "ميزان المراجعة"],
      ["profit", "ربح وخسارة"],
    ];
  let html = `<div class="toolbar"><div class="tabs-mini">${tabs.map(([k, t]) => btn(t, "report", `data-report="${k}"`, report === k ? "active" : "")).join("")}</div><div class="actions">${btn("تصدير CSV", "csv")}${btn("طباعة", "print")}</div></div>`;
  if (report === "journal")
    return (
      html +
      table(
        ["التاريخ", "الوثيقة", "نوع العملية", "القيمة", ""],
        l.journals
          .slice()
          .reverse()
          .map(
            (j) =>
              `<tr><td>${j.date}</td><td><b>${esc(j.note)}</b><br><span class="code">${j.id.slice(0, 8)}</span></td><td>${opnames[j.op] || esc(j.op)}</td><td>${m(j.lines.reduce((s, x) => s + Number(x.debit), 0))}</td><td>${btn("تفصيل", "journal", `data-id="${j.id}"`, "small")}</td></tr>`,
          ),
      )
    );
  if (report === "general") {
    const rows = l.lines.filter((x) => x.account === account);
    let running = 0;
    return (
      html +
      `<div class="toolbar"><select id="account">${S.accounts.map((a) => `<option value="${a.code}" ${a.code === account ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>` +
      table(
        ["التاريخ", "الوصف", "الطرف", "مدين", "دائن", "الرصيد"],
        rows.map((x) => {
          running = round(running + Number(x.debit) - Number(x.credit));
          return `<tr><td>${x.date}</td><td>${esc(x.note)}</td><td>${esc(name(x.party_id))}</td><td>${m(x.debit)}</td><td>${m(x.credit)}</td><td>${m(running)}</td></tr>`;
        }),
      )
    );
  }
  if (report === "trial") {
    const rows = trialBalance(S, month),
      d = round(rows.reduce((s, x) => s + x.debit, 0)),
      c = round(rows.reduce((s, x) => s + x.credit, 0));
    return (
      html +
      `<div class="summary-strip"><div><small>مدين</small><b>${m(d)}</b></div><div><small>دائن</small><b>${m(c)}</b></div><div>${badge(d === c ? "متوازن" : "غير متوازن")}</div></div>` +
      table(
        ["الحساب", "مدين", "دائن"],
        rows
          .filter((x) => x.balance)
          .map(
            (x) =>
              `<tr><td>${esc(x.name)}</td><td>${m(x.debit)}</td><td>${m(x.credit)}</td></tr>`,
          ),
      )
    );
  }
  return (
    html +
    `<div class="grid">${stat("إيرادات الفترة", m(l.revenue), "مكتسبة")}${stat("مصاريف الفترة", m(l.expenses), "مستحقة")}${stat("نتيجة الفترة", m(l.profit), "قبل التوزيع")}${stat("القبض النقدي", m(l.cashIn), "حركة مالية مستقلة")}</div>` +
    table(
      ["البند", "القيمة"],
      S.accounts
        .filter((a) => ["income", "expense"].includes(a.kind))
        .map((a) => {
          const val = l.period
            .filter((x) => x.account === a.code)
            .reduce(
              (s, x) =>
                s +
                (a.kind === "income"
                  ? Number(x.credit) - Number(x.debit)
                  : Number(x.debit) - Number(x.credit)),
              0,
            );
          return `<tr><td>${esc(a.name)}</td><td>${m(val)}</td></tr>`;
        }),
    )
  );
}
function settings() {
  return `<div class="two"><section class="card"><h2>دفتر مستقل وثابت</h2><div class="steps" style="margin-top:20px"><div class="step"><em>1</em><div><b>اعتماد الأرصدة الافتتاحية</b><p>جرد الصندوق، الذمم، الرواتب، المعدات والإيجار دون إعادة حساب التاريخ القديم.</p></div></div><div class="step"><em>2</em><div><b>المزامنة بعد العملية</b><p>الحفظ ثم قراءة مؤكدة. بدون مؤقت يعيد رسم الشاشة كل ثانيتين.</p></div></div><div class="step"><em>3</em><div><b>تثبيت الفترات</b><p>إقفال الشهر يمنع قيوداً جديدة فيه؛ التصحيح بقيد عكسي موثق.</p></div></div></div><div class="actions" style="margin-top:18px">${owner() ? btn("رصيد افتتاحي", "post", 'data-op="opening"', "primary") + btn("إقفال / فتح الفترة", "close-period") : ""}${finance() ? btn("تصدير نسخة مالية", "export-json") : ""}</div></section><section class="card"><h2>الوصول والصلاحيات</h2><p class="security-note" style="margin-top:12px">الشريك للعرض المالي، المبيعات للفرص والمواعيد، الموظف لمهامه. مستخدم النسخة السابقة لا يكتسب وصولاً جديداً تلقائياً.</p>${owner() ? (S.members || []).map((u) => `<div class="row"><div><b>${esc(u.name)}</b><small>${esc(u.email)}</small></div>${u.user_id === S.user_id ? badge("owner") : btn(u.role ? "تعديل الوصول" : "تعيين صلاحية", "member", `data-user="${u.user_id}"`, "small")}</div>`).join("") : '<p class="muted" style="margin-top:20px">الصلاحيات يديرها المالك.</p>'}</section></div>${
    owner()
      ? `<section class="card" style="margin-top:18px"><h2>سجل الاعتماد</h2>${
          (S.audit || [])
            .slice(0, 8)
            .map(
              (a) =>
                `<div class="row"><span>${esc(a.action)}</span><small>${esc(new Date(a.at).toLocaleString("ar-SY"))}</small></div>`,
            )
            .join("") || empty("لا توجد تعديلات بعد")
        }</section>`
      : ""
  }`;
}
function safeURL(url) {
  try {
    const u = new globalThis.URL(url);
    return ["http:", "https:"].includes(u.protocol) ? esc(u.href) : "#";
  } catch {
    return "#";
  }
}
function setupLocationPicker() {
  const button = modal.querySelector("[data-location]");
  if (!button) return;
  button.onclick = () => {
    const status = modal.querySelector("[data-location-status]");
    if (!navigator.geolocation) {
      status.textContent = "المتصفح لا يدعم تحديد الموقع";
      return;
    }
    button.disabled = true;
    status.textContent = "جاري التقاط الموقع…";
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        modal.querySelector('[name="latitude"]').value = coords.latitude.toFixed(6);
        modal.querySelector('[name="longitude"]').value = coords.longitude.toFixed(6);
        status.textContent = `تم حفظ النقطة بدقة ${Math.round(coords.accuracy)} متر`;
        button.disabled = false;
      },
      (error) => {
        status.textContent =
          error.code === 1
            ? "اسمح للموقع من إعدادات المتصفح ثم حاول مجدداً"
            : "تعذر تحديد الموقع؛ حاول قرب العميل";
        button.disabled = false;
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };
}
function setupSignature(initial = "") {
  const canvas = modal.querySelector("#signature"),
    hidden = modal.querySelector('[name="signature_data"]'),
    clear = modal.querySelector("[data-clear-signature]");
  if (!canvas || !hidden) return;
  const ctx = canvas.getContext("2d");
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#2f3a34";
  if (initial) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.src = initial;
  }
  let drawing = false;
  const point = (e) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };
  canvas.onpointerdown = (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  canvas.onpointermove = (e) => {
    if (!drawing) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const finish = () => {
    if (!drawing) return;
    drawing = false;
    hidden.value = canvas.toDataURL("image/png");
  };
  canvas.onpointerup = finish;
  canvas.onpointercancel = finish;
  clear.onclick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hidden.value = "";
  };
}
/* ===== Contracts on mobile: build, sign with stylus (S Pen), export PDF ===== */
const C_SERVICE = { video: "فيديو ريلز", design: "تصميم بوست", content: "كتابة محتوى", service: "خدمة إضافية" };
const addMonths = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setMonth(d.getMonth() + n); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
const studioSignature = () => records("config").find((r) => r.data.key === "studio_signature");
const contractSigned = (c) => /^data:image\//.test(String(c?.data.signature_data || ""));
function contractDoc(c) {
  const d = c.data, cu = get(d.customer_id), total = round((d.items || []).reduce((s, i) => s + Number(i.qty) * Number(i.rate), 0));
  const items = (d.items || []).map((i) => ({ title: `${C_SERVICE[i.service] || names[i.service] || i.service}${Number(i.qty) > 1 ? " × " + i.qty : ""}`, desc: Number(i.qty) > 1 ? `${money(i.rate)} للواحد` : "", price: round(Number(i.qty) * Number(i.rate)) })).concat(d.extra_items || []);
  const first = Number(d.first_payment || 0);
  const payments = d.payment_mode === "half" ? [{ label: "الدفعة الأولى (عند البداية)", amount: round(total / 2), date: d.start_date }, { label: "الدفعة الثانية (منتصف المدة)", amount: round(total - round(total / 2)), date: d.mid_date || "" }] : first && first < total ? [{ label: "الدفعة الأولى", amount: first, date: d.start_date }, { label: "الدفعة المتبقية", amount: round(total - first), date: "" }] : [{ label: "كامل المبلغ عند بداية التنفيذ", amount: total, date: d.start_date }];
  return quoteDocument({ kind: "contract", client: cu?.data.name || "", title: d.doc_title || "عقد خدمات إنتاج المحتوى", subtitle: d.subtitle || "", number: d.number || String(c.id).slice(0, 6).toUpperCase(), date: (d.signed_at || d.created_doc || today()).slice(0, 10), start: d.start_date, duration: d.duration || "شهر واحد", items, scope_note: d.note || "", terms: d.terms?.length ? d.terms : DEFAULT_QUOTE_TERMS, payments, signatures: true, sign_client: d.signature_data, signed_date: d.signed_at?.slice(0, 10), client_rep: d.client_rep || "", sign_studio: d.studio_signature, studio_signed_date: d.signed_at?.slice(0, 10), studio_rep: d.studio_rep || "محمد ديب ريحاوي" }, { logo: new globalThis.URL("../dashboard/riwa-logo.png", location.href).href });
}
function agreements() {
  const all = records("contract").filter((c) => !c.data.merged_into && c.data.status !== "cancelled").sort((a, b) => String(b.data.start_date || "").localeCompare(String(a.data.start_date || "")));
  const waiting = all.filter((c) => ["draft", "pending"].includes(c.data.status)), running = all.filter((c) => c.data.status === "active"), done = all.filter((c) => c.data.status === "closed");
  const card = (c) => { const signed = contractSigned(c), wait = ["draft", "pending"].includes(c.data.status); return `<article class="card agreement"><div class="section-title"><div><h3>${esc(name(c.data.customer_id))}</h3><small>${esc(c.data.name || "")}</small></div><span class="badge ${wait ? "warn" : ""}">${wait ? "بانتظار التوقيع" : signed ? "✓ موقّع" : names[c.data.status] || c.data.status}</span></div><div class="agreement-facts"><b class="amount">${m(c.data.price)}</b><small>${esc(c.data.start_date || "")} ← ${esc(c.data.end_date || "")}</small></div><div class="actions">${wait && write() ? btn("✍️ توقيع الزبون", "contract-sign", `data-id="${c.id}"`, "primary") : ""}${btn("PDF", "contract-pdf", `data-id="${c.id}"`, signed ? "primary" : "")}${wait && write() ? btn("إلغاء", "contract-cancel", `data-id="${c.id}"`, "danger") : ""}</div></article>`; };
  return `<div class="welcome"><div><h2>العقود</h2><p>اكتب العقد من الموبايل، الزبون بيوقّع بالقلم، وبيطلع PDF جاهز. المبلغ ما بيصير دين على الزبون إلا بعد التوقيع.</p></div><div class="actions">${write() ? btn("✍️ عقد جديد", "contract-new", "", "primary big-cta") : ""}</div></div>
  ${waiting.length ? `<div class="section-title"><h2>بانتظار التوقيع (${waiting.length})</h2></div><div class="agreement-grid">${waiting.map(card).join("")}</div>` : ""}
  <div class="section-title" style="margin-top:18px"><h2>الشغّالة (${running.length})</h2></div><div class="agreement-grid">${running.map(card).join("") || empty("ما في عقود شغّالة")}</div>
  ${done.length ? `<details class="card" style="margin-top:18px"><summary>المسكّرة (${done.length})</summary><div class="agreement-grid">${done.slice(0, 30).map(card).join("")}</div></details>` : ""}`;
}
function contractNew(customerId = "") {
  const customers = records("customer").filter((c) => !["cancelled", "closed"].includes(c.data.status)).sort((a, b) => a.data.name.localeCompare(b.data.name, "ar"));
  const t = today(), next = new Date(); next.setMonth(next.getMonth() + 1, 1); const firstNext = next.toISOString().slice(0, 10);
  const body = `<div class="wizard-steps"><span class="on">١ تفاصيل</span><span>٢ معاينة وتوقيع</span><span>٣ PDF</span></div>
   ${select("customer_id", "الزبون", [["", "— اختار زبون —"], ...customers.map((c) => [c.id, c.data.name]), ["new", "+ زبون جديد"]], customerId)}
   <div class="form-grid" data-new-customer hidden>${input("new_name", "اسم الزبون الجديد")}${input("new_phone", "رقم الموبايل", "", "tel")}</div>
   <div class="price-mode" role="radiogroup" aria-label="طريقة التسعير"><label><input type="radio" name="price_mode" value="package" checked><span>سعر الباقة كاملة</span></label><label><input type="radio" name="price_mode" value="unit"><span>سعر بالريل الواحد</span></label></div>
   <div class="form-grid big-inputs">${input("reels", "عدد الريلات", "8", "number", false, 'min="0" inputmode="numeric"')}${input("designs", "عدد التصاميم", "0", "number", false, 'min="0" inputmode="numeric"')}</div>
   <div class="form-grid big-inputs" data-mode="package">${input("package_price", "سعر الباقة كاملة $", "200", "number", false, 'min="0" step="0.01" inputmode="decimal"')}</div>
   <div class="form-grid big-inputs" data-mode="unit" hidden>${input("reel_rate", "سعر الريل $", "25", "number", false, 'min="0" step="0.01" inputmode="decimal"')}${input("design_rate", "سعر التصميم $", "10", "number", false, 'min="0" step="0.01" inputmode="decimal"')}</div>
   <div class="hint total-live" data-total></div>
   <div class="form-grid">${input("start_date", "بداية الباقة", t < firstNext && Number(t.slice(8)) > 20 ? firstNext : t, "date", true)}${select("months", "المدة", [["1", "شهر واحد"], ["2", "شهرين"], ["3", "3 أشهر"]], "1")}${select("payment_mode", "الدفع", [["full", "كامل عند البداية"], ["half", "نصين: نص بالبداية ونص بالنص"]], "full")}${input("client_rep", "اسم اللي رح يوقّع عن الزبون (اختياري)")}</div>
   <label>ملاحظة على الخدمات (اختياري)<textarea name="note" rows="2" placeholder="مثال: التصوير بمحل الزبون، يوم بالأسبوع"></textarea></label>
   <details><summary>الشروط (فيك تعدّلها)</summary><label><textarea name="terms" rows="8">${esc(DEFAULT_QUOTE_TERMS.join("\n"))}</textarea></label></details>`;
  modal.classList.add("sheet");
  showModal("عقد جديد", body, async (v) => {
    const reels = Number(v.reels || 0), designs = Number(v.designs || 0), pkg = v.price_mode === "package", per = pkg && reels + designs ? Number(v.package_price || 0) / (reels + designs) : 0;
    if (pkg && !Number(v.package_price)) throw Error("حط سعر الباقة");
    const items = [reels && { service: "video", qty: reels, rate: pkg ? per : Number(v.reel_rate || 0) }, designs && { service: "design", qty: designs, rate: pkg ? per : Number(v.design_rate || 0) }].filter(Boolean);
    if (!items.length) throw Error("حط عدد الريلات أو التصاميم");
    let cid = v.customer_id;
    const bx = cashBoxes(S), cycleNo = bx?.active || currentCycleNo(S) || 1;
    if (!cid) throw Error("اختار الزبون");
    if (cid === "new") {
      if (!v.new_name?.trim()) throw Error("اكتب اسم الزبون الجديد");
      cid = uid();
      await mutate(() => rpc("rwa2_save_record", { p: { id: cid, kind: "customer", version: 0, data: { name: v.new_name.trim(), phone: v.new_phone || "", status: "active", service_mode: "package", profit_cycle: cycleNo } } }));
    }
    const months = Number(v.months || 1), id = uid(), price = pkg ? round(Number(v.package_price)) : round(items.reduce((s, i) => s + i.qty * i.rate, 0));
    const data = { customer_id: cid, name: `باقة ${[reels && reels + " ريل", designs && designs + " تصميم"].filter(Boolean).join(" + ")} — ${name(cid) !== "—" ? name(cid) : v.new_name}`, type: "package", items, price, start_date: v.start_date, end_date: addMonths(v.start_date, months), duration: months === 1 ? "شهر واحد" : months === 2 ? "شهرين" : months + " أشهر", payment_mode: v.payment_mode, mid_date: addMonths(v.start_date, 0).slice(0, 8) + "15", client_rep: v.client_rep || "", note: v.note || "", terms: String(v.terms || "").split("\n").map((x) => x.trim()).filter(Boolean), status: "draft", profit_cycle: cycleNo, monthly_recurring: false, created_doc: today() };
    await mutate(() => rpc("rwa2_save_record", { p: { id, kind: "contract", version: 0, data } }));
    contractSign(id);
  }, "التالي: المعاينة والتوقيع ←");
  const sel = modal.querySelector('[name="customer_id"]'), nw = modal.querySelector("[data-new-customer]");
  sel.onchange = () => { nw.hidden = sel.value !== "new"; };
  const total = () => {
    const f = (k) => Number(modal.querySelector(`[name="${k}"]`).value || 0), pkg = modal.querySelector('[name="price_mode"]:checked').value === "package", n = f("reels") + f("designs");
    modal.querySelector('[data-mode="package"]').hidden = !pkg; modal.querySelector('[data-mode="unit"]').hidden = pkg;
    modal.querySelector("[data-total]").textContent = pkg ? `الباقة ${money(f("package_price"))}${n ? ` · الريل بيطلع بـ ${money(f("package_price") / n)}` : ""}` : `المجموع: ${money(f("reels") * f("reel_rate") + f("designs") * f("design_rate"))}`;
  };
  modal.querySelectorAll(".big-inputs input, [name=price_mode]").forEach((x) => (x.oninput = x.onchange = total)); total();
}
// Pressure-aware signature pad. Pen input wins: once a stylus touches it, finger/palm touches are ignored.
function signaturePad(canvas, initial = "") {
  const ctx = canvas.getContext("2d"), dpr = Math.max(2, window.devicePixelRatio || 1);
  const size = () => { const r = canvas.getBoundingClientRect(); canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1d2a24"; };
  size();
  let used = false, penSeen = false, last = null, active = null;
  if (initial) { const img = new Image(); img.onload = () => { const r = canvas.getBoundingClientRect(); ctx.drawImage(img, 0, 0, r.width, r.height); used = true; }; img.src = initial; }
  const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: e.pointerType === "pen" ? 1.2 + (e.pressure || 0.5) * 3.6 : e.pointerType === "touch" ? 2.6 : 2.2 }; };
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "pen") penSeen = true;
    if (penSeen && e.pointerType === "touch") return;
    e.preventDefault(); active = e.pointerId; canvas.setPointerCapture(e.pointerId); last = pt(e);
    ctx.beginPath(); ctx.arc(last.x, last.y, last.w / 2, 0, Math.PI * 2); ctx.fillStyle = "#1d2a24"; ctx.fill(); used = true; canvas.classList.add("inked");
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== active || !last) return;
    e.preventDefault();
    for (const ev of e.getCoalescedEvents?.() || [e]) { const p = pt(ev); ctx.lineWidth = (last.w + p.w) / 2; ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.quadraticCurveTo(last.x, last.y, (last.x + p.x) / 2, (last.y + p.y) / 2); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; }
  });
  const end = (e) => { if (e.pointerId === active) { active = null; last = null; } };
  canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
  return {
    clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); used = false; canvas.classList.remove("inked"); },
    empty: () => !used,
    data() { // trim to the ink and export a light PNG
      const w = canvas.width, h = canvas.height, px = ctx.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (px[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0) return "";
      const pad = 12 * dpr, out = document.createElement("canvas"); x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad);
      const scale = Math.min(1, 700 / (x1 - x0)); out.width = Math.round((x1 - x0) * scale); out.height = Math.round((y1 - y0) * scale);
      out.getContext("2d").drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    },
  };
}
function contractSign(id) {
  const c = get(id); if (!c) return;
  const studio = studioSignature()?.data.data_url || "";
  const body = `<div class="wizard-steps"><span class="done">١ تفاصيل</span><span class="on">٢ معاينة وتوقيع</span><span>٣ PDF</span></div>
   <div class="doc-preview"><iframe title="معاينة العقد" data-doc></iframe></div>
   <div class="sign-pad-wrap"><div class="section-title"><b>توقيع الزبون · ${esc(name(c.data.customer_id))}</b><button type="button" class="btn small" data-clear="client">مسح</button></div><canvas class="sign-pad" data-pad="client" aria-label="خانة توقيع الزبون"></canvas><small class="muted">وقّع بقلم الـ S Pen أو بإصبعك جوّا المربع.</small></div>
   <details class="sign-pad-wrap" ${studio ? "" : "open"}><summary>توقيع رواء ${studio ? "· محفوظ ✓ (اضغط لتغييره)" : "· وقّع مرة وحدة وبينحفظ"}</summary><div class="section-title"><b>توقيع رواء ستوديو</b><button type="button" class="btn small" data-clear="studio">مسح</button></div><canvas class="sign-pad" data-pad="studio" aria-label="خانة توقيع رواء"></canvas></details>`;
  modal.classList.add("sheet");
  let pads = {};
  showModal("معاينة العقد وتوقيعه", body, async () => {
    if (pads.client.empty()) throw Error("لازم الزبون يوقّع بالخانة");
    const sig = pads.client.data(), mine = pads.studio.empty() ? studio : pads.studio.data();
    if (!mine) throw Error("وقّع عن رواء مرة وحدة");
    const fresh = get(id), d = { ...fresh.data, signature_data: sig, studio_signature: mine, signed_at: new Date().toISOString(), status: "active" };
    await mutate(() => rpc("rwa2_save_record", { p: { id, kind: "contract", version: fresh.version, data: d } }));
    if (mine !== studio) { const cfg = studioSignature(); await mutate(() => rpc("rwa2_save_record", { p: { id: cfg?.id || uid(), kind: "config", version: cfg?.version || 0, data: { key: "studio_signature", data_url: mine } } })); }
    const invoiced = (S.journals || []).some((j) => j.op === "invoice" && j.payload?.contract_id === id);
    if (!invoiced) await mutate(() => rpc("rwa2_post", { p: { id: uid(), op: "invoice", contract_id: id, date: today(), note: "فاتورة عقد موقّع" } }));
    contractDone(id);
  }, "✓ اعتماد العقد الموقّع");
  const frame = modal.querySelector("[data-doc]"); frame.srcdoc = contractDoc(c);
  frame.onload = () => { try { const h = frame.contentDocument.documentElement.scrollHeight; frame.style.height = h + "px"; const w = frame.parentElement.clientWidth; frame.style.transform = `scale(${Math.min(1, w / 794)})`; frame.parentElement.style.height = h * Math.min(1, w / 794) + "px"; } catch {} };
  requestAnimationFrame(() => { modal.querySelectorAll("[data-pad]").forEach((cv) => (pads[cv.dataset.pad] = signaturePad(cv))); modal.querySelector("details.sign-pad-wrap")?.addEventListener("toggle", (e) => { if (e.target.open) pads.studio = signaturePad(modal.querySelector('[data-pad="studio"]')); }); });
  modal.querySelectorAll("[data-clear]").forEach((b) => (b.onclick = () => pads[b.dataset.clear]?.clear()));
}
function contractDone(id) {
  modal.classList.add("sheet");
  showModal("العقد جاهز ✓", `<div class="wizard-steps"><span class="done">١ تفاصيل</span><span class="done">٢ معاينة وتوقيع</span><span class="on">٣ PDF</span></div><div class="empty"><strong>انحفظ العقد الموقّع، وصار المبلغ دين على ${esc(name(get(id)?.data.customer_id))}.</strong>نزّل الـ PDF وابعتو للزبون على واتساب.</div>`, async () => { await contractPdf(id); }, "⬇ تنزيل PDF");
}
const loadScript = (src) => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(Error("ما قدرت حمّل أداة الـ PDF، جرّب مرة تانية")); document.head.append(s); });
const blankCanvas = (cv) => { try { const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let ink = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 150 || d[i + 1] < 150) ink++; return ink < 20; } catch { return false; } };
async function contractPdf(id) {
  const c = get(id); if (!c) return;
  toast("عم جهّز الـ PDF…");
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js");
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const frame = document.createElement("iframe"); frame.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;background:#fff"; document.body.append(frame);
  try {
    // Inline the logo (foreignObject rendering can't load external images) and keep short Latin labels on one line.
    let html = contractDoc(c);
    try { const logo = new globalThis.URL("../dashboard/riwa-logo.png", location.href).href, blob = await (await fetch(logo)).blob(), data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); }); html = html.split(logo).join(data); } catch {}
    html = html.replace("</head>", "<style>.en,.foot span,.chip small{white-space:nowrap}</style></head>");
    frame.contentDocument.open(); frame.contentDocument.write(html); frame.contentDocument.close();
    await Promise.all([...frame.contentDocument.images].map((img) => img.complete ? 0 : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 3000); })));
    try { await Promise.race([frame.contentDocument.fonts.ready, new Promise((r) => setTimeout(r, 3000))]); } catch {}
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true });
    const pages = [...frame.contentDocument.querySelectorAll(".page")];
    const solo = frame.contentDocument.createElement("style"); frame.contentDocument.head.append(solo);
    for (const [i, pg] of pages.entries()) {
      // render one page at a time from the top of the frame (foreignObject mis-places pages lower down)
      pages.forEach((x, n) => (x.style.display = n === i ? "" : "none")); frame.contentWindow.scrollTo(0, 0);
      await new Promise((r) => requestAnimationFrame(() => r()));
      // foreignObject keeps the browser's own Arabic shaping and word spacing; fall back to the canvas renderer if it fails.
      let canvas;
      try { canvas = await window.html2canvas(pg, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: 794, foreignObjectRendering: true }); if (!canvas.width || blankCanvas(canvas)) throw 0; }
      catch { canvas = await window.html2canvas(pg, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: 794 }); }
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
    }
    const file = `عقد ${name(c.data.customer_id)} ${c.data.start_date || today()}.pdf`.replace(/[\\/:*?"<>|]/g, " ");
    await deliverFile(pdf.output("blob"), file, "application/pdf");
  } finally { frame.remove(); }
}
async function deliverFile(blob, file, mime) {
  if (typeof window.RiwaaApp !== "undefined") {
    const b64 = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(blob); });
    window.RiwaaApp.postMessage(JSON.stringify({ type: "file", name: file, mime, data: b64 }));
    toast("انفتحت المشاركة: احفظ الملف أو ابعتو عالواتساب");
    return;
  }
  if (navigator.canShare && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    const f = new File([blob], file, { type: mime });
    if (navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: file }); return; } catch (e) { if (e.name === "AbortError") return; } }
  }
  const a = document.createElement("a"); a.href = globalThis.URL.createObjectURL(blob); a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => globalThis.URL.revokeObjectURL(a.href), 30000);
  toast("نزل الـ PDF ✓");
}

function contractPreview(id) {
  const c = get(id),
    customer = get(c?.data.customer_id),
    d = c?.data || {},
    sig = String(d.signature_data || "");
  if (!c) return;
  const deliverables = [
    Number(d.videos_count || 0) ? `${Number(d.videos_count)} فيديو` : "",
    Number(d.designs_count || 0) ? `${Number(d.designs_count)} تصميم` : "",
  ].filter(Boolean).join(" · ") || "حسب وصف الخدمة";
  showModal(
    "معاينة عقد المبيعات",
    `<article class="contract-sheet" id="contract-sheet"><header><img src="../riwa-logo.png" alt="رواء"><div><small>RIWAA STUDIO</small><h2>عقد تقديم خدمات</h2></div></header><div class="contract-party"><div><small>العميل</small><b>${esc(customer?.data.name || "—")}</b><span>${esc(customer?.data.phone || "")}</span></div><div><small>الخدمة</small><b>${esc(d.service_name || d.name || "—")}</b><span>${esc(deliverables)}</span></div></div><div class="contract-facts"><div><small>الفترة</small><b>${esc(d.start_date || "—")} — ${esc(d.end_date || "—")}</b></div><div><small>القيمة</small><b>${m(d.price)}</b></div><div><small>التمويل</small><b>${d.funding_included ? "متضمن حسب الاتفاق" : "غير متضمن"}</b></div><div><small>الدفعة المصرح بها</small><b>${m(d.declared_payment || 0)}</b></div></div><p>${esc(d.note || "يلتزم الطرفان بنطاق الخدمة والفترة والقيمة المبينة في هذا العقد.")}</p><footer><div><small>توقيع العميل</small>${sig.startsWith("data:image/png") ? `<img src="${sig}" alt="توقيع العميل">` : "<b>غير موقّع</b>"}</div><div><small>تاريخ التوقيع</small><b>${esc(d.signed_at ? new Date(d.signed_at).toLocaleDateString("ar-SY") : "—")}</b></div></footer><div class="contract-warning">المبلغ المصرّح به هنا لا يُعد قبضاً محاسبياً قبل تسجيله واعتماده في الصندوق.</div></article>`,
    () => modal.close(),
    "إغلاق",
  );
  modal.querySelector(".modal-footer").insertAdjacentHTML(
    "afterbegin",
    btn("طباعة / PDF", "print-contract", "", "small"),
  );
  modal.querySelector('[data-action="print-contract"]').onclick = () => window.print();
}
function showModal(title, body, submit, confirmLabel = "حفظ واعتماد") {
  if (!modal.dataset.sheetHook) { modal.dataset.sheetHook = "1"; modal.addEventListener("close", () => modal.classList.remove("sheet")); }
  modal.innerHTML = `<form id="modalform"><div class="modal-header"><h2>${title}</h2><button type="button" class="btn small" data-close aria-label="إغلاق">×</button></div><div class="modal-body">${body}<div class="error" id="modalerror" role="alert"></div></div><div class="modal-footer"><button class="btn primary" type="submit">${confirmLabel}</button><button class="btn" type="button" data-close>إلغاء</button></div></form>`;
  if (!modal.open) modal.showModal();
  modal
    .querySelectorAll("[data-close]")
    .forEach((b) => (b.onclick = () => modal.close()));
  modal.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter;
    b.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(e.target)));
    } catch (err) {
      modal.querySelector("#modalerror").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
const input = (
  key,
  label,
  value = "",
  type = "text",
  required = false,
  extra = "",
) =>
  `<label>${label}<input name="${key}" type="${type}" value="${esc(value)}" ${required ? "required" : ""} ${type === "number" ? 'step="0.01" min="0"' : ""} ${extra}></label>`;
const select = (key, label, options, value = "") =>
  `<label>${label}<select name="${key}">${options.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const opts = (k) => records(k).map((x) => [x.id, x.data.name]);
const parties = () =>
  S.records
    .filter((x) => ["customer", "employee", "partner"].includes(x.kind))
    .map((x) => [x.id, x.data.name]);
function recordForm(kind, id = "", preset = {}) {
  if(kind==="campaign"&&get(id)?.data.managed_funding) return fundingForm(id);
  const formRecordId = id || uid(),
    rec = get(id),
    d = { ...(rec?.data || {}), ...preset };
  let fields = input("name", "الاسم", d.name || "", "text", true),
    hint = "";
  const status = select(
    "status",
    "الحالة",
    [
      ["active", "فعال"],
      ["pending", "بانتظار اعتماد الإدارة"],
      ["draft", "مسودة"],
      ["paused", "موقوف"],
      ["closed", "مغلق"],
      ["cancelled", "ملغى"],
    ],
    d.status || "active",
  );
  if (kind === "customer")
    fields +=
      input("phone", "رقم الموبايل", d.phone, "tel") +
      input("profession", "مهنة العميل", d.profession || "") +
      input("instagram", "Instagram", d.instagram || "") +
      input("facebook", "Facebook", d.facebook || "") +
      input("latitude", "خط العرض", d.latitude || "", "hidden") +
      input("longitude", "خط الطول", d.longitude || "", "hidden") +
      `<div class="full location-picker"><button class="map-pin" type="button" data-location>⌖</button><div><b>موقع العميل</b><small data-location-status>${mapURL(d) ? "الموقع محفوظ — يمكن تحديثه" : "اضغط النقطة لالتقاط GPS"}</small></div>${mapURL(d) ? `<a href="${mapURL(d)}" target="_blank" rel="noopener">فتح Google Maps ↗</a>` : ""}</div>` +
      status;
  if (kind === "employee")
    fields +=
      input("role", "الوظيفة", d.role) +
      select(
        "pay_type",
        "طريقة الأجر",
        [
          ["monthly", "راتب شهري"],
          ["per_video", "لكل فيديو"],
          ["per_task", "لكل مهمة"],
        ],
        d.pay_type || "per_task",
      ) +
      select(
        "daily_accrual",
        "احتساب الراتب يومياً",
        [["false", "غير مفعّل"], ["true", "مفعّل من تاريخ البدء"]],
        String(Boolean(d.daily_accrual)),
      ) +
      input("rate", "سعر الاتفاق بالدولار", d.rate || 0, "number", true) +
      select(
        "sales_enabled",
        "صلاحية المبيعات",
        [["false", "ليس مسؤول مبيعات"], ["true", "مسؤول مبيعات"]],
        String(d.sales_enabled || false),
      ) +
      input(
        "commission_pct",
        "نسبة المبيعات %",
        d.commission_pct ?? 10,
        "number",
        false,
        'max="100"',
      ) +
      input(
        "sales_target",
        "التارغت الشهري بالدولار",
        d.sales_target || 0,
        "number",
      ) +
      input(
        "start_date",
        "تاريخ البدء",
        d.start_date || today(),
        "date",
        true,
      ) +
      input("end_date", "تاريخ التوقف", d.end_date || "", "date") +
      status;
  if (kind === "contract") {
    if (S.role === "sales" || salesPortal) {
      fields =
        select("customer_id", "العميل", opts("customer"), d.customer_id) +
        input("service_name", "اسم الخدمة / الباقة", d.service_name || d.name || "", "text", true) +
        input("videos_count", "عدد الفيديوهات", d.videos_count || 0, "number") +
        input("designs_count", "عدد التصاميم", d.designs_count || 0, "number") +
        input("price", "السعر الإجمالي بالدولار", d.price || 0, "number", true) +
        select(
          "funding_included",
          "التمويل الإعلاني",
          [["false", "بدون تمويل"], ["true", "مع تمويل"]],
          String(d.funding_included || false),
        ) +
        input("funding_note", "تفاصيل التمويل / الأتعاب", d.funding_note || "") +
        select(
          "payment_declaration",
          "الدفعة المذكورة بالعقد",
          [["none", "لم يدفع"], ["partial", "دفعة أولى"], ["full", "المبلغ كامل"]],
          d.payment_declaration || "none",
        ) +
        input("declared_payment", "المبلغ المصرّح بدفعه", d.declared_payment || 0, "number") +
        input("start_date", "بداية الخدمة", d.start_date || today(), "date", true) +
        input("end_date", "نهاية الخدمة", d.end_date || endOfCycle(today()), "date", true) +
        input("signature_data", "", d.signature_data || "", "hidden") +
        `<div class="full signature-box"><div><b>توقيع العميل الإلكتروني</b><small>يُحفظ داخل العقد مع تاريخ التوقيع. امسح وأعد التوقيع عند أي تعديل جوهري.</small></div><canvas id="signature" width="900" height="260" aria-label="منطقة توقيع العميل"></canvas><div class="actions"><button type="button" class="btn small" data-clear-signature>مسح التوقيع</button></div></div>`;
      hint =
        "هذا عقد مبيعات بانتظار مراجعة الإدارة. الدفعة المكتوبة هنا تصريح تعاقدي فقط ولا تدخل الصندوق قبل تسجيل قبض منفصل.";
    } else fields +=
      select("customer_id", "العميل", opts("customer"), d.customer_id) +
      select(
        "type",
        "نوع العقد",
        [
          ["package", "باقة محددة الفترة"],
          ["units", "خدمات بالوحدة"],
          ["project", "مشروع / خدمة واحدة"],
          ["retainer", "إدارة مستمرة عبر الفترة"],
        ],
        d.type || "package",
      ) +
      input(
        "start_date",
        "بداية الفترة",
        d.start_date || today(),
        "date",
        true,
      ) +
      input(
        "end_date",
        "نهاية الفترة",
        d.end_date || endOfCycle(today()),
        "date",
        true,
      ) +
      status +
      select(
        "sales_employee_id",
        "مسؤول البيع للعمولة",
        [["", "بدون عمولة"], ...opts("employee")],
        d.sales_employee_id || "",
      ) +
      input(
        "commission_pct",
        "نسبة عمولة الخدمات المحصلة",
        d.commission_pct || 0,
        "number",
      );
    if (S.role !== "sales") fields += `<div class="full"><h3>بنود العقد والتخصيص بعد الخصم</h3><small>أدخل قيمة بيع الوحدة ضمن سعر العقد؛ الإجمالي يُحسب من البنود.</small>${[
      "video",
      "design",
      "content",
      "service",
    ]
      .map((s) => {
        const i = d.items?.find((x) => x.service === s) || {};
        return `<div class="item-inputs"><span>${names[s]}</span><input type="number" name="qty_${s}" value="${i.qty || 0}" min="0" step="1" aria-label="عدد ${names[s]}"><input type="number" name="rate_${s}" value="${i.rate || 0}" min="0" step="0.0001" aria-label="قيمة وحدة ${names[s]}"></div>`;
      })
      .join("")}</div>`;
    if (S.role !== "sales") hint =
      "التجديد عقد جديد. فوترة العقد تثبت المطالبة والإيراد المؤجل، والتسليم يثبت الإيراد المكتسب.";
  }
  if (kind === "task") {
    if (S.role === "staff") {
      fields =
        input("url", "رابط التسليم", d.url || "", "url", true) +
        input(
          "completed_date",
          "تاريخ الإنجاز",
          d.completed_date || today(),
          "date",
          true,
        );
    } else
      fields +=
        select("employee_id", "الموظف", opts("employee"), d.employee_id) +
        select(
          "contract_id",
          "العقد",
          [["", "مهمة داخلية"], ...opts("contract")],
          d.contract_id || "",
        ) +
        select(
          "service",
          "نوع العمل",
          Object.entries(names).filter(([k]) =>
            ["video", "design", "content", "service"].includes(k),
          ),
          d.service || "video",
        ) +
        input("due_date", "موعد التسليم", d.due_date || today(), "date", true) +
        input(
          "pay",
          "أجر المهمة الإضافي بالدولار",
          d.pay || 0,
          "number",
          true,
        ) +
        input("url", "رابط التسليم", d.url || "", "url") +
        select(
          "status",
          "حالة المهمة",
          [
            ["doing", "قيد التنفيذ"],
            ["review", "للمراجعة"],
            ["approved", "معتمد بدون أجر إضافي"],
          ],
          d.status || "doing",
        );
    hint =
      "الموظف صاحب الراتب لا يُضاف له أجر وحدة إلا إذا اتُّفق على مكافأة مستقلة. تسليم العميل يُسجل على العقد مرة واحدة.";
  }
  if (kind === "lead")
    fields +=
      input("phone", "رقم الموبايل", d.phone || "", "tel") +
      input("profession", "مهنة العميل", d.profession || "") +
      input("instagram", "Instagram", d.instagram || "") +
      input("facebook", "Facebook", d.facebook || "") +
      input("latitude", "خط العرض", d.latitude || "", "hidden") +
      input("longitude", "خط الطول", d.longitude || "", "hidden") +
      `<div class="full location-picker"><button class="map-pin" type="button" data-location>⌖</button><div><b>موقع العميل</b><small data-location-status>${mapURL(d) ? "الموقع محفوظ — يمكن تحديثه" : "اضغط النقطة لالتقاط GPS"}</small></div>${mapURL(d) ? `<a href="${mapURL(d)}" target="_blank" rel="noopener">فتح Google Maps ↗</a>` : ""}</div>` +
      input("source", "مصدر العميل", d.source || "") +
      select(
        "status",
        "المرحلة",
        [
          ["new", "جديد"],
          ["meeting", "موعد / متابعة"],
          ["proposal", "عرض / تفاوض"],
          ["won", "تم الاتفاق"],
          ["lost", "لم يتم الاتفاق"],
        ],
        d.status || "new",
      ) +
      input("next_action", "الخطوة القادمة", d.next_action || "") +
      input("follow_date", "تاريخ المتابعة", d.follow_date || today(), "date");
  if (kind === "quote")
    fields +=
      select(
        "customer_id",
        "العميل / الفرصة",
        [...opts("customer"), ...opts("lead")],
        d.customer_id,
      ) +
      input("price", "القيمة المقترحة بالدولار", d.price || 0, "number", true) +
      input(
        "valid_until",
        "صلاحية العرض",
        d.valid_until || today(),
        "date",
        true,
      ) +
      select(
        "status",
        "الحالة",
        [
          ["draft", "مسودة"],
          ["proposal", "مرسل"],
          ["won", "مقبول"],
          ["lost", "مرفوض"],
        ],
        d.status || "draft",
      );
  if (kind === "appointment")
    fields +=
      select("type", "نوع الموعد", Object.entries(APPT_TYPES).map(([k, v]) => [k, v.label]), d.type || "meeting") +
      select(
        "customer_id",
        "العميل / الفرصة",
        [["", "بدون عميل"], ...opts("customer"), ...opts("lead")],
        d.customer_id || "",
      ) +
      input("date", "التاريخ", d.date || today(), "date", true) +
      input("time", "الوقت", d.time || "12:00", "time", true) +
      input("minutes", "المدة بالدقائق", d.minutes || 60, "number", true) +
      input("assignee", "مع مين", d.assignee || "محمد", "text", true) +
      `<label class="full">ملاحظات<textarea name="note">${esc(d.note || "")}</textarea></label>` +
      select(
        "status",
        "الحالة",
        [
          ["active", "محدد"],
          ["closed", "تم"],
          ["cancelled", "ملغى"],
        ],
        d.status || "active",
      );
  if (kind === "campaign") {
    fields +=
      select("customer_id", "العميل", opts("customer"), d.customer_id) +
      input("platform", "المنصة", d.platform || "Meta") +
      select(
        "pricing_mode",
        "التسعير",
        [
          ["percent", "ميزانية + نسبة فوقها"],
          ["fixed", "ميزانية + أتعاب ثابتة"],
          ["markup_total", "إجمالي + نسبة فوق الميزانية"],
          ["share_total", "إجمالي + نسبة من الإجمالي"],
          ["fixed_total", "إجمالي ناقص أتعاب ثابتة"],
        ],
        d.pricing_mode || "percent",
      ) +
      input("budget", "ميزانية المنصة", d.budget || 100, "number", true) +
      input(
        "total",
        "الإجمالي عند استخدام إجمالي ثابت",
        d.total || 130,
        "number",
      ) +
      input(
        "value",
        "النسبة أو الأتعاب الثابتة",
        d.value ?? 30,
        "number",
        true,
      ) +
      status;
    hint =
      "نموذج وكالة: ميزانية المنصة التزام للعميل وأتعاب الإدارة إيراد عند أدائها. يظهر الإجمالي النهائي قبل الاعتماد.";
  }
  if (kind === "funding_account") {
    fields +=
      select(
        "owner_party_id",
        "صاحب البطاقة",
        [...opts("customer"), ...opts("partner")],
        d.owner_party_id,
      ) +
      input(
        "card_label",
        "اسم / وصف البطاقة",
        d.card_label || "بطاقة خارجية",
        "text",
        true,
      ) +
      select(
        "owner_kind",
        "صفة صاحب الحساب",
        [
          ["customer", "عميل / ممول"],
          ["partner", "شريك / ممول"],
        ],
        d.owner_kind || "customer",
      ) +
      select(
        "default_fee_mode",
        "طريقة الأتعاب الافتراضية",
        [
          ["percent", "نسبة فوق مبلغ التمويل"],
          ["fixed", "مبلغ ثابت"],
          ["markup_total", "نسبة محسوبة من الإجمالي"],
          ["share_total", "نسبة من الإجمالي"],
          ["fixed_total", "مبلغ ثابت من الإجمالي"],
        ],
        d.default_fee_mode || "percent",
      ) +
      input(
        "default_fee_value",
        "النسبة أو المبلغ الافتراضي",
        d.default_fee_value ?? 30,
        "number",
        true,
      ) +
      status;
    hint =
      "هذا الحساب مستقل عن حساب العميل أو الشريك. الرصيد يظهر فقط عند استخدام البطاقة فعلياً، ويمكن تحويله لخدمة أو تسديده نقداً مع بقاء مصدره موثقاً.";
  }
  if (kind === "asset")
    fields +=
      input("serial", "الرقم / وصف القطعة", d.serial || "") +
      input(
        "purchase_cost",
        "التكلفة المرجعية",
        d.purchase_cost || 0,
        "number",
      ) +
      input(
        "ready_date",
        "جاهزة للاستخدام من",
        d.ready_date || today(),
        "date",
        true,
      ) +
      input(
        "life_months",
        "العمر النافع بالأشهر",
        d.life_months || 36,
        "number",
        true,
      ) +
      input("residual", "القيمة المتبقية المقدرة", d.residual || 0, "number") +
      input("valuation", "تقييم الانفصال الحالي", d.valuation || 0, "number") +
      input(
        "valuation_date",
        "تاريخ التقييم",
        d.valuation_date || today(),
        "date",
      ) +
      status;
  if (kind === "agreement")
    fields +=
      input("owner_pct", "نسبة محمد", d.owner_pct ?? 65, "number", true) +
      input("partner_pct", "نسبة أيهم", d.partner_pct ?? 35, "number", true) +
      input(
        "start_date",
        "تاريخ سريان الاتفاق",
        d.start_date || "2026-11-01",
        "date",
        true,
      ) +
      status;
  if (kind === "lease")
    fields +=
      input(
        "remaining",
        "منفعة الإيجار عند البداية",
        d.remaining || 1600,
        "number",
        true,
      ) +
      input("months", "عدد الأشهر", d.months || 6, "number", true) +
      input(
        "start_date",
        "البداية",
        d.start_date || "2026-11-01",
        "date",
        true,
      ) +
      input("end_date", "النهاية", d.end_date || "2027-04-30", "date", true) +
      status;
  if (!id && ["customer", "contract"].includes(kind) && !(S.role === "sales" || salesPortal)) fields += cycleSelect(kind === "contract" ? get(d.customer_id)?.data.profit_cycle : undefined);
  fields += `<label class="full">ملاحظات<textarea name="note">${esc(d.note || "")}</textarea></label>`;
  showModal(
    "سجل " +
      {
        customer: "عميل",
        employee: "موظف",
        contract: "عقد / باقة",
        task: "مهمة",
        lead: "فرصة",
        appointment: "موعد",
        campaign: "حملة",
        funding_account: "حساب تمويل",
        quote: "عرض",
        asset: "معدات",
        agreement: "شراكة",
        lease: "إيجار",
      }[kind],
    `<div class="form-grid">${fields}</div>${hint ? `<div class="hint">${hint}</div>` : ""}`,
    async (v) => {
      let data = { ...d, ...v };
      for (const k of [
        "rate",
        "pay",
        "price",
        "minutes",
        "life_months",
        "residual",
        "valuation",
        "purchase_cost",
        "owner_pct",
        "partner_pct",
        "commission_pct",
        "sales_target",
        "videos_count",
        "designs_count",
        "declared_payment",
        "months",
        "remaining",
        "default_fee_value",
      ])
        if (k in data) data[k] = Number(data[k]);
      if ("profit_cycle" in data) data.profit_cycle = Number(data.profit_cycle) || currentCycleNo(S);
      if (kind === "contract") {
        if (S.role === "sales" || salesPortal) {
          data.items = [{ service: "service", qty: 1, rate: Number(v.price) }];
          data.type = "package";
          data.status = v.signature_data ? "pending" : "draft";
          data.signed_at = v.signature_data ? new Date().toISOString() : null;
          data.funding_included = v.funding_included === "true";
          data.name = v.service_name;
        } else data.items = ["video", "design", "content", "service"]
            .filter((s) => Number(v["qty_" + s]) > 0)
            .map((s) => ({
              service: s,
              qty: Number(v["qty_" + s]),
              rate: Number(v["rate_" + s]),
            }));
        for (const k of Object.keys(data))
          if (k.startsWith("qty_") || k.startsWith("rate_")) delete data[k];
        if (rec) data = keepUntouched(d, data);
      }
      if (kind === "campaign") {
        const f = funding({
          mode: v.pricing_mode,
          budget: v.budget,
          total: v.total,
          value: v.value,
        });
        data = { ...data, ...f };
      }
      if (kind === "employee") {
        data.sales_enabled = v.sales_enabled === "true";
        // Monthly salaries accrue from the employee start date through the
        // daily accounting sync. Keep the flag in the employee record so a
        // newly added salaried employee is never silently skipped.
        data.daily_accrual =
          v.pay_type === "monthly" && v.daily_accrual === "true";
      }
      if (kind === "asset") data.ownership = "company";
      if (kind === "appointment") { data.v = 2; if (!rec) { data.created_by = S.name; data.created_role = S.role; data.created_at = new Date().toISOString(); } }
      if (kind === "task" && S.role === "staff") data.status = "review";
      await mutate(() =>
        rpc("rwa2_save_record", {
          p: { id: formRecordId, kind, version: rec?.version, data },
        }),
      );
      if (kind === "appointment") await scheduleAppointmentPush(formRecordId, data, !rec);
    },
  );
  if (kind === "contract")
    modal.querySelector("[name=start_date]").onchange = (e) => {
      if (!id)
        modal.querySelector("[name=end_date]").value = endOfCycle(
          e.target.value,
        );
    };
  if (["customer", "lead"].includes(kind)) setupLocationPicker();
  if (kind === "contract" && (S.role === "sales" || salesPortal))
    setupSignature(d.signature_data || "");
  if (kind === "campaign") {
    const el = document.createElement("div");
    el.className = "hint full";
    modal.querySelector(".form-grid").append(el);
    const refresh = () => {
      try {
        const v = Object.fromEntries(new FormData(modal.querySelector("form"))),
          f = funding({
            mode: v.pricing_mode,
            budget: v.budget,
            total: v.total,
            value: v.value,
          });
        el.textContent = `ميزانية ${money(f.budget)} + أتعاب ${money(f.fee)} = إجمالي ${money(f.total)}`;
      } catch (e) {
        el.textContent = e.message;
      }
    };
    modal
      .querySelectorAll("input,select")
      .forEach((x) => x.addEventListener("input", refresh));
    refresh();
  }
}
function choosePost() {
  showModal(
    "تسجيل عملية",
    `<div class="actions">${Object.keys(opnames)
      .filter(
        (op) =>
          ![
            "reverse",
            "task_approve",
            "funding_reclass",
            "daily_payroll",
          ].includes(op),
      )
      .map((op) => action(op))
      .join("")}</div>`,
    () => {},
    "إغلاق",
  );
  modal.querySelector("button[type=submit]").hidden = true;
  modal.querySelectorAll("[data-action=post]").forEach(
    (b) =>
      (b.onclick = () => {
        modal.close();
        postForm(b.dataset.op);
      }),
  );
}
function postForm(op, preset = {}) {
  const operationId = uid(),
    reference = preset.reference_id,
    getref = get(reference);
  if (op === "task_approve") {
    preset.party_id = getref?.data.employee_id;
    preset.contract_id = getref?.data.contract_id;
  }
  let fields =
    input(
      "date",
      "التاريخ المحاسبي / تاريخ الحركة",
      [
        "salary_accrual",
        "time_accrual",
        "depreciation",
        "rent_accrual",
      ].includes(op)
        ? new Date(
            Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
          )
            .toISOString()
            .slice(0, 10)
        : today(),
      "date",
      true,
    ) +
    input(
      "note",
      "وصف العملية",
      preset.note || opnames[op],
      "text",
      true,
    );
  const hasAmount = ![
    "invoice",
    "recognize",
    "salary_accrual",
    "task_approve",
    "rent_accrual",
    "depreciation",
    "opening",
    "reverse",
    "ad_receipt",
    "ad_invoice",
    "time_accrual",
    "commission_accrual",
  ].includes(op);
  if (hasAmount)
    fields += input(
      "amount",
      op === "fx_transfer"
        ? "المبلغ بالليرة السورية"
        : "المبلغ بالدولار المحاسبي",
      preset.amount || "",
      "number",
      true,
    );
  if (
    ![
      "recognize",
      "invoice",
      "time_accrual",
      "commission_accrual",
      "credit_note",
      "salary_accrual",
      "task_approve",
      "rent_accrual",
      "depreciation",
      "opening",
      "reverse",
      "ad_fee",
      "ad_invoice",
      "ad_spend_funded",
      "funded_expense",
      "funder_transfer",
      "distribution_transfer",
      "distribution",
      "advance_apply",
      "allocate_credit",
    ].includes(op)
  )
    fields +=
      select(
        "cash_account",
        "حساب النقد",
        [
          ["cash_usd", "صندوق الدولار"],
          ["cash_syp", "صندوق السوري"],
          ["bank_usd", "البنك / البطاقة"],
        ],
        preset.cash_account || "cash_usd",
      ) +
      input(
        "rate",
        "ليرة لكل دولار (عند السوري)",
        op === "fx_transfer" ? "" : 1,
        "number",
        true,
      );
  if (
    [
      "receipt",
      "allocate_credit",
      "expense",
      "advance",
      "draw",
      "contribution",
      "partner_loan",
      "partner_repay",
      "customer_refund",
      "salary_accrual",
      "salary_payment",
      "advance_apply",
      "distribution_payment",
      "task_approve",
      "supplier_payment",
      "funder_transfer",
      "distribution_transfer",
    ].includes(op)
  ) {
    const po =
      op.startsWith("salary") ||
      ["advance", "advance_apply", "task_approve"].includes(op)
        ? opts("employee")
        : [
              "draw",
              "contribution",
              "partner_loan",
              "partner_repay",
              "distribution_payment",
            ].includes(op)
          ? opts("partner")
          : ["expense", "supplier_payment"].includes(op)
            ? [["", "بدون طرف"], ...parties()]
            : opts("customer");
    fields += select(
      "party_id",
      ["funder_transfer", "distribution_transfer"].includes(op)
        ? "العميل المستفيد"
        : "الطرف",
      po,
      preset.party_id || "",
    );
  }
  if (
    [
      "invoice",
      "recognize",
      "time_accrual",
      "credit_note",
      "receipt",
      "allocate_credit",
      "expense",
      "supplier_payment",
      "funder_transfer",
      "distribution_transfer",
    ].includes(op)
  )
    fields += select(
      "contract_id",
      "العقد",
      [
        "receipt",
        "expense",
        "supplier_payment",
        "funder_transfer",
        "distribution_transfer",
      ].includes(op)
        ? [["", "غير مخصص / تحويل كرصيد"], ...opts("contract")]
        : opts("contract"),
      preset.contract_id || "",
    );
  if (op === "receipt")
    fields += select(
      "allocation",
      "عند عدم تحديد عقد",
      [
        ["unallocated", "دفعة مقدمة غير مخصصة"],
        ["opening", "تسديد رصيد افتتاحي قديم"],
      ],
      "unallocated",
    );
  if (op === "recognize")
    fields +=
      select(
        "service",
        "الخدمة",
        [
          ["video", "فيديو"],
          ["design", "تصميم"],
          ["content", "كتابة محتوى"],
          ["service", "خدمة إضافية"],
        ],
        "video",
      ) +
      input("qty", "عدد الوحدات المسلمة", 1, "number", true) +
      input("late_reason", "سبب التسليم المتأخر عند انتهاء الفترة", "") +
      input("deliverable_id", "رقم المخرج / مرجع التسليم", uid(), "text", true);
  if (["expense", "funded_expense"].includes(op))
    fields +=
      select(
        "expense_account",
        "التصنيف",
        [
          ["operating_cost", "تشغيل واشتراكات"],
          ["transport_cost", "مواصلات وتنقل"],
          ["hospitality_cost", "قهوة وضيافة العملاء"],
          ["outsourced_service_cost", "خدمات خارجية / مستقل"],
          ["production_cost", "إنتاج / وجه إعلاني"],
          ["commission_cost", "عمولة مبيعات"],
          ["rent_cost", "إيجار مستحق"],
        ],
        preset.expense_account || "operating_cost",
      ) +
      input(
        "payee_name",
        "اسم المستفيد / مقدم الخدمة (اختياري)",
        preset.payee_name || "",
      ) +
      (op === "expense"
        ? select(
            "payer",
            "الدافع",
            [
              ["cash", "نقد الشركة"],
              ["partner", "دفع الشريك من جيبه"],
              ["supplier", "مورد غير مدفوع"],
            ],
            "cash",
          )
        : "");
  if (op === "asset_purchase")
    fields += select(
      "asset_id",
      "القطعة",
      opts("asset"),
      preset.asset_id || "",
    );
  if (op === "depreciation" || op === "rent_accrual")
    fields += select(
      "reference_id",
      "السجل",
      opts(op === "depreciation" ? "asset" : "lease"),
      reference || "",
    );
  if (op.startsWith("ad_"))
    fields += select(
      "campaign_id",
      "الحملة",
      opts("campaign"),
      preset.campaign_id || "",
    );
  if (
    [
      "ad_spend_funded",
      "funded_expense",
      "funder_payment",
      "funder_transfer",
    ].includes(op)
  )
    fields += select(
      "funding_account_id",
      "حساب التمويل",
      opts("funding_account"),
      preset.funding_account_id || "",
    );
  if (op === "distribution_transfer")
    fields += select(
      "source_party_id",
      "الشريك صاحب الحصة",
      opts("partner"),
      preset.source_party_id || "",
    );
  if (op === "fx_transfer")
    fields += select(
      "direction",
      "الاتجاه",
      [
        ["usd_to_syp", "دولار إلى سوري"],
        ["syp_to_usd", "سوري إلى دولار"],
      ],
      "usd_to_syp",
    );
  if (op === "opening")
    fields += `<div class="full"><p class="hint">قيد افتتاحي متوازن. المبالغ بالدولار المحاسبي؛ نقد السوري يحتاج أيضاً مبلغه الأصلي. لا تضف الرصيد القديم ثانية.</p><div id="opening-lines">${openingRow()}${openingRow()}</div><button type="button" id="add-line" class="btn small">+ سطر</button></div>`;
  if (op === "commission_accrual")
    fields += select(
      "reference_id",
      "القبض المؤهل للعمولة",
      S.journals
        .filter((j) => j.op === "receipt" && j.payload.contract_id)
        .map((j) => [j.id, j.date + " · " + j.note]),
      reference || "",
    );
  if (op === "reverse")
    fields += select(
      "reference_id",
      "القيد الأصلي",
      S.journals
        .filter((x) => x.op !== "reverse")
        .map((j) => [j.id, j.date + " · " + j.note]),
      reference || "",
    );
  let hint = "الخادم يتحقق من الصلاحية والفترة والتوازن ومنع تكرار العملية.";
  if (op === "invoice") hint = "إثبات مطالبة العميل يقابلها إيراد مؤجل.";
  if (op === "recognize") hint = "التسليم يثبت الإيراد المكتسب ضمن كمية العقد.";
  if (op === "ad_invoice")
    hint =
      "يثبت على العميل مبلغ المنصة مع أتعاب التمويل، دون إدخال نقد إلى الصندوق.";
  if (op === "ad_spend_funded")
    hint =
      "ينقل مبلغ المنصة من التزام الحملة إلى حساب صاحب البطاقة؛ أتعاب الشركة تبقى منفصلة.";
  if (op === "funder_transfer")
    hint =
      "يخفض مستحق صاحب البطاقة ويغطي عقداً محدداً أو ينشئ رصيداً للعميل المستفيد. لا يغيّر الصندوق.";
  if (op === "distribution_transfer")
    hint =
      "يخفض حصة الربح المستحقة للشريك ويحولها لخدمة أو رصيد عميل، مع بقاء المصدر موثقاً.";
  if (op === "distribution")
    hint = "توزيع معتمد فقط من ربح مقفل ومتاح بعد مراجعة الالتزامات.";
  showModal(
    opnames[op],
    `<div class="form-grid">${fields}</div><div class="hint">${hint}</div>`,
    async (v) => {
      const p = { ...preset, ...v, id: operationId, op };
      if (op === "draw" && owner() && p.party_id === MY_PARTY()?.id) {
        const bx = cashBoxes(S), w = bx?.model === 2 ? ownerWallet(bx) : null;
        if (w && Number(p.amount) > w.available && !confirm(`المتاح إلك هالدورة ${w.available.toFixed(2)}$ بس، وإنت عم تسحب ${Number(p.amount).toFixed(2)}$.\nالزيادة بتنخصم من حصتك آخر الدورة. أكيد بدك تكمّل؟`)) throw Error("انلغى السحب");
      }
      if (op === "opening") {
        p.lines = [...modal.querySelectorAll(".opening-row")]
          .map((el) => ({
            account: el.querySelector("[data-field=account]").value,
            debit: Number(el.querySelector("[data-field=debit]").value),
            credit: Number(el.querySelector("[data-field=credit]").value),
            party_id: el.querySelector("[data-field=party]").value || null,
            asset_id: el.querySelector("[data-field=asset]").value || null,
            native_amount:
              el.querySelector("[data-field=native]").value || null,
            currency:
              el.querySelector("[data-field=account]").value === "cash_syp"
                ? "SYP"
                : null,
          }))
          .filter((x) => x.debit || x.credit);
        if (round(p.lines.reduce((s, x) => s + x.debit - x.credit, 0)) !== 0)
          throw Error("المدين والدائن غير متساويين");
      }
      await mutate(() => rpc("rwa2_post", { p }));
    },
  );
  const cashSelect = modal.querySelector("[name=cash_account]"),
    rateInput = modal.querySelector("[name=rate]");
  if (cashSelect && rateInput && op !== "fx_transfer") {
    rateInput.closest("label").hidden = cashSelect.value !== "cash_syp";
    cashSelect.onchange = () => {
      const sy = cashSelect.value === "cash_syp";
      rateInput.closest("label").hidden = !sy;
      rateInput.value = sy ? "" : 1;
    };
  }
  if (op === "opening")
    modal.querySelector("#add-line").onclick = () =>
      modal
        .querySelector("#opening-lines")
        .insertAdjacentHTML("beforeend", openingRow());
}
function openingRow() {
  return `<div class="opening-row" style="border-top:1px solid var(--line);padding:12px 0"><div class="split-line"><select data-field="account" aria-label="الحساب">${S.accounts
    .filter(
      (a) => !["income", "expense"].includes(a.kind) && a.code !== "funder_due",
    )
    .map((a) => `<option value="${a.code}">${esc(a.name)}</option>`)
    .join(
      "",
    )}</select><input data-field="debit" type="number" step="0.01" min="0" value="0" aria-label="مدين"><input data-field="credit" type="number" step="0.01" min="0" value="0" aria-label="دائن"></div><div class="split-line" style="margin-top:7px"><select data-field="party" aria-label="الطرف"><option value="">طرف إن وجد</option>${parties()
    .map(([v, t]) => `<option value="${v}">${esc(t)}</option>`)
    .join(
      "",
    )}</select><select data-field="asset" aria-label="القطعة"><option value="">قطعة إن وجدت</option>${opts(
    "asset",
  )
    .map(([v, t]) => `<option value="${v}">${esc(t)}</option>`)
    .join(
      "",
    )}</select><input data-field="native" type="number" step="0.01" placeholder="النقد الأصلي" aria-label="المبلغ الأصلي للعملة"></div></div>`;
}
async function handle(b) {
  const a = b.dataset.action;
  try {
    if (a === "nav") {
      view = b.dataset.view;
      selected = null;
      search = "";
      document.body.classList.remove("menu-open");
      render();
      window.scrollTo(0, 0);
    } else if (a === "menu") {
      const open = document.querySelector(".sidebar").classList.toggle("open");
      document.body.classList.toggle("menu-open", open);
    }
    else if (a === "privacy") {
      privateMoney = !privateMoney;
      render();
    } else if (a === "refresh") {
      // A manual refresh also retries the idempotent daily payroll sync. This
      // is useful after adding or editing a salaried employee during the day.
      sessionStorage.removeItem("riwaa-daily-" + today());
      await load(true);
    }
    else if (a === "customer") {
      selected = b.dataset.id;
      render();
    } else if (a === "back-customers") {
      selected = null;
      render();
    } else if (a === "record")
      recordForm(
        b.dataset.kind,
        b.dataset.id || "",
        b.dataset.customer ? { customer_id: b.dataset.customer } : {},
      );
    else if (a === "funding-new") fundingForm("",{customer_id:b.dataset.customer||"",fee_pct:get(b.dataset.customer)?.data.ad_fee_pct??25});
    else if (a === "funding-edit") fundingForm(b.dataset.id);
    else if (a === "funding-complete") fundingForm(b.dataset.id,{status:"closed"});
    else if (a === "funding-print") await printFunding(b.dataset.customer||"");
    else if (a === "doc-quote") quoteForm(b.dataset.id||"");
    else if (a === "doc-funding") fundingInvoiceForm(b.dataset.customer||"");
    else if (a === "contract-preview") contractPreview(b.dataset.id);
    else if (a === "contract-new") contractNew(b.dataset.customer || "");
    else if (a === "contract-sign") contractSign(b.dataset.id);
    else if (a === "contract-pdf") await contractPdf(b.dataset.id);
    else if (a === "contract-cancel") { const c = get(b.dataset.id); if (c && confirm("إلغاء هالعقد قبل التوقيع؟")) await mutate(() => rpc("rwa2_save_record", { p: { id: c.id, kind: "contract", version: c.version, data: { ...c.data, status: "cancelled" } } })); }
    else if (a === "convert-lead") {
      const lead = get(b.dataset.id),
        customerId = uid(),
        data = {
          name: lead.data.name,
          phone: lead.data.phone,
          profession: lead.data.profession,
          instagram: lead.data.instagram,
          facebook: lead.data.facebook,
          latitude: lead.data.latitude,
          longitude: lead.data.longitude,
          status: "active",
          note: `محوّل من فرصة: ${lead.data.source || "مبيعات"}`,
        };
      await mutate(() =>
        rpc("rwa2_save_record", {
          p: { id: customerId, kind: "customer", data },
        }),
      );
      recordForm("contract", "", { customer_id: customerId });
    }
    else if (a === "close-cycle1") {
      const cyc = profitCycle(S);
      if (cyc.no !== 1) throw Error("الدورة 1 مسكّرة أصلاً");
      showModal("اعتماد إغلاق الدورة 1", `<p>الدورة 1 من <b>2026-11-02</b> حتى <b>${today()}</b>. ربحها المعتمد <b>${m(CYCLE1_SUMMARY.profit)}</b>.</p><p>بعد الإغلاق: كل زبون جديد، أو تجديد باقة، أو راتب، بيروح عالدورة 2. باقات الدورة 1 اللي لسا عليها مصاري بتضل تابعة للدورة 1 لحد ما تنقبض.</p>`, async () => {
        const entry = { no: 1, start: CYCLE1_SUMMARY.start, end: today(), items: cyc.items, revenue: CYCLE1_SUMMARY.revenue, expenses: CYCLE1_SUMMARY.expenses, profit: CYCLE1_SUMMARY.profit, packages_profit: null, funding_profit: null, partner_pct: 35, partner_share: CYCLE1_SUMMARY.partner, owner_share: CYCLE1_SUMMARY.owner, settled_at: today(), settled_by: S.name, note: "إغلاق يدوي بأرقام التسوية المتفق عليها 18/12/2026" };
        await mutate(() => rpc("rwa2_save_record", { p: { id: cyc.config?.id || uid(), kind: "config", version: cyc.config?.version || 0, data: { ...(cyc.config?.data || {}), key: "profit_cycles", name: "دورات الأرباح", cycles: [...cyc.closed, entry] } } }));
      }, "اعتماد الإغلاق");
    }
    else if (a === "cycle-end") {
      const bx = cashBoxes(S), k = Number(b.dataset.cycle);
      if (bx.settle && bx.settle.left > 0.005) throw Error("لازم تتصفّى الدورة " + bx.settle.cycle + " أول قبل ما تنهي الدورة " + k);
      const e = cycleEstimate(k), me = MY_PARTY(), ay = records("partner").find((x) => x !== me);
      showModal("إنهاء الدورة " + k, `<p>${e.packages} باقة · الأرقام تقديرية حتى لو لسا ما انقبض كلشي.</p><div class="row"><span>الدخل (أسعار الباقات + أجور الحملات)</span><b>${m(e.revenue)}</b></div><div class="row"><span>المصاريف والرواتب</span><b>${m(e.expenses)}</b></div><div class="row"><span><b>الربح</b></span><b>${m(e.profit)}</b></div><div class="row"><span>راتب محمد 10%</span><b>${m(e.salary)}</b></div><div class="row"><span>محفظة محمد 55%</span><b>${m(e.owner)}</b></div><div class="row"><span>أيهم 35%</span><b>${m(e.partner)}</b></div><h3>الآلة الحاسبة: قديش بدكن تحطّوا برأس المال؟</h3><div class="form-grid">${input("capital", "المبلغ لرأس المال", "0", "number", true)}${input("end", "تاريخ نهاية الدورة", today(), "date", true)}</div><p class="hint" id="calc-hint">بينقسم 55 / 35 من محفظة محمد وحصة أيهم. الراتب ما بينمسّ.</p>`, async (v) => {
        const cap = round(Number(v.capital) || 0), myPart = round(cap * 55 / 90), ayPart = round(cap - myPart);
        const cfg = bx.config, hist = [...(cfg.data.history || [])];
        if (bx.settle && !hist.some((h) => h.cycle === bx.settle.cycle)) hist.push({ ...(cfg.data.settlement?.summary || (bx.settle.cycle === 1 ? CYCLE1_SUMMARY : {})), cycle: bx.settle.cycle, status: "closed" });
        const summary = { cycle: k, start: bx.from, end: v.end, revenue: e.revenue, expenses: e.expenses, profit: e.profit, salary: e.salary, owner: round(e.owner - myPart), partner: round(e.partner - ayPart), capital: cap };
        const data = { ...cfg.data, history: hist, active_cycle: k + 1, settlement: { cycle: k, since: v.end, summary, partners: [ay && { party_id: ay.id, name: ay.data.name, amount: summary.partner }, me && { party_id: me.id, name: me.data.name, amount: round(summary.owner + e.salary) }].filter(Boolean), capital: cap } };
        await mutate(() => rpc("rwa2_save_record", { p: { id: cfg.id, kind: "config", version: cfg.version, data } }));
      }, "إنهاء الدورة");
      const calc = () => { const c = Number(modal.querySelector("[name=capital]").value) || 0, my = round(c * 55 / 90); modal.querySelector("#calc-hint").textContent = `محمد بيدفع ${money(my)} من محفظته · أيهم بيدفع ${money(round(c - my))} من حصته · الراتب ما بينمسّ`; };
      modal.querySelector("[name=capital]").addEventListener("input", calc);
    }
    else if (a === "cycle-finalize") {
      const bx = cashBoxes(S), cfg = bx.config, k = Number(b.dataset.cycle), act = bx.active, st = bx.settle, me = MY_PARTY();
      const cash = round(bx.cycles?.[k] || 0), carry = (st?.partners || []).filter((p) => p.left > 0.005), over = (st?.partners || []).filter((p) => p.party_id === me?.id && p.paid - Number(p.amount) > 0.005).map((p) => round(p.paid - Number(p.amount)))[0] || 0;
      const capLeft = st?.capital?.left || 0;
      const lines = [carry.map((p) => `<li><b>${esc(p.name)}</b> إلو لسا ${m(p.left)} من حصتو، بيترحّل عالدورة ${act}.</li>`).join(""), over ? `<li>إنت سحبت ${m(over)} زيادة عن حصتك، بينضافوا على دينك المؤجّل لرأس المال.</li>` : "", Math.abs(cash) > 0.005 ? `<li>صندوق الدورة ${k} فيه ${m(cash)}، ${cash < 0 ? "بينسدّ من صندوق الدورة " + act : "بينتقل لصندوق الدورة " + act}، فبيتسكّر على صفر.</li>` : "", capLeft > 0.005 ? `<li>رأس المال إلو لسا ${m(capLeft)} من الدورة ${k}، بينحسب عالدورة ${act}.</li>` : ""].join("");
      showModal("تصفية الدورة " + k, `<p>التصفية بتسكّر الدورة ${k} نهائياً وبتحطها بتاريخ الشركة.</p>${lines ? `<ul class="plain-list">${lines}</ul>` : ""}`, async () => {
        const hist = (cfg.data.history || []).filter((h) => h.cycle !== k), t = today();
        hist.push({ ...(cfg.data.settlement?.summary || (k === 1 ? CYCLE1_SUMMARY : { cycle: k })), cycle: k, status: "closed", finalized: t, carried: carry.map((p) => ({ party_id: p.party_id, name: p.name, amount: p.left })), cash_moved: cash, owner_overdraw: over, capital_left: capLeft });
        const transfers = [...(cfg.data.transfers || [])];
        if (Math.abs(cash) > 0.005) { const amt = Math.abs(cash), [a1, a2] = cash < 0 ? [act, k] : [k, act]; transfers.push({ date: t, from: "packages", to: "capital", amount: amt, cycle: a1, note: `تصفية الدورة ${k}: من صندوق الدورة ${a1}` }, { date: t, from: "capital", to: "packages", amount: amt, cycle: a2, note: `تصفية الدورة ${k}: لصندوق الدورة ${a2}` }); }
        const carry_in = { ...(cfg.data.carry_in || {}), [act]: [...((cfg.data.carry_in || {})[act] || []), ...carry.map((p) => ({ party_id: p.party_id, name: p.name, amount: p.left, from_cycle: k })), ...(capLeft > 0.005 ? [{ capital: true, amount: capLeft, from_cycle: k }] : [])] };
        const ayham = carry.find((p) => p.party_id !== me?.id);
        const owner_plan = { ...(cfg.data.owner_plan || {}), ...(ayham ? { ayham_first: ayham.left } : {}) };
        const data = { ...cfg.data, history: hist.sort((x, y) => x.cycle - y.cycle), active_cycle: cfg.data.active_cycle || k + 1, settlement: null, transfers, carry_in, owner_plan, owner_deferred_debt: round(Number(cfg.data.owner_deferred_debt || 0) + over) };
        await mutate(() => rpc("rwa2_save_record", { p: { id: cfg.id, kind: "config", version: cfg.version, data } }));
      }, "تصفية نهائية");
    }
    else if (a === "appt-filter") { apptFilter = b.dataset.type; render(); }
    else if (a === "enable-push") { await enablePush(); render(); }
    else if (a === "appt-done") {
      const r = get(b.dataset.id);
      await mutate(() => rpc("rwa2_save_record", { p: { id: r.id, kind: "appointment", version: r.version, data: { ...r.data, status: "closed" } } }));
      await scheduleAppointmentPush(r.id, { ...r.data, status: "closed" }, false);
    }
    else if (a === "box-cycle") {
      boxCycle = Number(b.dataset.cycle);
      render();
    }
    else if (a === "boxes-v2") {
      const cfg = records("config").find((r) => r.data.key === "cash_boxes"), mo = today().slice(0, 7), now = ledger(S, mo);
      const partners = records("partner"), me = MY_PARTY(), ay = partners.find((x) => x !== me);
      showModal("تفعيل الصندوقين", `<p>من اليوم في صندوقين بس. البطاقة تسكّرت، وصندوق الحملات صار رأس مال.</p><div class="form-grid">${input("date", "تاريخ البداية", today(), "date", true)}${input("packages", "صندوق الباقات (الكاش اللي معك)", String(round(now.usd + now.bank)), "number", true)}${input("capital", "صندوق رأس المال (كاش فيه هلّق)", "0", "number", true)}</div><h3>باقي من تسكير الدورة 1 (بالترتيب)</h3><div class="form-grid">${input("ay", "لأيهم", "234.54", "number", true)}${input("me", "لمحفظة محمد", "200.01", "number", true)}${input("cap", "لرأس المال", "360.73", "number", true)}${input("deferred", "دين مؤجّل على محمد لرأس المال", "174.13", "number", true)}</div><p class="hint">هاد بيغيّر طريقة عرض الصناديق بس. ما بيمسح ولا بيعدّل أي قيد.</p>`, async (v) => {
        const data = { key: "cash_boxes", model: 2, legacy: cfg ? cfg.data : null, opening: { date: v.date, packages: round(Number(v.packages)), capital: round(Number(v.capital)) }, transfers: [], owner_deferred_debt: round(Number(v.deferred) || 0), settlement: { cycle: 1, partners: [ay && { party_id: ay.id, name: ay.data.name, amount: round(Number(v.ay)) }, me && { party_id: me.id, name: me.data.name, amount: round(Number(v.me)) }].filter(Boolean), capital: round(Number(v.cap)) } };
        await mutate(() => rpc("rwa2_save_record", { p: { id: cfg?.id || uid(), kind: "config", version: cfg?.version || 0, data } }));
      }, "تفعيل");
    }
    else if (a === "box-transfer") {
      const cfg = records("config").find((r) => r.data.key === "cash_boxes");
      if (!cfg) throw Error("ما في مطابقة صناديق محفوظة");
      const two = cfg.data.model === 2, opt = Object.entries(BOX_NAMES).filter(([k]) => two ? ["packages", "capital"].includes(k) : k !== "capital");
      showModal("نقل بين الصناديق", `<div class="form-grid">${select("from", "من", opt, two ? "packages" : "campaigns")}${select("to", "إلى", opt, two ? "capital" : "packages")}${input("amount", "المبلغ بالدولار", "", "number", true)}${two ? (() => { const bx = cashBoxes(S), open = [bx.settling, bx.active].filter(Boolean); return select("cycle", "من صندوق أي دورة", open.map((n) => [String(n), "الدورة " + n]), String(boxCycle || open[0])); })() : ""}${select("loan", "نوعها", [["0", "نقل نهائي"], ["1", "استلاف — لازم يرجع"]], "0")}${input("date", "التاريخ", today(), "date", true)}<label class="full">ليش؟<textarea name="note"></textarea></label></div><p class="hint">النقل بيغيّر توزيع الصناديق بس. الصندوق والبطاقة ما بيتحرّكوا.</p>`, async (v) => {
        const data = boxTransferData(cfg, { from: v.from, to: v.to, amount: Number(v.amount), note: v.note, date: v.date, loan: v.loan === "1" });
        if (two) { const bx = cashBoxes(S); data.transfers[data.transfers.length - 1].cycle = Number(v.cycle || bx.settling || bx.active); }
        await mutate(() => rpc("rwa2_save_record", { p: { id: cfg.id, kind: "config", version: cfg.version, data } }));
      }, "حفظ النقل");
    }
    else if (a === "cycle-move") {
      const cyc = profitCycle(S), journals = (b.dataset.journals || "").split(",").filter(Boolean);
      await mutate(() => rpc("rwa2_save_record", { p: { id: cyc.config?.id || uid(), kind: "config", version: cyc.config?.version || 0, data: moveCostsData(cyc, journals, Number(b.dataset.to)) } }));
    }
    else if (a === "cycle-settle") {
      const cyc = profitCycle(S);
      if (!cyc.ready) throw Error("لسا في باقات أو حملات مفتوحة بالدورة");
      showModal("اعتماد دورة الأرباح", `<p>الدورة من <b>${esc(cyc.start)}</b> حتى <b>${esc(cyc.end)}</b>.</p><div class="row"><span>ربح الباقات</span><b>${m(cyc.packages.profit)}</b></div><div class="row"><span>ربح التمويل</span><b>${m(cyc.funding.profit)}</b></div><div class="row"><span>الربح الكلي</span><b>${m(cyc.profit)}</b></div><div class="row"><span>محمد ${100 - cyc.pct}%</span><b>${m(cyc.owner)}</b></div><div class="row"><span>أيهم ${cyc.pct}%</span><b>${m(cyc.partner)}</b></div><p class="hint">الاعتماد بيثبّت أرقام الدورة وبيبلّش دورة جديدة من بكرا. ما بيدفع ولا بيحرّك أي مبلغ من الصندوق.</p>`, async () => {
        const data = settleCycle(cyc, { by: S.name });
        await mutate(() => rpc("rwa2_save_record", { p: { id: cyc.config?.id || uid(), kind: "config", version: cyc.config?.version || 0, data } }));
      }, "اعتماد الدورة");
    }
    else if (a === "accrue-commission") {
      const employee = get(b.dataset.employee),
        summary = (S.sales_summary || []).find(
          (x) => x.employee_id === employee.id && x.month === month,
        );
      showModal(
        "اعتماد عمولة المبيعات",
        `<div class="hint">سيتم إثبات عمولات المقبوضات المرتبطة بعقود ${esc(employee.data.name)} خلال ${esc(month)} فقط، مع تجاهل أي قبض سبق إثبات عمولته.</div><div class="money-grid"><div><small>المبيعات المقبوضة</small><b>${m(summary?.collected_sales || 0)}</b></div><div><small>النسبة</small><b>${esc(summary?.commission_pct ?? employee.data.commission_pct ?? 10)}%</b></div><div><small>العمولة المتوقعة</small><b>${m(summary?.commission_expected || 0)}</b></div></div>`,
        () =>
          mutate(() =>
            rpc("rwa2_accrue_sales_commissions", {
              p_employee: employee.id,
              p_month: month,
            }),
          ),
        "اعتماد القيود",
      );
    }
    else if (a === "choose-post") choosePost();
    else if (a === "quick-expense")
      postForm("expense", {
        expense_account: b.dataset.category,
        note: b.dataset.label,
      });
    else if (a === "request-withdrawal") {
      const partner = records("partner").find((p) => p.id === S.person_id),
        l = ledger(S, month),
        requests = records("withdrawal_request"),
        available = partner
          ? Math.max(0, -l.balance("distribution_due", partner.id))
          : 0,
        pending = requests
          .filter(
            (x) =>
              x.data.status === "pending" &&
              x.data.partner_id === partner?.id,
          )
          .reduce((sum, x) => sum + Number(x.data.amount || 0), 0),
        maximum = round(Math.max(0, available - pending));
      showModal(
        "طلب سحب الحصة",
        `<div class="hint">المتاح لطلب جديد ${m(maximum)}. الطلب لا ينقص الصندوق حتى يؤكد المالك الدفع.</div><div class="form-grid">${input("month", "شهر الحصة", month, "month", true)}${input("amount", "المبلغ بالدولار", maximum, "number", true)}${input("note", "ملاحظة", "سحب الحصة الشهرية")}</div>`,
        (v) =>
          mutate(() =>
            rpc("rwa2_request_withdrawal", {
              p: { id: uid(), month: v.month, amount: v.amount, note: v.note },
            }),
          ),
      );
    } else if (a === "approve-withdrawal") {
      const request = get(b.dataset.id);
      showModal(
        "تأكيد دفع حصة الشريك",
        `<div class="hint">سيُخصم ${m(request?.data.amount)} من الحساب المختار ويُقفل الطلب. نفّذها فقط بعد تسليم المبلغ فعلياً.</div><div class="form-grid">${input("date", "تاريخ الدفع", today(), "date", true)}${select("cash_account", "حساب الدفع", [["cash_usd", "صندوق الدولار"], ["bank_usd", "البنك / البطاقة"]], "cash_usd")}</div>`,
        (v) =>
          mutate(() =>
            rpc("rwa2_approve_withdrawal", {
              p: {
                request_id: b.dataset.id,
                journal_id: uid(),
                date: v.date,
                cash_account: v.cash_account,
              },
            }),
          ),
        "تأكيد الدفع",
      );
    }
    else if (a === "post")
      postForm(
        b.dataset.op,
        Object.fromEntries(
          ["party", "contract", "reference", "campaign", "asset", "funding"]
            .filter((k) => b.dataset[k])
            .map((k) => [k + "_id", b.dataset[k]]),
        ),
      );
    else if (a === "report") {
      report = b.dataset.report;
      render();
    } else if (a === "print") window.print();
    else if (a === "export-json")
      download(
        JSON.stringify(S, null, 2),
        "riwaa-v2-" + today() + ".json",
        "application/json",
      );
    else if (a === "csv") {
      const l = ledger(S, month);
      download(
        "\ufeff" +
          [
            ["التاريخ", "الوصف", "الحساب", "مدين", "دائن", "الطرف"],
            ...l.lines.map((x) => [
              x.date,
              x.note,
              S.accounts.find((a) => a.code === x.account)?.name,
              x.debit,
              x.credit,
              name(x.party_id),
            ]),
          ]
            .map((row) =>
              row
                .map((v) => '"' + String(v ?? "").replace(/"/g, '""') + '"')
                .join(","),
            )
            .join("\n"),
        "riwaa-ledger-" + month + ".csv",
        "text/csv",
      );
    } else if (a === "journal") {
      const j = S.journals.find((x) => x.id === b.dataset.id);
      showModal(
        "تفصيل القيد",
        `<p>${esc(j.note)} · ${j.date}</p>${table(
          ["الحساب", "مدين", "دائن"],
          j.lines.map(
            (x) =>
              `<tr><td>${esc(S.accounts.find((a) => a.code === x.account)?.name)}</td><td>${m(x.debit)}</td><td>${m(x.credit)}</td></tr>`,
          ),
        )}${owner() && j.op !== "reverse" ? action("reverse", "قيد عكسي", "reference", j.id) : ""}`,
        () => {
          modal.close();
        },
        "إغلاق",
      );
      modal
        .querySelector("[data-action=post]")
        ?.addEventListener("click", () => {
          modal.close();
          postForm("reverse", { reference_id: j.id });
        });
    } else if (a === "close-period") {
      const closed = S.periods.some((p) => p.month === month && p.closed);
      showModal(
        closed ? "إعادة فتح الفترة" : "إقفال الفترة",
        `<p>${month}</p><div class="hint">${closed ? "إعادة الفتح تُسجل باسمك في سجل التدقيق." : "تأكد من اكتمال فواتير وتسليمات وأجور ومصاريف الفترة ومطابقة الجرد. لن تُقبل قيود جديدة فيها بعد الإقفال."}</div>`,
        () =>
          mutate(() =>
            rpc("rwa2_close_period", { p_month: month, p_close: !closed }),
          ),
      );
    } else if (a === "rent-opening") {
      const p = records("partner"),
        o = p.find((x) => x.data.name.includes("محمد")),
        y = p.find((x) => x.data.name.includes("أيهم"));
      showModal(
        "افتتاح الإيجار المتبقي",
        `<div class="hint">اعتماد منفعة إيجار1,600$ مقابل مساهمة محمد1,040$ وأيهم560$، بعد أن يدفع أيهم تسويته لمحمد. هذا القيد لا يضيف نقداً ولا يسجل مصروف الشهر. لا تعتمده قبل تأكيد التسوية والتاريخ.</div>${input("date", "تاريخ الدخول", "2026-11-01", "date", true)}`,
        (v) =>
          mutate(() =>
            rpc("rwa2_post", {
              p: {
                id: uid(),
                op: "opening",
                date: v.date,
                note: "افتتاح منفعة الإيجار المتبقي بعد تسوية دخول الشريك",
                lines: [
                  { account: "prepaid_rent", debit: 1600, credit: 0 },
                  {
                    account: "capital",
                    debit: 0,
                    credit: 1040,
                    party_id: o.id,
                  },
                  { account: "capital", debit: 0, credit: 560, party_id: y.id },
                ],
              },
            }),
          ),
      );
    } else if (a === "member") {
      showModal(
        "صلاحية النسخة الجديدة",
        select(
          "role",
          "الدور",
          [
            ["partner", "شريك — عرض مالي"],
            ["finance", "محاسب — عمليات مالية"],
            ["sales", "مبيعات — فرص ومواعيد"],
            ["staff", "موظف — مهامه فقط"],
          ],
          "staff",
        ) +
          select(
            "person_id",
            "ربط السجل",
            [["", "بدون ربط"], ...opts("employee"), ...opts("partner")],
            "",
          ) +
          select(
            "enabled",
            "الوصول",
            [
              ["true", "فعال"],
              ["false", "موقوف"],
            ],
            "true",
          ),
        (v) =>
          mutate(() =>
            rpc("rwa2_set_member", {
              p_user: b.dataset.user,
              p_role: v.role,
              p_person: v.person_id || null,
              p_active: v.enabled === "true",
            }),
          ),
      );
    } else if (a === "logout") {
      if (realtime) {
        await sb.removeChannel(realtime);
        realtime = null;
      }
      await sb.auth.signOut();
      S = { records: [], journals: [], accounts: [], periods: [] };
      selected = null;
      login();
    }
  } catch (e) {
    toast(e.message, true);
  }
}
function bind() {
  app.querySelectorAll('[data-funding-filter]').forEach(el=>el.addEventListener('change',e=>{fundingFilters[e.target.dataset.fundingFilter]=e.target.value;if(e.target.dataset.fundingFilter==='customer')fundingFilters.page='';render();}));
  app
    .querySelectorAll("[data-action]")
    .forEach((b) => (b.onclick = () => handle(b)));
  app.querySelector("#month")?.addEventListener("change", (e) => {
    month = e.target.value;
    render();
  });
  app.querySelector("#account")?.addEventListener("change", (e) => {
    account = e.target.value;
    render();
  });
  app.querySelector("#search")?.addEventListener("input", (e) => {
    search = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const el = app.querySelector("#search");
    el?.focus();
    el?.setSelectionRange(pos, pos);
  });
}
function download(text, name, type) {
  const u = globalThis.URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  globalThis.URL.revokeObjectURL(u);
}
function login() {
  const title = salesPortal ? "بوابة فريق المبيعات" : "دفتر رواء الجديد",
    description = salesPortal
      ? "العملاء، المواعيد، العقود، ونتائجك الشهرية بمكان واحد."
      : "ادخل بحسابك الحالي. المالية محفوظة بصلاحيات مستقلة.",
    legacy = salesPortal
      ? ""
      : '<p style="margin-top:18px"><a href="../dashboard/">فتح النسخة السابقة ↗</a></p>';
  app.innerHTML = `<section class="card login ${salesPortal ? "sales-login" : ""}"><img src="../dashboard/riwa-logo.png" alt="رواء"><h1>${title}</h1><p class="muted">${description}</p><form id="loginform"><label for="email">البريد الإلكتروني<input id="email" type="email" name="email" autocomplete="email" required></label><label for="password">كلمة المرور<input id="password" type="password" name="password" autocomplete="current-password" required></label><div class="error" id="loginerror" role="alert"></div><button class="btn primary" type="submit">${salesPortal ? "دخول لمساحة المبيعات" : "تسجيل الدخول"}</button></form>${legacy}</section>`;
  app.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter;
    b.disabled = true;
    try {
      const v = Object.fromEntries(new FormData(e.target)),
        r = await sb.auth.signInWithPassword(v);
      if (r.error) throw r.error;
      await load(true);
    } catch (err) {
      app.querySelector("#loginerror").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
function blocked(error) {
  const msg=authErrorMessage(error), issue=authIssue(error);
  app.innerHTML = `<section class="card login"><h1>${salesPortal ? "بوابة فريق المبيعات" : "الوصول للدفتر"}</h1><p class="error" style="margin:20px 0" role="alert">${esc(msg)}</p><div class="actions" style="justify-content:center;flex-wrap:wrap">${btn("إعادة المحاولة","retry","","primary")}${sb && issue ? btn("تجديد جلسة الدخول","renew-session") + btn("العودة لتسجيل الدخول","local-signin") : ""}</div>${salesPortal ? "" : '<p style="margin-top:18px"><a href="../dashboard/">النسخة السابقة</a></p>'}</section>`;
  app.querySelector('[data-action="retry"]').onclick=()=>sb?load(true):location.reload();
  app.querySelector('[data-action="renew-session"]')?.addEventListener('click',async()=>{
    app.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      const fresh=await sb.auth.refreshSession();
      if(fresh.error) throw fresh.error;
      if(!fresh.data?.session){login();return;}
      await load(true);
    } catch(e){blocked(e);}
    finally{app.querySelectorAll('button').forEach(b=>b.disabled=false);}
  });
  app.querySelector('[data-action="local-signin"]')?.addEventListener('click',async()=>{
    app.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      const {error}=await sb.auth.signOut({scope:'local'});
      if(error){blocked(error);return;}
      if(realtime){await sb.removeChannel(realtime);realtime=null;}
      S={records:[],journals:[],accounts:[],periods:[]};
      selected=null;
      login();
    } catch(e){blocked(e);}
    finally{app.querySelectorAll('button').forEach(b=>b.disabled=false);}
  });
}
function startEvents() {
  if (realtime || !S.role) return;
  realtime = sb
    .channel("rwa2-operations")
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "rwa2_revision",
        filter: "id=eq.1",
      },
      (event) => {
        if (Number(event.new.revision) <= Number(S.revision || 0)) return;
        if (busy || modal.open) {
          pendingUpdate = true;
          return;
        }
        load();
      },
    )
    .subscribe();
}
modal.addEventListener("close", () => {
  if (pendingUpdate) {
    pendingUpdate = false;
    queueMicrotask(() => load());
  }
});
chan.onmessage = () => {
  if (S.role && !busy && !modal.open) load();
};
document.addEventListener("visibilitychange", () => {
  if (
    document.visibilityState === "visible" &&
    S.role &&
    !modal.open &&
    Date.now() - lastLoad > 30000
  )
    load();
});
try {
  const { createClient } = await import(
    "https://esm.sh/@supabase/supabase-js@2.116.0"
  );
  sb = createClient(URL, KEY);
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  if (data.session) await load(true);
  else login();
} catch (e) {
  blocked(e);
}
