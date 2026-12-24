import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Decimal, ZERO } from '../common/decimal';
import { bad, conflict } from '../common/errors';
import { Product, Unit, Warehouse } from '../masters/entities';
import { Batch, MovementType, StockMovement } from './entities';

@Injectable()
export class StockService {
  /** How many base units one [unit] of this product contains. */
  factor(product: Product, unit: Unit): Decimal {
    if (unit.id === product.baseUnit.id) return new Decimal(1);
    const conversion = product.units.find((u) => u.unit.id === unit.id);
    if (!conversion) throw bad(`Unit ${unit.name} is not configured for product ${product.sku}`);
    return conversion.factor;
  }

  /** Base-unit stock per batch, for a shipment or a product. */
  async onHandByBatch(db: EntityManager, by: 'shipment' | 'product', id: string, ignoreInvoice = ''): Promise<Map<string, Decimal>> {
    const rows: { batch_id: string; qty: string }[] = await db.query(
      `select b.id as batch_id, coalesce(sum(m.qty), 0) as qty
         from mis_batch b left join mis_stock_movement m on m.batch_id = b.id
          and not (m.ref_type <=> 'SALE' and m.ref_no <=> ?)
        where b.${by === 'shipment' ? 'shipment_id' : 'product_id'} = ? group by b.id`, [ignoreInvoice, id]);
    return new Map(rows.map((r) => [String(r.batch_id), new Decimal(r.qty)]));
  }

  /** Batches of a product that still have stock, oldest arrival first. */
  async availableBatches(db: EntityManager, productId: string, ignoreInvoice = ''): Promise<{ batch: Batch; available: Decimal }[]> {
    const onHand = await this.onHandByBatch(db, 'product', productId, ignoreInvoice);
    const batches = await db.find(Batch, {
      where: { product: { id: productId } },
      relations: { product: true, shipment: { warehouse: true } },
      order: { shipment: { arrivalDate: 'ASC' }, id: 'ASC' },
    });
    return batches
      .map((batch) => ({ batch, available: onHand.get(batch.id) ?? ZERO }))
      .filter((a) => a.available.gt(0));
  }

  /** Splits [baseQty] across the oldest batches (FIFO) unless one batch is chosen. [taken] tracks earlier lines. */
  async allocate(tx: EntityManager, product: Product, baseQty: Decimal, batchId: string | null, taken: Map<string, Decimal>) {
    const available = (await this.availableBatches(tx, product.id))
      .map((a) => ({ batch: a.batch, qty: a.available.minus(taken.get(a.batch.id) ?? ZERO) }))
      .filter((a) => a.qty.gt(0));
    const unit = product.baseUnit.name;
    const parts: { batch: Batch; qty: Decimal }[] = [];
    if (batchId) {
      const chosen = available.find((a) => a.batch.id === batchId);
      if (!chosen) throw conflict(`Batch has no stock left for ${product.sku}`);
      if (chosen.qty.lt(baseQty)) throw conflict(`Only ${chosen.qty} ${unit} left in batch ${chosen.batch.batchNo}`);
      parts.push({ batch: chosen.batch, qty: baseQty });
    } else {
      let remaining = baseQty;
      for (const a of available) {
        if (remaining.lte(0)) break;
        const take = Decimal.min(a.qty, remaining);
        parts.push({ batch: a.batch, qty: take });
        remaining = remaining.minus(take);
      }
      if (remaining.gt(0)) {
        throw conflict(`Insufficient stock for ${product.sku} - ${product.name}: requested ${baseQty}, available ${baseQty.minus(remaining)} ${unit}`);
      }
    }
    for (const p of parts) taken.set(p.batch.id, (taken.get(p.batch.id) ?? ZERO).plus(p.qty));
    return parts;
  }

  async record(tx: EntityManager, m: {
    date: string; batch: Batch; warehouse: Warehouse; type: MovementType; qty: Decimal;
    refType: string; refNo: string; reason: string; username: string;
  }) {
    return tx.save(tx.create(StockMovement, {
      moveDate: m.date, product: m.batch.product, batch: m.batch, warehouse: m.warehouse, type: m.type, qty: m.qty,
      unitCost: m.batch.unitCost, refType: m.refType, refNo: m.refNo, reason: m.reason,
      createdBy: m.username, createdAt: new Date(),
    }));
  }
}
