import { EntityManager } from 'typeorm';
import { ZERO } from '../common/decimal';
import { date, int, money, n, Params, pct, period, qty, query, range, ratio, report, Row, search, text, totals, two } from './common';

const RANGE = ' s.sale_date between ? and ? ';

export async function dailySales(db: EntityManager, p: Params) {
  const rows = await query(db, `select s.sale_date as dt, count(*) as invoices, sum(s.gross_amount) as gross,
      sum(s.discount_total) as discount, sum(s.returned_net) as returns,
      sum(s.gross_amount - s.discount_total - s.returned_net) as net_sales, sum(s.tax_total) as tax, sum(s.total) as total,
      sum(s.cogs_total - s.returned_cogs) as cogs,
      sum(s.gross_amount - s.discount_total - s.returned_net - (s.cogs_total - s.returned_cogs)) as profit
    from mis_sale s where ${RANGE} group by s.sale_date order by s.sale_date`, range(p));
  return report('daily-sales', 'Daily sales', period(p), [date('dt', 'Date'), int('invoices', 'Invoices'), money('gross', 'Gross'),
    money('discount', 'Discount'), money('returns', 'Returns'), money('net_sales', 'Net sales'), money('tax', 'Tax'),
    money('total', 'Invoice total'), money('cogs', 'Cost'), money('profit', 'Profit')], rows,
  totals(rows, 'invoices', 'gross', 'discount', 'returns', 'net_sales', 'tax', 'total', 'cogs', 'profit'));
}

export async function monthlySales(db: EntityManager, p: Params) {
  const rows = await query(db, `select date_format(s.sale_date, '%Y-%m') as month, count(*) as invoices,
      sum(s.gross_amount) as gross, sum(s.discount_total) as discount, sum(s.returned_net) as returns,
      sum(s.gross_amount - s.discount_total - s.returned_net) as net_sales, sum(s.tax_total) as tax,
      sum(s.cogs_total - s.returned_cogs) as cogs,
      sum(s.gross_amount - s.discount_total - s.returned_net - (s.cogs_total - s.returned_cogs)) as profit
    from mis_sale s where ${RANGE} group by month order by month`, range(p));
  for (const r of rows) Object.assign(r, { y: Number(r.month.slice(0, 4)), m: Number(r.month.slice(5)) });
  return report('monthly-sales', 'Monthly sales', period(p), [text('month', 'Month'), int('invoices', 'Invoices'),
    money('gross', 'Gross'), money('discount', 'Discount'), money('returns', 'Returns'), money('net_sales', 'Net sales'),
    money('tax', 'Tax'), money('cogs', 'Cost'), money('profit', 'Profit')], rows,
  totals(rows, 'invoices', 'gross', 'discount', 'returns', 'net_sales', 'tax', 'cogs', 'profit'));
}

export async function customerWiseSales(db: EntityManager, p: Params) {
  const rows = await query(db, `select c.code as code, c.name as customer, c.type as type, count(*) as invoices,
      sum(s.gross_amount - s.discount_total) as sales, sum(s.returned_net) as returns,
      sum(s.gross_amount - s.discount_total - s.returned_net) as net_sales,
      sum(s.gross_amount - s.discount_total - s.returned_net - (s.cogs_total - s.returned_cogs)) as profit
    from mis_sale s join mis_customer c on c.id = s.customer_id where ${RANGE}
    group by c.id, c.code, c.name, c.type order by net_sales desc`, range(p));
  return report('customer-wise-sales', 'Customer-wise sales', period(p), [text('code', 'Code'), text('customer', 'Customer'),
    text('type', 'Type'), int('invoices', 'Invoices'), money('sales', 'Sales'), money('returns', 'Returns'),
    money('net_sales', 'Net sales'), money('profit', 'Profit')], rows,
  totals(rows, 'invoices', 'sales', 'returns', 'net_sales', 'profit'));
}

export async function productWiseSales(db: EntityManager, p: Params, code: string) {
  const rows = await query(db, `select pr.sku as sku, pr.name as product, u.name as unit,
      sum(l.base_qty - l.returned_base_qty) as qty,
      sum(l.net_amount * (l.base_qty - l.returned_base_qty) / l.base_qty) as net_sales,
      sum((l.base_qty - l.returned_base_qty) * l.unit_cost) as cost
    from mis_sale_line l join mis_sale s on s.id = l.sale_id join mis_product pr on pr.id = l.product_id
      join mis_unit u on u.id = pr.base_unit_id
    where ${RANGE} group by pr.id, pr.sku, pr.name, u.name order by net_sales desc`, range(p));
  for (const r of rows) {
    const net = two(r.net_sales), cost = two(r.cost);
    Object.assign(r, { net_sales: net, cost, profit: net.minus(cost), margin: ratio(net.minus(cost), net) });
  }
  return report(code, code === 'gross-profit' ? 'Gross profit by product' : 'Product-wise sales & profit',
    `${period(p)} - net of returns, at batch cost`, [text('sku', 'Code'), text('product', 'Product'), text('unit', 'Unit'),
      qty('qty', 'Qty sold'), money('net_sales', 'Net sales'), money('cost', 'Cost'), money('profit', 'Gross profit'),
      pct('margin', 'Margin')], rows, totals(rows, 'qty', 'net_sales', 'cost', 'profit'));
}

export async function invoiceReport(db: EntityManager, p: Params, code: string, title: string, type: 'WHOLESALE' | 'RETAIL' | null) {
  const [filter, args] = search(p, 's.invoice_no', 'c.name');
  const rows = await query(db, `select s.sale_date as dt, s.invoice_no as invoice, c.name as customer, s.type as type,
      s.total as total, s.paid_amount as paid, s.returned_amount as returned,
      (s.total - s.paid_amount - s.returned_amount) as balance,
      (s.gross_amount - s.discount_total - s.returned_net) as net_sales, (s.cogs_total - s.returned_cogs) as cost,
      (s.gross_amount - s.discount_total - s.returned_net - (s.cogs_total - s.returned_cogs)) as profit
    from mis_sale s join mis_customer c on c.id = s.customer_id
    where ${RANGE} ${type ? 'and s.type = ?' : ''} ${filter} order by s.sale_date desc, s.id desc`,
  [...range(p), ...(type ? [type] : []), ...args]);
  for (const r of rows) {
    r.margin = ratio(n(r.profit), n(r.net_sales));
    if (n(r.balance).lt(0)) r.balance = ZERO;
  }
  return report(code, title, period(p), [date('dt', 'Date'), text('invoice', 'Invoice'), text('customer', 'Customer'),
    text('type', 'Type'), money('total', 'Total'), money('returned', 'Returned'), money('paid', 'Paid'),
    money('balance', 'Balance'), money('net_sales', 'Net sales'), money('cost', 'Cost'), money('profit', 'Profit'),
    pct('margin', 'Margin')], rows, totals(rows, 'total', 'returned', 'paid', 'balance', 'net_sales', 'cost', 'profit'));
}

export async function salesDetail(db: EntityManager, p: Params) {
  const [filter, args] = search(p, 's.invoice_no', 'c.name', 'pr.name', 'pr.sku');
  const rows = await query(db, `select s.sale_date as dt, s.invoice_no as invoice, c.name as customer, pr.sku as sku,
      pr.name as product, b.batch_no as batch, l.qty as qty, u.name as unit, l.rate as rate, l.discount as discount,
      l.net_amount as net, l.tax_amount as tax, l.line_total as total
    from mis_sale_line l join mis_sale s on s.id = l.sale_id join mis_customer c on c.id = s.customer_id
      join mis_product pr on pr.id = l.product_id join mis_batch b on b.id = l.batch_id join mis_unit u on u.id = l.unit_id
    where ${RANGE} ${filter} order by s.sale_date desc, s.id desc, l.id`, [...range(p), ...args]);
  return report('sales-by-range', 'Sales by date range', period(p), [date('dt', 'Date'), text('invoice', 'Invoice'),
    text('customer', 'Customer'), text('sku', 'Code'), text('product', 'Product'), text('batch', 'Batch'), qty('qty', 'Qty'),
    text('unit', 'Unit'), money('rate', 'Rate'), money('discount', 'Discount'), money('net', 'Net'), money('tax', 'Tax'),
    money('total', 'Total')], rows, totals(rows, 'discount', 'net', 'tax', 'total'));
}

export async function salesReturns(db: EntityManager, p: Params) {
  const rows = await query(db, `select r.return_date as dt, r.return_no as ret, s.invoice_no as invoice, c.name as customer,
      r.net_amount as net, r.tax_amount as tax, r.total as total, r.refund_amount as refund, r.cogs_total as cost,
      r.notes as notes
    from mis_sale_return r join mis_sale s on s.id = r.sale_id join mis_customer c on c.id = r.customer_id
    where r.return_date between ? and ? order by r.return_date desc, r.id desc`, range(p));
  return report('sales-returns', 'Sales returns', period(p), [date('dt', 'Date'), text('ret', 'Return no'),
    text('invoice', 'Invoice'), text('customer', 'Customer'), money('net', 'Net'), money('tax', 'Tax'),
    money('total', 'Return value'), money('refund', 'Refunded'), money('cost', 'Cost reversed'), text('notes', 'Notes')], rows,
  totals(rows, 'net', 'tax', 'total', 'refund', 'cost'));
}

const byKey = (rows: Row[], key: string) => new Map(rows.map((r) => [String(r[key]), r]));

/** Sales and returns grouped by the container the stock came from. */
export async function containerSales(db: EntityManager, p: Params) {
  const containers = await query(db, `select h.id as hid, h.container_no as container, h.shipment_no as receiving,
      h.arrival_date as arrival, sp.name as supplier, h.total_cost as stock_cost,
      coalesce(sum(mv.qty * b.unit_cost), 0) as on_hand_value
    from mis_shipment h join mis_supplier sp on sp.id = h.supplier_id join mis_batch b on b.shipment_id = h.id
      left join mis_stock_movement mv on mv.batch_id = b.id
    group by h.id, h.container_no, h.shipment_no, h.arrival_date, sp.name, h.total_cost
    order by h.arrival_date desc, h.id desc`);
  const sold = byKey(await query(db, `select b.shipment_id as hid, count(distinct s.id) as invoices, sum(l.net_amount) as sales,
      sum(l.base_qty * l.unit_cost) as cost
    from mis_sale_line l join mis_sale s on s.id = l.sale_id join mis_batch b on b.id = l.batch_id
    where ${RANGE} group by b.shipment_id`, range(p)), 'hid');
  const back = byKey(await query(db, `select b.shipment_id as hid, count(distinct sr.id) as returns_count,
      sum(rl.net_amount) as returns, sum(rl.base_qty * rl.unit_cost) as cost
    from mis_sale_return_line rl join mis_sale_return sr on sr.id = rl.sale_return_id join mis_batch b on b.id = rl.batch_id
    where sr.return_date between ? and ? group by b.shipment_id`, range(p)), 'hid');
  for (const c of containers) {
    const s = sold.get(String(c.hid)), b = back.get(String(c.hid));
    const sales = n(s?.sales), returns = n(b?.returns), cost = n(s?.cost).minus(n(b?.cost)), net = sales.minus(returns);
    Object.assign(c, {
      invoices: n(s?.invoices), returns_count: n(b?.returns_count), sales, returns, net_sales: net, cost,
      profit: net.minus(cost), margin: ratio(net.minus(cost), net), sold_through: ratio(cost, n(c.stock_cost)),
    });
  }
  return report('container-wise-sales', 'Container-wise sales & returns',
    `${period(p)} - sales and returns booked in the period, at batch cost`, [text('container', 'Container'),
      text('receiving', 'Receiving'), date('arrival', 'Arrived'), text('supplier', 'Supplier'),
      money('stock_cost', 'Container cost'), int('invoices', 'Invoices'), money('sales', 'Sales'),
      int('returns_count', 'Returns'), money('returns', 'Returned value'), money('net_sales', 'Net sales'),
      money('cost', 'Cost of sales'), money('profit', 'Profit'), pct('margin', 'Margin'), pct('sold_through', 'Sold through'),
      money('on_hand_value', 'Stock left (cost)')], containers, totals(containers, 'stock_cost', 'invoices', 'sales',
      'returns_count', 'returns', 'net_sales', 'cost', 'profit', 'on_hand_value'));
}

/** One row per product batch inside each container. */
export async function containerProductSales(db: EntityManager, p: Params) {
  const [filter, args] = search(p, 'h.container_no', 'pr.name', 'pr.sku');
  const rows = await query(db, `select b.id as bid, h.container_no as container, b.batch_no as batch, pr.sku as sku,
      pr.name as product, u.name as unit, b.received_qty as received, coalesce(sum(mv.qty), 0) as on_hand
    from mis_batch b join mis_shipment h on h.id = b.shipment_id join mis_product pr on pr.id = b.product_id
      join mis_unit u on u.id = pr.base_unit_id left join mis_stock_movement mv on mv.batch_id = b.id
    where 1 = 1 ${filter}
    group by b.id, h.container_no, b.batch_no, pr.sku, pr.name, u.name, b.received_qty, h.arrival_date, h.id
    order by h.arrival_date desc, h.id desc, pr.name`, args);
  const sold = byKey(await query(db, `select l.batch_id as bid, sum(l.base_qty) as qty, sum(l.net_amount) as sales,
      sum(l.base_qty * l.unit_cost) as cost
    from mis_sale_line l join mis_sale s on s.id = l.sale_id where ${RANGE} group by l.batch_id`, range(p)), 'bid');
  const back = byKey(await query(db, `select rl.batch_id as bid, sum(rl.base_qty) as qty, sum(rl.net_amount) as returns,
      sum(rl.base_qty * rl.unit_cost) as cost
    from mis_sale_return_line rl join mis_sale_return sr on sr.id = rl.sale_return_id
    where sr.return_date between ? and ? group by rl.batch_id`, range(p)), 'bid');
  for (const r of rows) {
    const s = sold.get(String(r.bid)), b = back.get(String(r.bid));
    const sales = n(s?.sales), returns = n(b?.returns), cost = n(s?.cost).minus(n(b?.cost));
    Object.assign(r, {
      sold_qty: n(s?.qty), returned_qty: n(b?.qty), sales, returns, net_sales: sales.minus(returns), cost,
      profit: sales.minus(returns).minus(cost),
    });
  }
  return report('container-product-sales', 'Container-wise sales detail (by product)',
    `${period(p)} - each product batch within each container`, [text('container', 'Container'), text('batch', 'Batch'),
      text('sku', 'Code'), text('product', 'Product'), text('unit', 'Unit'), qty('received', 'Received'), qty('sold_qty', 'Sold'),
      qty('returned_qty', 'Returned'), qty('on_hand', 'On hand'), money('sales', 'Sales'), money('returns', 'Returned value'),
      money('net_sales', 'Net sales'), money('cost', 'Cost'), money('profit', 'Profit')], rows,
    totals(rows, 'sales', 'returns', 'net_sales', 'cost', 'profit'));
}
