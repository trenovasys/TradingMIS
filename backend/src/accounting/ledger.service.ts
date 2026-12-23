import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Decimal, ZERO } from '../common/decimal';

/** Running balances computed straight from the transactions, as in the Java LedgerService. */
const CUSTOMER = `select c.id, c.opening_balance
  + coalesce((select sum(s.total - s.paid_at_sale) from mis_sale s where s.customer_id = c.id), 0)
  - coalesce((select sum(r.amount) from mis_receipt r where r.customer_id = c.id), 0)
  - coalesce((select sum(x.total - x.refund_amount) from mis_sale_return x where x.customer_id = c.id), 0)
  + coalesce((select sum(a.amount) from mis_party_adjustment a where a.party_type = 'CUSTOMER' and a.party_id = c.id), 0) as balance
  from mis_customer c`;
const SUPPLIER = `select s.id, s.opening_balance
  + coalesce((select sum(h.payable_amount) from mis_shipment h where h.supplier_id = s.id), 0)
  - coalesce((select sum(p.amount) from mis_supplier_payment p where p.supplier_id = s.id), 0)
  + coalesce((select sum(a.amount) from mis_party_adjustment a where a.party_type = 'SUPPLIER' and a.party_id = s.id), 0) as balance
  from mis_supplier s`;

@Injectable()
export class LedgerService {
  async customerBalances(db: EntityManager, id?: string) {
    return this.run(db, CUSTOMER, 'c', id);
  }

  async supplierBalances(db: EntityManager, id?: string) {
    return this.run(db, SUPPLIER, 's', id);
  }

  async customerBalance(db: EntityManager, id: string): Promise<Decimal> {
    return (await this.customerBalances(db, id)).get(id) ?? ZERO;
  }

  private async run(db: EntityManager, sql: string, alias: string, id?: string) {
    const rows: { id: string; balance: string }[] = await db.query(id ? `${sql} where ${alias}.id = ?` : sql, id ? [id] : []);
    return new Map(rows.map((r) => [String(r.id), new Decimal(r.balance)]));
  }
}
