import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { query } from '../reports/common';

/** type, screen, query; every ? takes the search term */
const SOURCES: [string, string, string][] = [
  ['Product', '/products', 'select id, sku as label, name as sub from mis_product where lower(sku) like ? or lower(name) like ? limit 6'],
  ['Batch', '/shipments', `select h.id as id, b.batch_no as label, concat(pr.name, ' - shipment ', h.shipment_no) as sub
    from mis_batch b join mis_shipment h on h.id = b.shipment_id join mis_product pr on pr.id = b.product_id
    where lower(b.batch_no) like ? limit 6`],
  ['Shipment', '/shipments', `select h.id as id, h.shipment_no as label,
    concat('Container ', coalesce(h.container_no, '-'), ' - arrived ', h.arrival_date, ' - ', s.name) as sub
    from mis_shipment h join mis_supplier s on s.id = h.supplier_id
    where lower(h.shipment_no) like ? or lower(h.container_no) like ? limit 6`],
  ['Customer', '/customers', `select id, name as label, coalesce(phone, code) as sub from mis_customer
    where walk_in = false and (lower(name) like ? or lower(code) like ? or lower(phone) like ?) limit 6`],
  ['Supplier', '/suppliers', `select id, name as label, coalesce(country, code) as sub from mis_supplier
    where lower(name) like ? or lower(code) like ? limit 6`],
  ['Invoice', '/sales', `select s.id as id, s.invoice_no as label, concat(c.name, ' - ', s.sale_date) as sub
    from mis_sale s join mis_customer c on c.id = s.customer_id
    where lower(s.invoice_no) like ? or lower(c.name) like ? order by s.id desc limit 6`],
];

/** One search box over products, batches, shipments, customers, suppliers and invoices. */
@Injectable()
export class SearchService {
  constructor(private readonly db: DataSource) {}

  async search(term: string) {
    const out: { type: string; id: number; label: string; sub: string; route: string }[] = [];
    if (term.length < 2) return out;
    const like = `%${term.toLowerCase()}%`;
    for (const [type, route, sql] of SOURCES) {
      const rows = await query(this.db.manager, sql, Array(sql.split('?').length - 1).fill(like));
      for (const r of rows) out.push({ type, id: Number(r.id), label: String(r.label), sub: r.sub == null ? '' : String(r.sub), route });
    }
    return out;
  }
}
