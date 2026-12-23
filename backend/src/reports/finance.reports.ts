import { EntityManager } from 'typeorm';
import { Heads } from '../accounting/accounting.service';
import { Decimal, ZERO } from '../common/decimal';
import { date, fromOf, money, n, Params, period, query, range, report, Row, search, text, toOf, totals } from './common';

const line = (label: string, amount: Decimal | null, style: string): Row => ({ line: label, amount, _style: style });
const PARTICULARS = [text('line', 'Particulars'), money('amount', 'Amount')];

export async function profitLoss(db: EntityManager, p: Params) {
  const movement = await query(db, `select l.head_code as code, sum(l.debit) - sum(l.credit) as v
    from mis_journal_line l join mis_journal j on j.id = l.journal_id
    where j.journal_date between ? and ? group by l.head_code`, range(p));
  const net = new Map(movement.map((r) => [r.code, n(r.v)])); // debit minus credit
  const of = (code: string) => net.get(code) ?? ZERO;
  const sales = of(Heads.SALES).neg(), returns = of(Heads.SALES_RETURNS), netSales = sales.minus(returns);
  const cogs = of(Heads.COGS), loss = of(Heads.STOCK_LOSS), gross = netSales.minus(cogs).minus(loss);
  const rows = [
    line('Sales', sales, 'line'), line('Less: sales returns', returns.neg(), 'line'), line('Net sales', netSales, 'sub'),
    line('Cost of goods sold', cogs.neg(), 'line'),
    ...(loss.isZero() ? [] : [line('Stock write-offs / adjustments', loss.neg(), 'line')]),
    line('Gross profit', gross, 'sub'), line('Operating expenses', null, 'head'),
  ];
  let opex = ZERO;
  for (const h of await query(db, "select code, name from mis_head where type = 'EXPENSE' and code <> ? order by code", [Heads.OTHER_EXPENSE])) {
    const v = of(h.code);
    if (v.isZero()) continue;
    opex = opex.plus(v);
    rows.push(line(`   ${h.name}`, v.neg(), 'line'));
  }
  const otherIncome = of(Heads.OTHER_INCOME).neg(), otherExpense = of(Heads.OTHER_EXPENSE);
  const netProfit = gross.minus(opex).plus(otherIncome).minus(otherExpense);
  rows.push(
    line('Total operating expenses', opex.neg(), 'sub'), line('Other income', otherIncome, 'line'),
    line('Other expenses', otherExpense.neg(), 'line'), line('Net profit', netProfit, 'total'),
    line('Memo: non-operating / shipment payments (excluded from profit, paid from cash/bank)', of(Heads.NON_OPERATING), 'note'),
  );
  return report('profit-loss', 'Profit & Loss', period(p), PARTICULARS, rows, { gross_profit: gross, net_profit: netProfit });
}

export async function netProfitTrend(db: EntityManager, p: Params) {
  const rows = await query(db, `select date_format(j.journal_date, '%Y-%m') as month,
      sum(case when l.head_code in ('4000','4100') then l.credit - l.debit else 0 end) as income,
      sum(case when l.head_code = '4900' then l.credit - l.debit else 0 end) as other_income,
      sum(case when h.type = 'COST_OF_SALES' then l.debit - l.credit else 0 end) as cost,
      sum(case when h.type = 'EXPENSE' then l.debit - l.credit else 0 end) as expenses
    from mis_journal_line l join mis_journal j on j.id = l.journal_id join mis_head h on h.code = l.head_code
    where j.journal_date between ? and ? group by month order by month`, range(p));
  for (const r of rows) {
    Object.assign(r, { y: Number(r.month.slice(0, 4)), m: Number(r.month.slice(5)) });
    r.gross_profit = n(r.income).minus(n(r.cost));
    r.net_profit = r.gross_profit.minus(n(r.expenses)).plus(n(r.other_income));
  }
  return report('net-profit', 'Net profit by month', `${period(p)} - operating expenses only; non-operating payments excluded`,
    [text('month', 'Month'), money('income', 'Net sales'), money('cost', 'Cost of goods'), money('gross_profit', 'Gross profit'),
      money('expenses', 'Expenses'), money('other_income', 'Other income'), money('net_profit', 'Net profit')], rows,
    totals(rows, 'income', 'cost', 'gross_profit', 'expenses', 'other_income', 'net_profit'));
}

export async function expenseReport(db: EntityManager, p: Params) {
  const nature = p.type === 'OPERATING' || p.type === 'NON_OPERATING' ? p.type : null;
  const [filter, args] = search(p, 'c.name', 'e.description');
  const rows = await query(db, `select e.expense_date as dt, e.expense_no as ref, e.nature as nature, c.name as category,
      e.description as description, a.name as account, h.shipment_no as shipment, e.amount as amount
    from mis_expense e join mis_expense_category c on c.id = e.category_id join mis_account a on a.id = e.account_id
      left join mis_shipment h on h.id = e.shipment_id
    where e.expense_date between ? and ? ${nature ? 'and e.nature = ?' : ''} ${filter}
    order by e.expense_date desc, e.id desc`, [...range(p), ...(nature ? [nature] : []), ...args]);
  let operating = ZERO, other = ZERO;
  for (const r of rows) {
    if (r.nature === 'OPERATING') operating = operating.plus(n(r.amount));
    else other = other.plus(n(r.amount));
  }
  return report('expense-report', 'Expense report', `${period(p)} - only OPERATING expenses reduce profit`, [date('dt', 'Date'),
    text('ref', 'Ref'), text('nature', 'Nature'), text('category', 'Category'), text('description', 'Description'),
    text('account', 'Paid from'), text('shipment', 'Shipment'), money('amount', 'Amount')], rows,
  { operating, non_operating: other, amount: operating.plus(other) });
}

export async function cashBook(db: EntityManager, p: Params, type: 'CASH' | 'BANK', code: string, title: string) {
  const accounts = await query(db, 'select id, name, head_code from mis_account where type = ? order by id', [type]);
  if (!accounts.length) return report(code, title, `No ${type.toLowerCase()} accounts yet`, [text('note', 'Note')], []);
  const account = accounts.find((a) => String(a.id) === p.id) ?? accounts[0];
  const [before] = await query(db, `select coalesce(sum(l.debit - l.credit), 0) as v
    from mis_journal_line l join mis_journal j on j.id = l.journal_id where l.head_code = ? and j.journal_date < ?`,
  [account.head_code, fromOf(p)]);
  const lines = await query(db, `select j.journal_date as dt, j.source_type as src, j.source_no as ref, j.narration as narration,
      l.debit as receipt, l.credit as payment
    from mis_journal_line l join mis_journal j on j.id = l.journal_id
    where l.head_code = ? and j.journal_date between ? and ? order by j.journal_date, j.id, l.id`, [account.head_code, ...range(p)]);
  let balance = n(before.v);
  const rows: Row[] = [{ dt: fromOf(p), src: '', ref: '', narration: 'Opening balance', balance }];
  for (const l of lines) {
    balance = balance.plus(n(l.receipt)).minus(n(l.payment));
    rows.push({ ...l, balance });
  }
  return report(code, `${title} - ${account.name}`, period(p), [date('dt', 'Date'), text('src', 'Type'), text('ref', 'Reference'),
    text('narration', 'Narration'), money('receipt', 'Receipts'), money('payment', 'Payments'), money('balance', 'Balance')], rows,
  { ...totals(lines, 'receipt', 'payment'), balance });
}

const ACTIVITY: Record<string, string> = {
  SALE: 'Sales received', RECEIPT: 'Customer receipts', SHIPMENT: 'Stock receiving', SUPPLIER_PAYMENT: 'Supplier payments',
  EXPENSE: 'Expenses & shipment payments', RETURN: 'Customer refunds', VOUCHER: 'Other cash/bank vouchers & transfers',
  PARTY_ADJ: 'Adjustments',
};

export async function cashFlow(db: EntityManager, p: Params) {
  const join = 'from mis_journal_line l join mis_journal j on j.id = l.journal_id join mis_account a on a.head_code = l.head_code';
  const rows = await query(db, `select j.source_type as src, sum(l.debit) as inflow, sum(l.credit) as outflow ${join}
    where j.journal_date between ? and ? and j.source_type <> 'OPENING_ACCOUNT' group by j.source_type order by j.source_type`, range(p));
  for (const r of rows) Object.assign(r, { activity: ACTIVITY[r.src] ?? r.src, net: n(r.inflow).minus(n(r.outflow)) });
  const [before] = await query(db, `select coalesce(sum(l.debit - l.credit), 0) as v ${join} where j.journal_date < ?`, [fromOf(p)]);
  const sums = totals(rows, 'inflow', 'outflow', 'net');
  const opening = n(before.v), closing = opening.plus(sums.net);
  return report('cash-flow', 'Cash flow (cash + bank)',
    `${period(p)} - opening ${opening.toFixed(2)}, closing ${closing.toFixed(2)}`, [text('activity', 'Activity'),
      money('inflow', 'Money in'), money('outflow', 'Money out'), money('net', 'Net')], rows, { ...sums, opening, closing });
}

async function headBalances(db: EntityManager, to: string) {
  return query(db, `select h.code as code, h.name as name, h.type as type, coalesce(sum(l.debit), 0) as dr,
      coalesce(sum(l.credit), 0) as cr
    from mis_head h left join mis_journal_line l on l.head_code = h.code left join mis_journal j on j.id = l.journal_id
    where j.journal_date <= ? or j.id is null group by h.code, h.name, h.type order by h.code`, [to]);
}

export async function trialBalance(db: EntityManager, p: Params) {
  const rows: Row[] = [];
  for (const r of await headBalances(db, toOf(p))) {
    const balance = n(r.dr).minus(n(r.cr));
    if (balance.isZero() && n(r.dr).isZero()) continue;
    rows.push({ ...r, debit: balance.gt(0) ? balance : ZERO, credit: balance.lt(0) ? balance.neg() : ZERO });
  }
  return report('trial-balance', 'Trial balance', `As of ${toOf(p)}`, [text('code', 'Code'), text('name', 'Account'),
    text('type', 'Type'), money('debit', 'Debit'), money('credit', 'Credit')], rows, totals(rows, 'debit', 'credit'));
}

export async function balanceSheet(db: EntityManager, p: Params) {
  const heads = (await headBalances(db, toOf(p))).map((r) => ({ ...r, bal: n(r.dr).minus(n(r.cr)) } as Row));
  const rows: Row[] = [];
  const section = (type: string, sign: 1 | -1) => {
    rows.push(line(type === 'ASSET' ? 'ASSETS' : type === 'LIABILITY' ? 'LIABILITIES' : 'EQUITY', null, 'head'));
    let total = ZERO;
    for (const h of heads.filter((x) => x.type === type && !x.bal.isZero())) {
      const amount = h.bal.times(sign);
      total = total.plus(amount);
      rows.push(line(`   ${h.name}`, amount, 'line'));
    }
    return total;
  };
  const assets = section('ASSET', 1);
  rows.push(line('Total assets', assets, 'sub'));
  const liabilities = section('LIABILITY', -1);
  rows.push(line('Total liabilities', liabilities, 'sub'));
  let equity = section('EQUITY', -1);
  const profit = heads.filter((h) => ['INCOME', 'COST_OF_SALES', 'EXPENSE'].includes(h.type))
    .reduce<Decimal>((s, h) => s.minus(h.bal), ZERO);
  rows.push(line('   Profit for the period to date', profit, 'line'));
  equity = equity.plus(profit);
  rows.push(line('Total equity', equity, 'sub'), line('Total liabilities + equity', liabilities.plus(equity), 'total'));
  return report('balance-sheet', 'Balance sheet', `As of ${toOf(p)}`, PARTICULARS, rows,
    { assets, liabilities_equity: liabilities.plus(equity) });
}
