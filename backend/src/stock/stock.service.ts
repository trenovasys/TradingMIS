import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Decimal, ZERO } from '../common/decimal';
import { bad } from '../common/errors';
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
  async onHandByBatch(db: EntityManager, by: 'shipment' | 'product', id: string): Promise<Map<string, Decimal>> {
    const rows: { batch_id: string; qty: string }[] = await db.query(
      `select b.id as batch_id, coalesce(sum(m.qty), 0) as qty
         from mis_batch b left join mis_stock_movement m on m.batch_id = b.id
        where b.${by === 'shipment' ? 'shipment_id' : 'product_id'} = ? group by b.id`, [id]);
    return new Map(rows.map((r) => [String(r.batch_id), new Decimal(r.qty)]));
  }

  /** Batches of a product that still have stock, oldest arrival first. */
  async availableBatches(db: EntityManager, productId: string): Promise<{ batch: Batch; available: Decimal }[]> {
    const onHand = await this.onHandByBatch(db, 'product', productId);
    const batches = await db.find(Batch, {
      where: { product: { id: productId } },
      relations: { shipment: true },
      order: { shipment: { arrivalDate: 'ASC' }, id: 'ASC' },
    });
    return batches
      .map((batch) => ({ batch, available: onHand.get(batch.id) ?? ZERO }))
      .filter((a) => a.available.gt(0));
  }

  async record(tx: EntityManager, m: {
    date: string; batch: Batch; warehouse: Warehouse; type: MovementType; qty: Decimal;
    refType: string; refNo: string; reason: string; username: string;
  }) {
    await tx.save(tx.create(StockMovement, {
      moveDate: m.date, product: m.batch.product, batch: m.batch, warehouse: m.warehouse, type: m.type, qty: m.qty,
      unitCost: m.batch.unitCost, refType: m.refType, refNo: m.refNo, reason: m.reason,
      createdBy: m.username, createdAt: new Date(),
    }));
  }
}
