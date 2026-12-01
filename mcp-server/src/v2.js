/* Riwaa v2 (double-entry) tools.
   Every call goes to the Supabase RPCs used by dashboard-v2 and runs as the
   signed-in owner: the OAuth bearer token from the MCP request is forwarded,
   so rwa2.role(), period locks, balance checks and the partnership journals
   all apply exactly as they do in the dashboard. The service role is never
   used here. */
import crypto from 'node:crypto';
import { z } from 'zod/v4';
import { printLink } from './doclink.js';

const SERVICES = ['video', 'design', 'content', 'service'];
const CASH = ['cash_usd', 'cash_syp', 'bank_usd'];

const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const uuid = () => crypto.randomUUID();
const round = v => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
export const damascusToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/* Same rule as dashboard-v2/core.mjs endOfCycle: one month after start, minus a day. */
export function endOfCycle(start) {
  const [y, m, d] = start.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const next = new Date(Date.UTC(y, m, Math.min(d, last)));
  next.setUTCDate(next.getUTCDate() - 1);
  return next.toISOString().slice(0, 10);
}

export function makeRpc(token) {
  return async function rpc(name, args = {}) {
    if (!token) throw new Error('v2 tools need the owner OAuth sign-in (a static MCP_AUTH_TOKEN cannot act as a dashboard user).');
    const anon = process.env.SUPABASE_ANON_KEY;
    if (!anon) throw new Error('SUPABASE_ANON_KEY is not configured on the connector.');
    const res = await fetch(`${process.env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: anon, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(args)
    });
    const body = await res.text();
    let data; try { data = body ? JSON.parse(body) : null; } catch { data = body; }
    if (!res.ok) throw new Error(`${name}: ${data?.message || data?.error || body || res.status}`);
    return data;
  };
}

const norm = v => String(v ?? '').trim().toLocaleLowerCase();
function resolve(snapshot, kinds, value, label) {
  const list = (snapshot.records || []).filter(r => kinds.includes(r.kind));
  const byId = list.find(r => r.id === value);
  if (byId) return byId;
  const q = norm(value);
  const exact = list.filter(r => norm(r.data?.name) === q);
  if (exact.length === 1) return exact[0];
  const partial = exact.length ? exact : list.filter(r => norm(r.data?.name).includes(q));
  if (partial.length === 1) return partial[0];
  if (!partial.length) throw new Error(`${label} not found: ${value}`);
  throw new Error(`${label} is ambiguous: ${partial.slice(0, 8).map(r => `${r.data?.name} (${r.id})`).join(', ')}`);
}

function summary(r, snapshot) {
  const d = r.data || {};
  const nameOf = id => (snapshot.records || []).find(x => x.id === id)?.data?.name;
  const base = { id: r.id, kind: r.kind, version: r.version, name: d.name, status: d.status };
  if (r.kind === 'customer') return { ...base, phone: d.phone, service_mode: d.service_mode || 'package' };
  if (r.kind === 'employee') return { ...base, role: d.role, pay_type: d.pay_type, rate: d.rate, start_date: d.start_date, end_date: d.end_date || null };
  if (r.kind === 'contract') return { ...base, customer_id: d.customer_id, customer: nameOf(d.customer_id), type: d.type, price: d.price, items: d.items, start_date: d.start_date, end_date: d.end_date, monthly_recurring: !!d.monthly_recurring };
  return { ...base, data: d };
}

function balances(snapshot, kind, id) {
  const lines = (snapshot.journals || []).flatMap(j => (j.lines || []));
  const bal = (account, key = 'party_id') => round(lines.filter(l => l.account === account && l[key] === id).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0));
  if (kind === 'customer') return { receivable_due: bal('receivable'), customer_credit: -bal('customer_credit'), deferred_revenue: -bal('deferred') };
  if (kind === 'employee') return { wages_owed: -bal('wages_due'), advance_outstanding: bal('advance') };
  if (kind === 'contract') return { receivable_due: bal('receivable', 'contract_id'), deferred_revenue: -bal('deferred', 'contract_id') };
  return {};
}

/* Profit cycles (see dashboard-v2/core.mjs profitCycle): the current cycle number is the number
   of settled cycles + 1; a new customer/package/campaign stores the chosen one as profit_cycle. */
export const cycleNo = (snapshot, which = 'current') => (((snapshot.records || []).find(r => r.kind === 'config' && r.data?.key === 'profit_cycles')?.data?.cycles || []).length + 1) + (which === 'next' ? 1 : 0);
const cycleField = z.enum(['current', 'next']).optional().describe('Profit cycle for a NEW item: current (default) or next — ask the owner which one when opening a new customer, package or campaign');

const confirmField = z.boolean().describe('Must be true only after the user explicitly confirmed these exact details in chat');
const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD, defaults to today in Damascus');
const opId = z.string().uuid().optional().describe('Optional operation id; reuse the same id when retrying so the server treats it as a duplicate, not a second entry');

export function registerV2Tools(server, { token }) {
  const rpc = makeRpc(token);
  const snapshot = () => rpc('rwa2_snapshot');
  const post = async (p) => {
    const result = await rpc('rwa2_post', { p });
    return { ...result, operation: p };
  };
  const needConfirm = (what) => text({ needsConfirmation: true, message: `Read back ${what} to the user and call again with confirmed: true only after they say yes.` });

  server.registerTool('v2_list', {
    title: 'List dashboard records (v2)',
    description: 'List customers, contracts, employees or partners from the dashboard-v2 double-entry store (what the owner sees at riwaa.me). Use this to resolve names to ids before any v2 write. Set include_balances for receivable/credit/wages balances.',
    inputSchema: {
      kind: z.enum(['customer', 'contract', 'employee', 'partner']),
      query: z.string().optional().describe('Name filter (substring, case-insensitive); for contracts also matches the customer name'),
      status: z.string().optional().describe('e.g. active, closed, draft'),
      include_balances: z.boolean().default(false)
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ kind, query, status, include_balances }) => {
    const s = await snapshot();
    const nameOf = id => (s.records || []).find(x => x.id === id)?.data?.name;
    let list = (s.records || []).filter(r => r.kind === kind);
    if (status) list = list.filter(r => r.data?.status === status);
    if (query) list = list.filter(r => norm(r.data?.name).includes(norm(query)) || (kind === 'contract' && norm(nameOf(r.data?.customer_id)).includes(norm(query))));
    return text({ role: s.role, count: list.length, records: list.map(r => ({ ...summary(r, s), ...(include_balances ? { balances: balances(s, kind, r.id) } : {}) })) });
  });

  server.registerTool('v2_list_journals', {
    title: 'List posted journals (v2)',
    description: 'List recent posted operations (invoice, recognize, receipt, salary_payment, advance, reverse...) from dashboard-v2, newest first. Use to find a journal id before reversing it.',
    inputSchema: {
      op: z.string().optional(),
      party: z.string().optional().describe('Customer/employee/partner id or name'),
      contract_id: z.string().uuid().optional(),
      limit: z.number().int().min(1).max(100).default(20)
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ op, party, contract_id, limit }) => {
    const s = await snapshot();
    const reversed = new Set((s.journals || []).filter(j => j.reversal_of).map(j => j.reversal_of));
    const partyId = party ? resolve(s, ['customer', 'employee', 'partner'], party, 'Party').id : null;
    const list = (s.journals || []).filter(j => (!op || j.op === op)
      && (!partyId || j.payload?.party_id === partyId || (j.lines || []).some(l => l.party_id === partyId))
      // Reversal journals carry only reference_id in their payload; their lines keep the contract_id.
      && (!contract_id || j.payload?.contract_id === contract_id || (j.lines || []).some(l => l.contract_id === contract_id)))
      .slice().reverse().slice(0, limit)
      .map(j => ({ id: j.id, op: j.op, date: j.date, note: j.note, reversal_of: j.reversal_of || null, reversed: reversed.has(j.id), lines: j.lines }));
    return text({ count: list.length, journals: list });
  });

  server.registerTool('v2_save_customer', {
    title: 'Create or update a customer (v2)',
    description: 'Create a dashboard-v2 customer, or update one when id is given (only the fields you pass change). service_mode: package (content packages) or ads_only (ad funding only).',
    inputSchema: {
      id: z.string().uuid().optional().describe('Existing customer id to update; omit to create'),
      name: z.string().optional(),
      phone: z.string().optional(),
      profession: z.string().optional(),
      instagram: z.string().optional(),
      facebook: z.string().optional(),
      service_mode: z.enum(['package', 'ads_only']).optional(),
      status: z.enum(['active', 'pending', 'draft', 'paused', 'closed', 'cancelled']).optional(),
      note: z.string().optional(),
      cycle: cycleField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ id, cycle, ...fields }) => {
    const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    let version = 0, data = { status: 'active', service_mode: 'package' };
    if (id) {
      const s = await snapshot();
      const rec = (s.records || []).find(r => r.id === id && r.kind === 'customer');
      if (!rec) throw new Error(`Customer not found: ${id}`);
      version = rec.version; data = rec.data;
    } else if (!patch.name) throw new Error('name is required for a new customer');
    else patch.profit_cycle = cycleNo(await snapshot(), cycle);
    const rid = id || uuid();
    const result = await rpc('rwa2_save_record', { p: { id: rid, kind: 'customer', version, data: { ...data, ...patch } } });
    return text({ ...result, created: !id });
  });

  server.registerTool('v2_create_contract', {
    title: 'Create a contract / package (v2)',
    description: 'Create an active dashboard-v2 contract for a customer. Price is the sum of qty × rate. end_date defaults to one cycle (start + 1 month − 1 day), as in the dashboard. Creating it does not bill: post v2_invoice afterwards.',
    inputSchema: {
      customer: z.string().describe('Customer id or name'),
      name: z.string().describe('Contract / package name'),
      type: z.enum(['package', 'units', 'project', 'retainer']).default('package'),
      items: z.array(z.object({ service: z.enum(SERVICES), qty: z.number().positive(), rate: z.number().min(0) })).min(1).describe('One line per service: video, design, content, service'),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      monthly_recurring: z.boolean().optional(),
      note: z.string().optional(),
      cycle: cycleField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    const s = await snapshot();
    const customer = resolve(s, ['customer'], a.customer, 'Customer');
    const price = round(a.items.reduce((t, i) => t + round(i.qty * i.rate), 0));
    const data = {
      name: a.name, customer_id: customer.id, type: a.type, items: a.items, price,
      start_date: a.start_date, end_date: a.end_date || endOfCycle(a.start_date),
      status: 'active', partnership_eligible: true, partnership_start_date: a.start_date,
      sales_employee_id: '', commission_pct: 0, note: a.note || '', profit_cycle: a.cycle ? cycleNo(s, a.cycle) : Math.max(cycleNo(s), Number(customer.data?.profit_cycle || 0)),
      ...(a.monthly_recurring !== undefined ? { monthly_recurring: a.monthly_recurring } : {})
    };
    const result = await rpc('rwa2_save_record', { p: { id: uuid(), kind: 'contract', version: 0, data } });
    return text({ ...result, customer: customer.data.name, contract: data });
  });

  server.registerTool('v2_invoice', {
    title: 'Invoice a contract (v2)',
    description: 'Post op invoice: bills the full contract price to the customer as receivable against deferred revenue. Money-recording: requires confirmed: true.',
    inputSchema: { contract_id: z.string().uuid(), date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    if (!a.confirmed) return needConfirm('the contract, its price and the date');
    return text(await post({ id: a.operation_id || uuid(), op: 'invoice', date: a.date || damascusToday(), note: a.note || 'إصدار فاتورة', contract_id: a.contract_id }));
  });

  server.registerTool('v2_record_delivery', {
    title: 'Record a delivery against a contract (v2)',
    description: 'Post op recognize: units delivered (video/design/content/service) move from deferred to earned revenue. The contract must be invoiced first. Money-recording: requires confirmed: true.',
    inputSchema: {
      contract_id: z.string().uuid(),
      service: z.enum(SERVICES),
      qty: z.number().positive().default(1),
      deliverable_id: z.string().optional().describe('Unique delivery reference; defaults to a new id'),
      late_reason: z.string().optional().describe('Required by the server when the date is after the contract end'),
      date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    if (!a.confirmed) return needConfirm('the contract, service, quantity and date');
    return text(await post({
      id: a.operation_id || uuid(), op: 'recognize', date: a.date || damascusToday(), note: a.note || 'تسليم خدمة',
      contract_id: a.contract_id, service: a.service, qty: a.qty, late_reason: a.late_reason || '', deliverable_id: a.deliverable_id || uuid()
    }));
  });

  server.registerTool('v2_record_receipt', {
    title: 'Record money received from a customer (v2)',
    description: 'Post op receipt. With contract_id the payment settles that contract’s receivable; without it the money is held as unallocated customer credit (or allocation opening pays an old opening balance). amount is in the cash account’s currency: SYP for cash_syp (rate = SYP per 1 USD), USD otherwise. Records the event only; it does not move money. Requires confirmed: true.',
    inputSchema: {
      customer: z.string().describe('Customer id or name'),
      amount: z.number().positive(),
      cash_account: z.enum(CASH).default('cash_usd'),
      rate: z.number().positive().optional().describe('SYP per 1 USD; required for cash_syp'),
      contract_id: z.string().uuid().optional(),
      allocation: z.enum(['unallocated', 'opening']).default('unallocated'),
      date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    if (a.cash_account === 'cash_syp' && !a.rate) throw new Error('rate (SYP per USD) is required for cash_syp');
    const s = await snapshot();
    const customer = resolve(s, ['customer'], a.customer, 'Customer');
    if (a.contract_id) {
      const c = (s.records || []).find(r => r.id === a.contract_id && r.kind === 'contract');
      if (!c || c.data.customer_id !== customer.id) throw new Error('That contract does not belong to this customer');
    }
    if (!a.confirmed) return needConfirm(`customer ${customer.data.name}, amount, cash account, contract and date`);
    return text(await post({
      id: a.operation_id || uuid(), op: 'receipt', date: a.date || damascusToday(), note: a.note || 'قبض من عميل',
      amount: a.amount, cash_account: a.cash_account, rate: a.cash_account === 'cash_syp' ? a.rate : 1,
      party_id: customer.id, contract_id: a.contract_id || '', allocation: a.contract_id ? 'unallocated' : a.allocation
    }));
  });

  server.registerTool('v2_pay_employee', {
    title: 'Pay an employee salary or advance (v2)',
    description: 'salary_payment pays wages already owed (cannot exceed wages due); advance gives a cash advance to be deducted later. amount in the cash account’s currency. Records the event only. Requires confirmed: true.',
    inputSchema: {
      employee: z.string().describe('Employee id or name'),
      op: z.enum(['salary_payment', 'advance']),
      amount: z.number().positive(),
      cash_account: z.enum(CASH).default('cash_usd'),
      rate: z.number().positive().optional().describe('SYP per 1 USD; required for cash_syp'),
      date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    if (a.cash_account === 'cash_syp' && !a.rate) throw new Error('rate (SYP per USD) is required for cash_syp');
    const s = await snapshot();
    const emp = resolve(s, ['employee'], a.employee, 'Employee');
    if (!a.confirmed) return needConfirm(`employee ${emp.data.name}, ${a.op}, amount, cash account and date`);
    return text(await post({
      id: a.operation_id || uuid(), op: a.op, date: a.date || damascusToday(), note: a.note || (a.op === 'advance' ? 'سلفة موظف' : 'دفع راتب'),
      amount: a.amount, cash_account: a.cash_account, rate: a.cash_account === 'cash_syp' ? a.rate : 1, party_id: emp.id
    }));
  });

  server.registerTool('v2_reverse', {
    title: 'Reverse a posted journal (v2)',
    description: 'Post op reverse: an equal and opposite entry that cancels a journal (posted journals are never edited or deleted). Dependent entries must be reversed first (e.g. receipts and deliveries before their invoice). Owner only. Requires confirmed: true.',
    inputSchema: { journal_id: z.string().uuid(), date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
  }, async (a) => {
    if (!a.confirmed) return needConfirm('which journal will be reversed');
    return text(await post({ id: a.operation_id || uuid(), op: 'reverse', date: a.date || damascusToday(), note: a.note || 'قيد عكسي', reference_id: a.journal_id }));
  });

  registerFundingTools(server, { rpc, snapshot, post, needConfirm });
  registerDocumentTools(server, { snapshot });

  server.registerTool('v2_move_salary_cycle', {
    title: 'Charge a month of salary to the next (or current) profit cycle (v2)',
    description: 'Salaries are monthly and come out of the current profit cycle. When the owner says a salary was paid from the NEXT cycle money, move that employee salary cost for that month to the next cycle (to: next), or back (to: current). Only changes the cycle report (config profit_cycles.journal_cycles); no journal is posted or edited. Requires confirmed: true.',
    inputSchema: {
      employee: z.string().describe('Employee id or name'),
      month: z.string().regex(/^\d{4}-\d{2}$/).describe('Salary month YYYY-MM'),
      to: z.enum(['next', 'current']).default('next'),
      confirmed: confirmField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    const s = await snapshot();
    const emp = resolve(s, ['employee'], a.employee, 'Employee');
    const reversed = new Set((s.journals || []).filter(j => j.reversal_of).map(j => j.reversal_of));
    const journals = (s.journals || []).filter(j => String(j.date).startsWith(a.month) && !reversed.has(j.id) && !j.reversal_of
      && (j.lines || []).some(l => l.account === 'salary_cost' && l.party_id === emp.id && !l.contract_id && !l.campaign_id));
    if (!journals.length) throw new Error(`No salary cost for ${emp.data.name} in ${a.month}`);
    const amount = round(journals.flatMap(j => j.lines).filter(l => l.account === 'salary_cost' && l.party_id === emp.id).reduce((t, l) => t + Number(l.debit) - Number(l.credit), 0));
    const cfg = (s.records || []).find(r => r.kind === 'config' && r.data?.key === 'profit_cycles');
    const no = cycleNo(s), target = a.to === 'next' ? no + 1 : no;
    if (!a.confirmed) return needConfirm(`moving ${emp.data.name}'s ${a.month} salary (${amount} USD, ${journals.length} entries) to cycle ${target} (${a.to})`);
    const map = { ...(cfg?.data?.journal_cycles || {}) };
    for (const j of journals) { if (target === no) delete map[j.id]; else map[j.id] = target; }
    const data = { ...(cfg?.data || {}), key: 'profit_cycles', name: 'دورات الأرباح', cycles: cfg?.data?.cycles || [], journal_cycles: map };
    const result = await rpc('rwa2_save_record', { p: { id: cfg?.id || uuid(), kind: 'config', version: cfg?.version || 0, data } });
    return text({ ...result, employee: emp.data.name, month: a.month, amount, entries: journals.length, cycle: target });
  });
}

/* Managed ad funding — the same records and RPC as the dashboard's
   "متابعة التمويل" workspace (rwa2_save_funding_campaign). Active = monitored
   only; closing books one ad_completed receivable (spend + fee%).
   Prepaid customers: reserve_credit + planned_budget holds budget + fee% of the
   customer's unallocated credit while active (computed, no journal). On close
   the RPC settles the campaign receivable from that credit in the same
   completion journal, so reversing it restores the credit. */
const FUNDING_STATUS = ['active', 'pending', 'draft', 'closed', 'cancelled'];

export function fundingReserve(d) {
  if (!d || !d.managed_funding || !d.reserve_credit || d.status !== 'active') return 0;
  const b = round(d.planned_budget ?? 0), p = Number(d.fee_pct ?? 0);
  return b > 0 && Number.isFinite(p) ? round(b + round(b * p / 100)) : 0;
}

/* Customer prepaid credit, what active reserved campaigns hold, and what is left. */
export function customerCredit(snapshot, customerId, exceptCampaign = null) {
  const credit = round(0 - (snapshot.journals || []).flatMap(j => j.lines || [])
    .filter(l => l.account === 'customer_credit' && l.party_id === customerId)
    .reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0));
  const reserved = round((snapshot.records || []).filter(r => r.kind === 'campaign' && r.id !== exceptCampaign && r.data?.customer_id === customerId)
    .reduce((s, r) => s + fundingReserve(r.data), 0));
  return { credit, reserved, available: round(credit - reserved) };
}

export function fundingView(snapshot, r) {
  const d = r.data || {};
  const journals = (snapshot.journals || []).filter(j => j.payload?.campaign_id === r.id || (j.lines || []).some(l => l.campaign_id === r.id));
  const recv = journals.flatMap(j => j.lines || []).filter(l => l.account === 'receivable' && l.campaign_id === r.id);
  const reversed = new Set((snapshot.journals || []).filter(j => j.reversal_of).map(j => j.reversal_of));
  const creditApplied = round(journals.filter(j => j.op === 'ad_completed' && !reversed.has(j.id))
    .flatMap(j => j.lines || []).filter(l => l.account === 'receivable' && l.campaign_id === r.id).reduce((s, l) => s + Number(l.credit), 0));
  const spent = round(d.observed_spend ?? d.spent ?? 0), pct = Number(d.fee_pct ?? 0);
  const closed = d.status === 'closed';
  return {
    id: r.id, version: r.version, name: d.name, customer_id: d.customer_id,
    customer: (snapshot.records || []).find(x => x.id === d.customer_id)?.data?.name,
    page: d.page_name || d.page_reference || '', platform: d.platform, status: d.status,
    ad_date: d.ad_date || null, end_date: d.end_date || null, observed_on: d.observed_on || null, billing_date: d.billing_date || null,
    spent, fee_pct: pct, fee: closed ? round(spent * pct / 100) : 0, total: closed ? round(spent + round(spent * pct / 100)) : 0,
    planned_budget: round(d.planned_budget ?? 0), reserve_credit: Boolean(d.reserve_credit), reserved: fundingReserve(d), credit_applied: creditApplied,
    due: round(recv.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)), note: d.note || ''
  };
}

function registerFundingTools(server, { rpc, snapshot, post, needConfirm }) {
  const campaigns = s => (s.records || []).filter(r => r.kind === 'campaign' && r.data?.managed_funding);

  server.registerTool('v2_list_funding', {
    title: 'List ad funding campaigns (v2)',
    description: 'List managed ad-funding campaigns from the dashboard funding workspace with spend, fee %, fee, total and outstanding due. Filter by customer, page, status (active, closed, pending, draft, cancelled) or ad month.',
    inputSchema: {
      customer: z.string().optional().describe('Customer id or name'),
      page: z.string().optional().describe('Page name substring'),
      status: z.enum(FUNDING_STATUS).optional(),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('Ad month YYYY-MM'),
      unpaid_only: z.boolean().default(false)
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async (a) => {
    const s = await snapshot();
    const cid = a.customer ? resolve(s, ['customer'], a.customer, 'Customer').id : null;
    const list = campaigns(s).map(r => fundingView(s, r)).filter(v => (!cid || v.customer_id === cid)
      && (!a.page || norm(v.page).includes(norm(a.page))) && (!a.status || v.status === a.status)
      && (!a.month || String(v.ad_date || '').startsWith(a.month)) && (!a.unpaid_only || v.due > 0))
      .sort((x, y) => String(y.ad_date || '').localeCompare(String(x.ad_date || '')));
    const sum = k => round(list.reduce((t, v) => t + Number(v[k] || 0), 0));
    return text({ count: list.length, totals: { closed_spend: round(list.filter(v => v.status === 'closed').reduce((t, v) => t + v.spent, 0)), fee: sum('fee'), total: sum('total'), due: sum('due') }, campaigns: list });
  });

  server.registerTool('v2_save_funding', {
    title: 'Add, update or close an ad funding campaign (v2)',
    description: 'Create or update a managed ad-funding campaign exactly like the dashboard funding form. status active = tracked only (no receivable); with reserve: true and budget, budget + fee_pct% is held (محجوز) from the customer prepaid unallocated credit and shown as reserved/available. status closed = the ad ended: books spend + fee_pct% as the customer receivable once; after that the amounts are locked (correct with v2_reverse). Pass id to update/close an existing campaign (other fields keep their current values). Closing requires confirmed: true.',
    inputSchema: {
      id: z.string().uuid().optional().describe('Existing campaign id; omit to create'),
      customer: z.string().optional().describe('Customer id or name (required on create)'),
      name: z.string().optional().describe('Ad description, e.g. "شركة هيلمان — 28 نوفمبر"'),
      page_name: z.string().optional(),
      platform: z.enum(['Facebook', 'Instagram', 'Meta']).optional(),
      status: z.enum(FUNDING_STATUS).optional(),
      ad_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Date shown on the ad card / start'),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Only when known; requires status closed'),
      observed_spend: z.number().min(0).optional().describe('Current (active) or final (closed) spend in USD'),
      fee_pct: z.number().min(0).max(100).optional().describe('Defaults to the customer ad_fee_pct or 25'),
      budget: z.number().min(0).optional().describe('Planned ad budget in USD (e.g. lifetime budget). Needed for reserve'),
      reserve: z.boolean().optional().describe('Hold budget + fee_pct% from the customer prepaid credit while active. On close the real spend + fee is settled from that credit (only this campaign receivable, never contract dues)'),
      observed_on: dateField,
      billing_date: dateField.describe('Posting date of the receivable when closing; defaults to today'),
      note: z.string().optional().describe('Source notes: views, reach, messages, daily budget...'),
      cycle: cycleField,
      confirmed: z.boolean().default(false).describe('Required true to close (book) a campaign, only after the user confirmed spend, fee and date')
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ id, customer, confirmed, budget, reserve, cycle, ...f }) => {
    if (budget !== undefined) f.planned_budget = budget;
    if (reserve !== undefined) f.reserve_credit = reserve;
    const s = await snapshot();
    const rec = id ? campaigns(s).find(r => r.id === id) : null;
    if (id && !rec) throw new Error(`Funding campaign not found: ${id}`);
    const patch = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined));
    let data = rec ? { ...rec.data } : { status: 'active', platform: 'Meta', observed_spend: 0, observed_on: damascusToday() };
    if (customer) data.customer_id = resolve(s, ['customer'], customer, 'Customer').id;
    if (!rec) data.profit_cycle = cycle ? cycleNo(s, cycle) : Math.max(cycleNo(s), Number((s.records || []).find(r => r.id === data.customer_id)?.data?.profit_cycle || 0));
    if (!data.customer_id) throw new Error('customer is required');
    if (data.fee_pct === undefined && patch.fee_pct === undefined) data.fee_pct = (s.records || []).find(r => r.id === data.customer_id)?.data?.ad_fee_pct ?? 25;
    data = { ...data, ...patch, managed_funding: true };
    if (!data.observed_on) data.observed_on = damascusToday();
    const closing = data.status === 'closed' && rec?.data?.status !== 'closed';
    if (!data.billing_date || (closing && !patch.billing_date)) data.billing_date = damascusToday();
    if (data.reserve_credit && data.status === 'active' && !(Number(data.planned_budget) > 0)) throw new Error('reserve needs a positive budget');
    const v = fundingView(s, { id: id || 'new', version: rec?.version || 0, data });
    const wallet = customerCredit(s, data.customer_id, id || null);
    const free = Math.max(0, wallet.available);
    const settle = closing && data.reserve_credit ? round(Math.min(v.total, free)) : 0;
    if (closing && !confirmed) return needConfirm(`closing "${data.name}": spend ${v.spent} + ${v.fee_pct}% fee ${v.fee} = ${v.total} USD posted on ${data.billing_date}`
      + (data.reserve_credit ? `; ${settle} USD settled from prepaid credit (reservation released), ${round(v.total - settle)} USD left due` : ''));
    const rid = id || uuid();
    const result = await rpc('rwa2_save_funding_campaign', { p: { id: rid, version: rec?.version || 0, data } });
    const reserved = round(wallet.reserved + fundingReserve(data));
    return text({ ...result, id: rid, created: !id, campaign: { ...v, id: rid },
      customer_credit: { credit: closing ? round(wallet.credit - Number(result?.credit_applied ?? settle)) : wallet.credit, reserved, available: round((closing ? wallet.credit - Number(result?.credit_applied ?? settle) : wallet.credit) - reserved) } });
  });

  server.registerTool('v2_record_funding_payment', {
    title: 'Record money received for ad funding (v2)',
    description: 'Post op ad_payment against one closed funding campaign (cannot exceed its outstanding due). To settle several campaigns, call once per campaign — list them with v2_list_funding unpaid_only. Records the event only. Requires confirmed: true.',
    inputSchema: {
      campaign_id: z.string().uuid(),
      amount: z.number().positive(),
      cash_account: z.enum(CASH).default('cash_usd'),
      rate: z.number().positive().optional().describe('SYP per 1 USD; required for cash_syp'),
      date: dateField, note: z.string().optional(), operation_id: opId, confirmed: confirmField
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async (a) => {
    if (a.cash_account === 'cash_syp' && !a.rate) throw new Error('rate (SYP per USD) is required for cash_syp');
    const s = await snapshot();
    const rec = campaigns(s).find(r => r.id === a.campaign_id);
    if (!rec) throw new Error(`Funding campaign not found: ${a.campaign_id}`);
    const v = fundingView(s, rec);
    if (!a.confirmed) return needConfirm(`payment for "${v.name}" (${v.customer}, due ${v.due} USD): amount, cash account and date`);
    return text(await post({
      id: a.operation_id || uuid(), op: 'ad_payment', date: a.date || damascusToday(), note: a.note || 'قبض مطالبة حملة',
      amount: a.amount, cash_account: a.cash_account, rate: a.cash_account === 'cash_syp' ? a.rate : 1, campaign_id: a.campaign_id
    }));
  });
}

/* Printable documents (read-only). The tool assembles the same input the dashboard
   passes to documents.mjs and returns a riwaa.me/dashboard-v2/print.html link whose
   fragment carries it; the page renders with fundingInvoiceDocument / quoteDocument.
   Nothing is posted and the link needs no sign-in. */
const SERVICE_NAMES = { video: 'فيديو', design: 'تصميم', content: 'كتابة محتوى', service: 'خدمة إضافية' };

export function invoiceRows(snapshot, customerId, { ids = null, filter = 'unpaid' } = {}) {
  const reversed = new Set((snapshot.journals || []).filter(j => j.reversal_of).map(j => j.reversal_of));
  const list = (snapshot.records || []).filter(r => r.kind === 'campaign' && r.data?.managed_funding && r.data.customer_id === customerId);
  if (ids) for (const id of ids) {
    const r = list.find(x => x.id === id);
    if (!r) throw new Error(`Campaign ${id} is not a funding campaign of this customer`);
    if (r.data.status !== 'closed') throw new Error(`Campaign "${r.data.name}" is not closed; only finished campaigns go on an invoice`);
  }
  return list.filter(r => r.data.status === 'closed' && (!ids || ids.includes(r.id))).map(r => {
    const v = fundingView(snapshot, r);
    const booked = round((snapshot.journals || []).filter(j => j.op === 'ad_completed' && !reversed.has(j.id) && !j.reversal_of)
      .flatMap(j => j.lines || []).filter(l => l.account === 'receivable' && l.campaign_id === r.id).reduce((s, l) => s + Number(l.debit), 0));
    return { id: r.id, name: v.name, page: v.page || 'اسم الصفحة غير محدد', date: v.ad_date || '', spent: v.spent, fee_pct: v.fee_pct, fee: v.fee, total: v.total, booked, paid: round(Math.max(0, booked - v.due)), due: v.due, source_status: r.data.source_status || '' };
  }).filter(x => ids || filter === 'closed' || x.due > 0)
    .sort((a, b) => a.page.localeCompare(b.page, 'ar') || b.date.localeCompare(a.date));
}

export function fundingInvoiceInput(rows, { customer, title, number, issue_date, updated_date, type = 'رسائل', status_label = 'منتهية', deduct_paid = false, notes }) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.page)) groups.set(r.page, []);
    groups.get(r.page).push({ date: r.date, spent: r.spent, fee: r.fee, type, status: status_label === 'auto' ? (/paus/i.test(r.source_status) ? 'موقوفة' : 'منتهية') : status_label });
  }
  const pcts = [...new Set(rows.map(r => r.fee_pct))];
  const doc = { title: title || 'فاتورة تمويل الحملات', number: number || '', issue_date, updated_date: updated_date || '', customer, fee_pct: pcts.length === 1 ? pcts[0] : pcts.join('/'), paid: deduct_paid ? round(rows.reduce((s, r) => s + r.paid, 0)) : 0, groups: [...groups].map(([page, list]) => ({ page, rows: list })) };
  if (notes && notes.length) doc.notes = notes;
  const spend = round(rows.reduce((s, r) => s + r.spent, 0)), fee = round(rows.reduce((s, r) => s + r.fee, 0)), total = round(spend + fee);
  return { doc, totals: { campaigns: rows.length, spend, fee, total, paid: doc.paid, due: round(total - doc.paid) } };
}

export function quoteInput(snapshot, a) {
  let client = a.client, items = a.items, start = a.start, title = a.title, kind = a.kind;
  if (a.contract) {
    const c = resolve(snapshot, ['contract'], a.contract, 'Contract'), d = c.data || {};
    client = client || (snapshot.records || []).find(x => x.id === d.customer_id)?.data?.name;
    items = items || ((d.items || []).length ? d.items.map(i => ({ title: (SERVICE_NAMES[i.service] || i.service) + (Number(i.qty) > 1 ? ' × ' + i.qty : ''), desc: '', price: round(Number(i.qty || 1) * Number(i.rate || 0)) })) : [{ title: d.service_name || d.name || '', desc: '', price: Number(d.price || 0) }]);
    start = start || d.start_date; title = title || d.service_name || d.name; kind = kind || 'contract';
  }
  if (!client && a.customer) client = resolve(snapshot, ['customer', 'lead'], a.customer, 'Customer').data?.name;
  if (!client) throw new Error('Give contract, customer or client');
  if (!items || !items.length) throw new Error('items are required when no contract is given');
  kind = kind || 'quote';
  const doc = { kind, client, client_en: a.client_en || '', title: title || '', subtitle: a.subtitle || '', number: a.number || '', date: a.date, start: start || '', duration: a.duration || 'شهر واحد', validity: kind === 'quote' ? (a.validity || 'سبعة أيام من تاريخ الإصدار') : '', scope_note: a.scope_note || '', signatures: a.signatures !== false, items: items.map(i => ({ title: i.title || '', desc: i.desc || '', price: Number(i.price || 0) })) };
  if (a.terms) doc.terms = a.terms;
  return { doc, total: round(doc.items.reduce((s, i) => s + i.price, 0)) };
}

function registerDocumentTools(server, { snapshot }) {
  server.registerTool('v2_funding_invoice', {
    title: 'Printable ad-funding invoice (v2, read-only)',
    description: 'Build the dashboard\'s printable funding invoice for one customer and return a riwaa.me link that opens it ready to print / save as PDF. Uses each closed campaign\'s ledger fee so the total equals the booked receivable. Default: the customer\'s closed campaigns that still have a due; filter "closed" = all closed ones; or pass campaign_ids. Status label defaults to «منتهية» (paused campaigns count as finished). Never posts anything.',
    inputSchema: {
      customer: z.string().describe('Customer id or name'),
      campaign_ids: z.array(z.string().uuid()).optional().describe('Specific closed campaigns; overrides filter'),
      filter: z.enum(['unpaid', 'closed']).default('unpaid'),
      title: z.string().optional().describe('Default «فاتورة تمويل الحملات»'),
      number: z.string().optional(),
      issue_date: dateField,
      updated_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      status_label: z.enum(['منتهية', 'موقوفة', 'auto']).default('منتهية'),
      type: z.string().default('رسائل').describe('Campaign type column, e.g. رسائل / زيارات / متابعين'),
      deduct_paid: z.boolean().default(false).describe('Subtract payments (and prepaid credit) already applied to these campaigns'),
      notes: z.array(z.string()).optional().describe('Footer notes; omit for the default wording')
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async (a) => {
    const s = await snapshot();
    const cust = resolve(s, ['customer'], a.customer, 'Customer');
    const rows = invoiceRows(s, cust.id, { ids: a.campaign_ids || null, filter: a.filter });
    if (!rows.length) throw new Error(`No ${a.filter === 'unpaid' && !a.campaign_ids ? 'unpaid ' : ''}closed funding campaigns for ${cust.data.name}`);
    const issue = a.issue_date || damascusToday();
    const { doc, totals } = fundingInvoiceInput(rows, { ...a, customer: cust.data.name, issue_date: issue });
    const warnings = rows.filter(r => r.booked !== r.total).map(r => `"${r.name}": invoice line ${r.total} but booked receivable ${r.booked}`);
    return text({ read_only: true, url: await printLink('funding', doc, { today: issue }), expires_in_days: 30, customer: cust.data.name, totals, campaigns: rows.map(({ source_status, ...r }) => r), warnings });
  });

  server.registerTool('v2_quote_document', {
    title: 'Printable price quote or service agreement (v2, read-only)',
    description: 'Build the dashboard\'s printable quote («عرض سعر») or service agreement («عقد خدمات») and return a riwaa.me link that opens it ready to print / save as PDF. From an existing contract (items, client and start date come from it) or from explicit items for a customer/lead or a free-text client. Terms default to the studio\'s standard terms. Never posts anything.',
    inputSchema: {
      contract: z.string().optional().describe('Contract id or name'),
      customer: z.string().optional().describe('Customer or lead id or name'),
      client: z.string().optional().describe('Client name as printed (when not in the ledger)'),
      client_en: z.string().optional(),
      kind: z.enum(['quote', 'contract']).optional().describe('Default contract when a contract is given, else quote'),
      items: z.array(z.object({ title: z.string(), desc: z.string().optional(), price: z.number().min(0) })).optional(),
      title: z.string().optional(), subtitle: z.string().optional(), number: z.string().optional(),
      date: dateField, start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      duration: z.string().optional().describe('Default «شهر واحد»'),
      validity: z.string().optional().describe('Quotes only; default «سبعة أيام من تاريخ الإصدار»'),
      scope_note: z.string().optional(), terms: z.array(z.string()).optional(), signatures: z.boolean().default(true)
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async (a) => {
    const s = await snapshot();
    const date = a.date || damascusToday();
    const { doc, total } = quoteInput(s, { ...a, date });
    return text({ read_only: true, url: await printLink('quote', doc, { today: date }), expires_in_days: 30, kind: doc.kind, client: doc.client, total, items: doc.items });
  });
}
