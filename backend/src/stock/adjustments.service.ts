import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { today } from '../common/dates';
import { money, ZERO } from '../common/decimal';
import { bad, conflict } from '../common/errors';
import { date, decimal, id, object, oneOf, text } from '../common/input';
import { Product, Unit } from '../masters/entities';
import { PRODUCT_RELATIONS } from '../masters/masters.service';
import { Batch } from './entities';
import { StockService } from './stock.service';

const TYPES = ['DAMAGED', 'MISSING', 'CORRECTION', 'OTHER_ADJUSTMENT'] as const;

/** Every adjustment needs a reason and leaves a stock movement and a journal behind. */
@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly stock: StockService,
  ) {}

  adjust(input: unknown, username: string) {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const batchId = id(r.batchId, 'Batch');
      if (!batchId) throw bad('Select the batch to adjust');
      if (!TYPES.includes(r.type as never)) throw bad('Adjustment type must be DAMAGED, MISSING, CORRECTION or OTHER_ADJUSTMENT');
      const type = oneOf(r.type, TYPES, 'Type')!;
      const reason = text(r.reason, 'Reason');
      if (!reason) throw bad('A reason is required for every adjustment');
      const qty = decimal(r.qty, 'Quantity');
      if (!qty || qty.lte(0)) throw bad('Quantity must be greater than zero');
      const batch = await tx.findOne(Batch, { where: { id: batchId }, relations: { product: true, shipment: { warehouse: true } } });
      if (!batch) throw bad('Unknown batch');
      await tx.findOne(Product, { where: { id: batch.product.id }, lock: { mode: 'pessimistic_write' } });
      const product = await tx.findOneOrFail(Product, { where: { id: batch.product.id }, relations: PRODUCT_RELATIONS });
      const unitId = id(r.unitId, 'Unit');
      const unit = unitId ? await tx.findOneBy(Unit, { id: unitId }) : product.baseUnit;
      if (!unit) throw bad('Unknown unit');

      const base = qty.times(this.stock.factor(product, unit));
      const increase = (type === 'CORRECTION' || type === 'OTHER_ADJUSTMENT') && r.increase === true;
      const onHand = (await this.stock.onHandByBatch(tx, 'product', product.id)).get(batch.id) ?? ZERO;
      if (!increase && onHand.lt(base)) {
        throw conflict(`Batch ${batch.batchNo} only has ${onHand} ${product.baseUnit.name} on hand`);
      }
      const adjustmentDate = date(r.date, 'Date') ?? today();
      const no = await this.accounting.nextNumber(tx, 'STOCKADJ', 'ADJ');
      const movement = await this.stock.record(tx, {
        date: adjustmentDate, batch, warehouse: batch.shipment.warehouse, type, qty: increase ? base : base.negated(),
        refType: 'ADJUSTMENT', refNo: no, reason, username,
      });
      const value = money(base.times(batch.unitCost));
      await this.accounting.post(tx, adjustmentDate,
        `Stock adjustment (${type.toLowerCase().replace(/_/g, ' ')}) ${batch.batchNo}: ${reason}`, 'STOCK_ADJ', no,
        ...(increase
          ? [dr(Heads.INVENTORY, value), cr(Heads.STOCK_LOSS, value)]
          : [dr(Heads.STOCK_LOSS, value), cr(Heads.INVENTORY, value)]));
      return movement;
    });
  }
}
