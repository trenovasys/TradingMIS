import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { today } from '../common/dates';
import { Decimal, money, ZERO } from '../common/decimal';
import { bad, conflict } from '../common/errors';
import { date, decimal, id, list, object, text } from '../common/input';
import { Product, Supplier, Unit, Warehouse } from '../masters/entities';
import { PRODUCT_RELATIONS } from '../masters/masters.service';
import { Batch, Shipment } from '../stock/entities';
import { StockService } from '../stock/stock.service';

export const SHIPMENT_RELATIONS = {
  supplier: true, warehouse: true, batches: { enteredUnit: true, product: PRODUCT_RELATIONS },
} as const;

/** Stock receiving: the shipment, its batches, the stock movements and the journal are saved together or not at all. */
@Injectable()
export class ShipmentsService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly stock: StockService,
  ) {}

  create(input: unknown, username: string): Promise<Shipment> {
    const r = object(input);
    return this.db.transaction(async (tx) => {
      const lines = list(r.lines, 'Lines');
      if (!lines.length) throw bad('Add at least one product line');
      const supplierId = id(r.supplierId, 'Supplier');
      if (!supplierId) throw bad('Supplier is required');
      const supplier = await tx.findOneBy(Supplier, { id: supplierId });
      if (!supplier) throw bad('Unknown supplier');
      const warehouse = await this.warehouse(tx, id(r.warehouseId, 'Warehouse'));

      const shipmentNo = text(r.shipmentNo, 'Shipment number') ?? (await this.accounting.nextNumber(tx, 'SHIPMENT', 'SHP'));
      if (await tx.existsBy(Shipment, { shipmentNo })) throw bad(`Shipment number ${shipmentNo} already exists`);
      const containerNo = text(r.containerNo, 'Container number');
      if (!containerNo) throw bad('Container number is required - every batch belongs to a container');
      const arrivalDate = date(r.arrivalDate, 'Arrival date') ?? today();

      let total = ZERO;
      const batches: Batch[] = [];
      const batchNos = new Set<string>();
      for (const [i, l] of lines.entries()) {
        const label = `Line ${i + 1}`;
        const productId = id(l.productId, `${label}: product`);
        if (!productId) throw bad(`${label}: product is required`);
        const product = await tx.findOne(Product, { where: { id: productId }, relations: PRODUCT_RELATIONS });
        if (!product) throw bad('Unknown product');
        const unitId = id(l.unitId, `${label}: unit`);
        const unit = unitId ? await tx.findOneBy(Unit, { id: unitId }) : product.baseUnit;
        if (!unit) throw bad('Unknown unit');
        const qty = decimal(l.qty, `${label}: quantity`);
        if (!qty || qty.lte(0)) throw bad(`${label}: quantity must be greater than zero`);
        const cost = decimal(l.unitCost, `${label}: final product cost`);
        if (!cost || cost.lt(0)) throw bad(`${label}: final product cost is required`);
        const factor = this.stock.factor(product, unit);

        const batchNo = text(l.batchNo, `${label}: batch number`) ?? `${containerNo}-${String(i + 1).padStart(2, '0')}`;
        if (batchNos.has(batchNo) || (await tx.existsBy(Batch, { batchNo }))) {
          throw bad(`Batch number ${batchNo} already exists`);
        }
        batchNos.add(batchNo);
        batches.push(tx.create(Batch, {
          product, batchNo, enteredUnit: unit, enteredQty: qty, enteredUnitCost: cost,
          receivedQty: qty.times(factor),
          unitCost: cost.div(factor).toDecimalPlaces(4, Decimal.ROUND_HALF_UP),
        }));
        total = total.plus(money(qty.times(cost)));
      }

      const payable = money(decimal(r.payableAmount, 'Payable amount') ?? ZERO);
      if (payable.lt(0) || payable.gt(total)) {
        throw bad(`Payable to supplier must be between 0 and the shipment value ${total.toFixed(2)}`);
      }

      const shipment = await tx.save(tx.create(Shipment, {
        shipmentNo, containerNo, arrivalDate, supplier, warehouse, notes: text(r.notes, 'Notes'),
        payableAmount: payable, totalCost: total, createdBy: username, createdAt: new Date(),
      }));
      for (const batch of batches) {
        batch.shipment = shipment;
        await tx.save(batch);
        await this.stock.record(tx, {
          date: arrivalDate, batch, warehouse, type: 'RECEIPT', qty: batch.receivedQty,
          refType: 'SHIPMENT', refNo: shipmentNo, reason: 'Stock received', username,
        });
      }
      await this.accounting.post(tx, arrivalDate, `Stock received ${shipmentNo} from ${supplier.name}`, 'SHIPMENT', shipmentNo,
        dr(Heads.INVENTORY, total), cr(Heads.AP, payable), cr(Heads.IMPORT_CLEARING, total.minus(payable)));
      return tx.findOneOrFail(Shipment, { where: { id: shipment.id }, relations: SHIPMENT_RELATIONS });
    });
  }

  private async warehouse(tx: EntityManager, warehouseId: string | null): Promise<Warehouse> {
    if (warehouseId) {
      const chosen = await tx.findOneBy(Warehouse, { id: warehouseId });
      if (!chosen) throw bad('Unknown warehouse');
      return chosen;
    }
    const first = await tx.findOne(Warehouse, { where: { active: true }, order: { id: 'ASC' } });
    if (!first) throw conflict('No warehouse configured');
    return first;
  }
}
