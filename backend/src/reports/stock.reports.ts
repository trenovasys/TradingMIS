import { EntityManager } from 'typeorm';
import { ZERO } from '../common/decimal';
import { date, money, n, Params, period, qty, query, range, report, search, text, toOf, totals } from './common';

export async function currentStock(db: EntityManager, p: Params, valuation: boolean, lowOnly: boolean) {
  const [filter, args] = search(p, 'pr.name', 'pr.sku');
  let rows = await query(db, `select pr.id as id, pr.sku as sku, pr.name as product, pr.category as category, u.name as unit,
      coalesce(m.qty, 0) as on_hand, pr.min_stock as min_stock, coalesce(m.val, 0) as val,
      case when pr.active then 'Active' else 'Inactive' end as status
    from mis_product pr join mis_unit u on u.id = pr.base_unit_id
      left join (select mv.product_id as product_id, sum(mv.qty) as qty, sum(mv.qty * b.unit_cost) as val
        from mis_stock_movement mv join mis_batch b on b.id = mv.batch_id group by mv.product_id) m on m.product_id = pr.id
    where 1 = 1 ${filter} order by pr.name`, args);
  if (lowOnly) rows = rows.filter((r) => r.status === 'Active' && n(r.on_hand).lte(n(r.min_stock)));
  for (const r of rows) {
    const onHand = n(r.on_hand);
    r.avg_cost = onHand.gt(0) ? n(r.val).div(onHand).toDecimalPlaces(2) : ZERO;
    r.flag = onHand.lte(n(r.min_stock)) ? 'Low' : 'OK';
  }
  const columns = [text('sku', 'Code'), text('product', 'Product'), text('category', 'Category'), text('unit', 'Unit'),
    qty('on_hand', 'On hand'), qty('min_stock', 'Min stock'),
    ...(valuation ? [money('avg_cost', 'Avg cost'), money('val', 'Stock value')] : [text('flag', 'Level'), text('status', 'Status')])];
  return report(lowOnly ? 'low-stock' : valuation ? 'stock-valuation' : 'current-stock',
    lowOnly ? 'Low-stock products' : valuation ? 'Stock valuation (at batch cost)' : 'Current stock', 'As of today',
    columns, rows, totals(rows, valuation ? 'val' : 'on_hand'));
}

export async function productWiseStock(db: EntityManager, p: Params) {
  const rows = await query(db, `select pr.sku as sku, pr.name as product, u.name as unit,
      coalesce(sum(case when mv.type = 'RECEIPT' then mv.qty end), 0) as received,
      coalesce(-sum(case when mv.type = 'SALE' then mv.qty end), 0) as sold,
      coalesce(sum(case when mv.type = 'SALE_RETURN' then mv.qty end), 0) as returned,
      coalesce(-sum(case when mv.type in ('DAMAGED','MISSING') then mv.qty end), 0) as damaged,
      coalesce(sum(case when mv.type in ('CORRECTION','OTHER_ADJUSTMENT') then mv.qty end), 0) as adjustments,
      coalesce(sum(mv.qty), 0) as available
    from mis_product pr join mis_unit u on u.id = pr.base_unit_id
      left join mis_stock_movement mv on mv.product_id = pr.id and mv.move_date <= ?
    group by pr.id, pr.sku, pr.name, u.name order by pr.name`, [toOf(p)]);
  return report('product-wise-stock', 'Product-wise stock position', `Up to ${toOf(p)}`, [text('sku', 'Code'),
    text('product', 'Product'), text('unit', 'Unit'), qty('received', 'Received'), qty('sold', 'Sold'), qty('returned', 'Returned'),
    qty('damaged', 'Damaged / missing'), qty('adjustments', 'Adjustments'), qty('available', 'Available')], rows,
  totals(rows, 'received', 'sold', 'returned', 'damaged', 'adjustments', 'available'));
}

export async function batchWiseStock(db: EntityManager, p: Params) {
  const [filter, args] = search(p, 'b.batch_no', 'h.shipment_no', 'h.container_no', 'pr.name', 'pr.sku');
  const rows = await query(db, `select b.id as batch_id, b.batch_no as batch, h.shipment_no as shipment,
      h.container_no as container, h.arrival_date as arrival, sp.name as supplier, pr.sku as sku, pr.name as product,
      u.name as unit, b.received_qty as received, b.unit_cost as cost,
      coalesce(-sum(case when mv.type = 'SALE' then mv.qty end), 0) as sold,
      coalesce(sum(case when mv.type = 'SALE_RETURN' then mv.qty end), 0) as returned,
      coalesce(sum(case when mv.type in ('DAMAGED','MISSING','CORRECTION','OTHER_ADJUSTMENT') then mv.qty end), 0) as adjusted,
      coalesce(sum(mv.qty), 0) as on_hand
    from mis_batch b join mis_shipment h on h.id = b.shipment_id join mis_supplier sp on sp.id = h.supplier_id
      join mis_product pr on pr.id = b.product_id join mis_unit u on u.id = pr.base_unit_id
      left join mis_stock_movement mv on mv.batch_id = b.id
    where 1 = 1 ${filter} ${p.id ? 'and pr.id = ?' : ''}
    group by b.id, b.batch_no, h.shipment_no, h.container_no, h.arrival_date, sp.name, pr.sku, pr.name, u.name,
      b.received_qty, b.unit_cost
    order by pr.name, h.arrival_date, b.id`, [...args, ...(p.id ? [p.id] : [])]);
  for (const r of rows) r.value = n(r.on_hand).times(n(r.cost)).toDecimalPlaces(2);
  return report('batch-wise-stock', 'Batch-wise stock', 'Each batch carries its own manually entered cost', [text('batch', 'Batch'),
    text('container', 'Container'), text('shipment', 'Receiving'), date('arrival', 'Arrived'), text('supplier', 'Supplier'),
    text('sku', 'Code'), text('product', 'Product'), qty('received', 'Received'), qty('sold', 'Sold'), qty('returned', 'Returned'),
    qty('adjusted', 'Adjusted'), qty('on_hand', 'On hand'), money('cost', 'Unit cost'), money('value', 'Value')], rows,
  totals(rows, 'received', 'sold', 'returned', 'adjusted', 'on_hand', 'value'));
}

export async function stockReceived(db: EntityManager, p: Params) {
  const [filter, args] = search(p, 'b.batch_no', 'h.shipment_no', 'pr.name', 'sp.name');
  const rows = await query(db, `select h.arrival_date as dt, h.shipment_no as shipment, b.batch_no as batch, sp.name as supplier,
      pr.sku as sku, pr.name as product, b.entered_qty as qty, eu.name as unit, b.entered_unit_cost as cost,
      (b.entered_qty * b.entered_unit_cost) as val, w.name as warehouse
    from mis_batch b join mis_shipment h on h.id = b.shipment_id join mis_supplier sp on sp.id = h.supplier_id
      join mis_product pr on pr.id = b.product_id join mis_unit eu on eu.id = b.entered_unit_id
      join mis_warehouse w on w.id = h.warehouse_id
    where h.arrival_date between ? and ? ${filter} order by h.arrival_date desc, b.id`, [...range(p), ...args]);
  return report('stock-received', 'Stock received', period(p), [date('dt', 'Arrived'), text('shipment', 'Shipment'),
    text('batch', 'Batch'), text('supplier', 'Supplier'), text('sku', 'Code'), text('product', 'Product'), qty('qty', 'Qty'),
    text('unit', 'Unit'), money('cost', 'Unit cost'), money('val', 'Value'), text('warehouse', 'Warehouse')], rows,
  totals(rows, 'val'));
}

export async function movements(db: EntityManager, p: Params, code: string, title: string, types: string[] | null) {
  const [filter, args] = search(p, 'pr.name', 'pr.sku', 'b.batch_no', 'mv.ref_no');
  const rows = await query(db, `select mv.move_date as dt, mv.type as type, pr.sku as sku, pr.name as product,
      b.batch_no as batch, mv.qty as qty, mv.unit_cost as cost, (mv.qty * mv.unit_cost) as val, mv.ref_no as ref,
      mv.reason as reason, mv.created_by as by_user
    from mis_stock_movement mv join mis_product pr on pr.id = mv.product_id join mis_batch b on b.id = mv.batch_id
    where mv.move_date between ? and ? ${types ? `and mv.type in (${types.map(() => '?').join(',')})` : ''}
      ${p.id ? 'and pr.id = ?' : ''} ${p.type ? 'and mv.type = ?' : ''} ${filter}
    order by mv.move_date desc, mv.id desc`,
  [...range(p), ...(types ?? []), ...(p.id ? [p.id] : []), ...(p.type ? [p.type] : []), ...args]);
  return report(code, title, period(p), [date('dt', 'Date'), text('type', 'Type'), text('sku', 'Code'), text('product', 'Product'),
    text('batch', 'Batch'), qty('qty', 'Qty (+/-)'), money('cost', 'Unit cost'), money('val', 'Value'), text('ref', 'Reference'),
    text('reason', 'Reason'), text('by_user', 'By')], rows, totals(rows, 'qty', 'val'));
}
