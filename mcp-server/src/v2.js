/* Riwaa v2 (double-entry) tools.
   Every call goes to the Supabase RPCs used by dashboard-v2 and runs as the
   signed-in owner: the OAuth bearer token from the MCP request is forwarded,
   so rwa2.role(), period locks, balance checks and the partnership journals
   all apply exactly as they do in the dashboard. The service role is never
   used here. */
import crypto from 'node:crypto';
import { z } from 'zod/v4';

const SERVICES = ['video', 'design', 'content', 'service'];
// cash_funding_usd / cash_production_usd: the funding and production boxes (supabase-cash-boxes-running-funding-v1.sql)
const CASH = ['cash_funding_usd', 'cash_production_usd', 'cash_usd', 'cash_syp', 'bank_usd'];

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
      note: z.string().optional()
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ id, ...fields }) => {
    const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    let version = 0, data = { status: 'active', service_mode: 'package' };
    if (id) {
      const s = await snapshot();
      const rec = (s.records || []).find(r => r.id === id && r.kind === 'customer');
      if (!rec) throw new Error(`Customer not found: ${id}`);
      version = rec.version; data = rec.data;
    } else if (!patch.name) throw new Error('name is required for a new customer');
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
      note: z.string().optional()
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
      sales_employee_id: '', commission_pct: 0, note: a.note || '',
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
      cash_account: z.enum(CASH).optional().describe('Omit to let the server pick the box: contract or regular customer -> cash_production_usd, ads-only customer -> cash_funding_usd'),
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
}
