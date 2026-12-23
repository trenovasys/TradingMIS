import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { today } from '../common/dates';
import { Decimal, ZERO } from '../common/decimal';
import { date, int, money, n, Params, period, query, range, report, Row, search, text, totals } from './common';

async function customerPositions(db: EntityManager, p: Params) {
  const [filter, args] = search(p, 'c.name', 'c.code');
  const rows = await query(db, `select c.id as id, c.code as code, c.name as customer, c.type as type, c.phone as phone,
      c.credit_limit as credit_limit, c.opening_balance as opening,
      coalesce((select sum(s.total) from mis_sale s where s.customer_id = c.id), 0) as sales,
      coalesce((select sum(s.paid_at_sale) from mis_sale s where s.customer_id = c.id), 0)
        + coalesce((select sum(r.amount) from mis_receipt r where r.customer_id = c.id), 0) as payments,
      coalesce((select sum(x.total - x.refund_amount) from mis_sale_return x where x.customer_id = c.id), 0) as returns,
      coalesce((select sum(a.amount) from mis_party_adjustment a
        where a.party_type = 'CUSTOMER' and a.party_id = c.id), 0) as adjustments
    from mis_customer c where c.walk_in = false ${filter} order by c.name`, args);
  for (const r of rows) r.balance = n(r.opening).plus(n(r.sales)).minus(n(r.payments)).minus(n(r.returns)).plus(n(r.adjustments));
  return rows;
}

export async function customerBalances(db: EntityManager, p: Params) {
  const rows = await customerPositions(db, p);
  return report('customer-balances', 'Customer balances', 'As of today', [text('code', 'Code'), text('customer', 'Customer'),
    text('type', 'Type'), text('phone', 'Phone'), money('opening', 'Opening'), money('sales', 'Sales'),
    money('payments', 'Payments'), money('returns', 'Returns'), money('adjustments', 'Adjustments'), money('balance', 'Balance'),
    money('credit_limit', 'Credit limit')], rows,
  totals(rows, 'opening', 'sales', 'payments', 'returns', 'adjustments', 'balance'));
}

const DAY = 86_400_000;
const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const daysLate = (due: string) => Math.round((Date.parse(today()) - Date.parse(due)) / DAY);

async function openInvoices(db: EntityManager, customerId: string | null) {
  const rows = await query(db, `select s.customer_id as cid, c.name as customer, s.invoice_no as invoice, s.sale_date as dt,
      c.credit_days as days, (s.total - s.paid_amount - s.returned_amount) as outstanding
    from mis_sale s join mis_customer c on c.id = s.customer_id
    where (s.total - s.paid_amount - s.returned_amount) > 0 ${customerId ? 'and s.customer_id = ?' : ''}
    order by s.sale_date, s.id`, customerId ? [customerId] : []);
  return rows.map((r) => ({
    cid: String(r.cid), customer: r.customer, invoice: r.invoice, dt: r.dt as string,
    due: addDays(r.dt, Number(r.days)), outstanding: n(r.outstanding),
  }));
}

export async function receivables(db: EntityManager, p: Params) {
  const open = await openInvoices(db, null);
  const rows = (await customerPositions(db, p)).filter((r) => !n(r.balance).isZero());
  for (const r of rows) {
    const bucket: Decimal[] = [ZERO, ZERO, ZERO, ZERO, ZERO]; // not due, 1-30, 31-60, 61-90, 90+
    for (const i of open.filter((o) => o.cid === String(r.id))) {
      const late = daysLate(i.due);
      const at = late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
      bucket[at] = bucket[at].plus(i.outstanding);
    }
    const [notDue, late30, late60, late90, late90p] = bucket;
    Object.assign(r, {
      not_due: notDue, late_30: late30, late_60: late60, late_90: late90, late_90p: late90p,
      overdue: late30.plus(late60).plus(late90).plus(late90p),
    });
  }
  return report('receivables', 'Receivables (customer-wise)',
    'As of today. Overdue is counted from each invoice due date (invoice date + customer credit days)',
    [text('code', 'Code'), text('customer', 'Customer'), money('balance', 'Total receivable'), money('not_due', 'Not yet due'),
      money('late_30', '1-30 late'), money('late_60', '31-60 late'), money('late_90', '61-90 late'), money('late_90p', '90+ late'),
      money('overdue', 'Overdue')], rows,
    totals(rows, 'balance', 'not_due', 'late_30', 'late_60', 'late_90', 'late_90p', 'overdue'));
}

export async function overdue(db: EntityManager, p: Params) {
  const rows: Row[] = (await openInvoices(db, p.id))
    .map(({ customer, invoice, dt, due, outstanding }) => ({ customer, invoice, dt, due, days_late: daysLate(due), outstanding }))
    .filter((r) => r.days_late > 0)
    .sort((a, b) => b.days_late - a.days_late);
  return report('overdue', 'Outstanding / overdue invoices', 'As of today', [text('customer', 'Customer'),
    text('invoice', 'Invoice'), date('dt', 'Invoice date'), date('due', 'Due date'), int('days_late', 'Days overdue'),
    money('outstanding', 'Outstanding')], rows, totals(rows, 'outstanding'));
}

export async function customerPayments(db: EntityManager, p: Params) {
  const rows = await query(db, `select * from (
      select r.receipt_date as dt, r.receipt_no as ref, c.name as customer, r.method as method, r.reference as reference,
        a.name as account, r.amount as amount, 'Receipt' as kind, r.customer_id as cid
      from mis_receipt r join mis_customer c on c.id = r.customer_id join mis_account a on a.id = r.account_id
      union all
      select s.sale_date, s.invoice_no, c.name, s.payment_method, null, a.name, s.paid_at_sale, 'Paid at sale', s.customer_id
      from mis_sale s join mis_customer c on c.id = s.customer_id left join mis_account a on a.id = s.account_id
      where s.paid_at_sale > 0
    ) t where t.dt between ? and ? ${p.id ? 'and t.cid = ?' : ''} order by t.dt desc, t.ref desc`,
  [...range(p), ...(p.id ? [p.id] : [])]);
  return report('customer-payment-history', 'Customer payment history', period(p), [date('dt', 'Date'), text('ref', 'Reference'),
    text('customer', 'Customer'), text('kind', 'Kind'), text('method', 'Method'), text('reference', 'Cheque / ref'),
    text('account', 'Account'), money('amount', 'Amount')], rows, totals(rows, 'amount'));
}

export async function payables(db: EntityManager) {
  const rows = await query(db, `select s.code as code, s.name as supplier, s.country as country, s.opening_balance as opening,
      coalesce((select sum(h.payable_amount) from mis_shipment h where h.supplier_id = s.id), 0) as purchases,
      coalesce((select sum(x.amount) from mis_supplier_payment x where x.supplier_id = s.id), 0) as payments,
      coalesce((select sum(a.amount) from mis_party_adjustment a
        where a.party_type = 'SUPPLIER' and a.party_id = s.id), 0) as adjustments
    from mis_supplier s order by s.name`);
  for (const r of rows) r.balance = n(r.opening).plus(n(r.purchases)).minus(n(r.payments)).plus(n(r.adjustments));
  return report('payables', 'Supplier payables', 'Positive balance = amount we owe', [text('code', 'Code'),
    text('supplier', 'Supplier'), text('country', 'Country'), money('opening', 'Opening'),
    money('purchases', 'Payable on receipts'), money('payments', 'Payments'), money('adjustments', 'Adjustments'),
    money('balance', 'Balance')], rows, totals(rows, 'opening', 'purchases', 'payments', 'adjustments', 'balance'));
}

export async function supplierTransactions(db: EntityManager, p: Params) {
  const rows = await query(db, `select * from (
      select h.arrival_date as dt, h.shipment_no as ref, s.name as supplier, 'Stock received' as kind, h.total_cost as amount,
        h.payable_amount as payable, s.id as sid
      from mis_shipment h join mis_supplier s on s.id = h.supplier_id
      union all
      select x.payment_date, x.payment_no, s.name, 'Payment', x.amount, 0, s.id
      from mis_supplier_payment x join mis_supplier s on s.id = x.supplier_id
    ) t where t.dt between ? and ? ${p.id ? 'and t.sid = ?' : ''} order by t.dt desc, t.ref desc`,
  [...range(p), ...(p.id ? [p.id] : [])]);
  return report('supplier-transactions', 'Supplier transactions', period(p), [date('dt', 'Date'), text('ref', 'Reference'),
    text('supplier', 'Supplier'), text('kind', 'Kind'), money('amount', 'Amount'), money('payable', 'Added to payable')], rows,
  totals(rows, 'payable'));
}

export async function supplierPayments(db: EntityManager, p: Params) {
  const rows = await query(db, `select x.payment_date as dt, x.payment_no as ref, s.name as supplier, x.method as method,
      x.reference as reference, a.name as account, x.amount as amount
    from mis_supplier_payment x join mis_supplier s on s.id = x.supplier_id join mis_account a on a.id = x.account_id
    where x.payment_date between ? and ? ${p.id ? 'and s.id = ?' : ''} order by x.payment_date desc, x.id desc`,
  [...range(p), ...(p.id ? [p.id] : [])]);
  return report('supplier-payment-history', 'Supplier payment history', period(p), [date('dt', 'Date'), text('ref', 'Reference'),
    text('supplier', 'Supplier'), text('method', 'Method'), text('reference', 'Cheque / ref'), text('account', 'Account'),
    money('amount', 'Amount')], rows, totals(rows, 'amount'));
}

interface Entry { date: string; order: number; id: number; type: string; ref: string; desc: string; debit: Decimal; credit: Decimal }

/** Statement with an opening row and running balance. [creditNormal] for suppliers: positive means we owe. */
function statement(code: string, title: string, opening: Decimal, entries: Entry[], p: Params, creditNormal: boolean) {
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.id - b.id);
  const move = (e: Entry) => (creditNormal ? e.credit.minus(e.debit) : e.debit.minus(e.credit));
  let running = entries.filter((e) => p.from && e.date < p.from).reduce((s, e) => s.plus(move(e)), opening);
  const rows: Row[] = [{ date: p.from, type: 'Opening', ref: '', desc: 'Opening balance', debit: null, credit: null, balance: running }];
  let debit = ZERO, credit = ZERO;
  for (const e of entries) {
    if ((p.from && e.date < p.from) || (p.to && e.date > p.to)) continue;
    running = running.plus(move(e));
    debit = debit.plus(e.debit);
    credit = credit.plus(e.credit);
    rows.push({
      date: e.date, type: e.type, ref: e.ref, desc: e.desc,
      debit: e.debit.isZero() ? null : e.debit, credit: e.credit.isZero() ? null : e.credit, balance: running,
    });
  }
  return report(code, title,
    creditNormal ? 'Positive balance = amount we owe the supplier' : 'Positive balance = amount the customer owes us',
    [date('date', 'Date'), text('type', 'Type'), text('ref', 'Reference'), text('desc', 'Description'), money('debit', 'Debit'),
      money('credit', 'Credit'), money('balance', 'Balance')], rows, { debit, credit, balance: running });
}

const entry = (r: Row, order: number, type: string, ref: string, desc: string, debit: unknown, credit: unknown): Entry =>
  ({ date: r.d, order, id: Number(r.id), type, ref, desc, debit: n(debit), credit: n(credit) });
const via = (r: Row) => `(${r.method})${r.reference ? ` ref ${r.reference}` : ''}`;

export async function customerLedger(db: EntityManager, p: Params, customerId: string) {
  const [customer] = await query(db, 'select name, opening_balance from mis_customer where id = ?', [customerId]);
  if (!customer) throw new NotFoundException();
  const get = (sql: string) => query(db, sql, [customerId]);
  const entries: Entry[] = [];
  for (const r of await get('select id, sale_date as d, invoice_no, type, total, paid_at_sale, payment_method from mis_sale where customer_id = ?')) {
    entries.push(entry(r, 1, 'Sale', r.invoice_no, `${r.type} sale`, r.total, 0));
    if (n(r.paid_at_sale).gt(0)) entries.push(entry(r, 2, 'Payment', r.invoice_no, `Paid at sale (${r.payment_method})`, 0, r.paid_at_sale));
  }
  for (const r of await get('select id, receipt_date as d, receipt_no, amount, method, reference from mis_receipt where customer_id = ?')) {
    entries.push(entry(r, 3, 'Payment', r.receipt_no, `Payment received ${via(r)}`, 0, r.amount));
  }
  for (const r of await get('select id, return_date as d, return_no, total, refund_amount from mis_sale_return where customer_id = ?')) {
    entries.push(entry(r, 4, 'Return', r.return_no, 'Sales return', 0, r.total));
    if (n(r.refund_amount).gt(0)) entries.push(entry(r, 5, 'Refund', r.return_no, 'Refund paid to customer', r.refund_amount, 0));
  }
  for (const r of await get("select id, adj_date as d, amount, reason from mis_party_adjustment where party_type = 'CUSTOMER' and party_id = ?")) {
    const amount = n(r.amount);
    entries.push(entry(r, 6, 'Adjustment', `ADJ-${r.id}`, r.reason, amount.gt(0) ? amount : 0, amount.lt(0) ? amount.neg() : 0));
  }
  return statement('customer-ledger', `Customer ledger - ${customer.name}`, n(customer.opening_balance), entries, p, false);
}

export async function supplierLedger(db: EntityManager, p: Params, supplierId: string) {
  const [supplier] = await query(db, 'select name, opening_balance from mis_supplier where id = ?', [supplierId]);
  if (!supplier) throw new NotFoundException();
  const get = (sql: string) => query(db, sql, [supplierId]);
  const entries: Entry[] = [];
  for (const r of await get('select id, arrival_date as d, shipment_no, payable_amount from mis_shipment where supplier_id = ? and payable_amount > 0')) {
    entries.push(entry(r, 1, 'Shipment', r.shipment_no, 'Goods received - payable', 0, r.payable_amount));
  }
  for (const r of await get('select id, payment_date as d, payment_no, amount, method, reference from mis_supplier_payment where supplier_id = ?')) {
    entries.push(entry(r, 2, 'Payment', r.payment_no, `Payment made ${via(r)}`, r.amount, 0));
  }
  for (const r of await get("select id, adj_date as d, amount, reason from mis_party_adjustment where party_type = 'SUPPLIER' and party_id = ?")) {
    const amount = n(r.amount);
    entries.push(entry(r, 3, 'Adjustment', `ADJ-${r.id}`, r.reason, amount.lt(0) ? amount.neg() : 0, amount.gt(0) ? amount : 0));
  }
  return statement('supplier-ledger', `Supplier ledger - ${supplier.name}`, n(supplier.opening_balance), entries, p, true);
}
