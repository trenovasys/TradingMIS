import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CanEdit, Username } from '../auth/decorators';
import { localDateTime } from '../common/dates';
import { batchView, productView, warehouseView } from '../common/views';
import { PRODUCT_RELATIONS } from '../masters/masters.service';
import { AdjustmentsService } from './adjustments.service';
import { StockMovement } from './entities';

@Controller('stock-adjustments')
export class AdjustmentsController {
  constructor(private readonly db: DataSource, private readonly adjustments: AdjustmentsService) {}

  @Post() @HttpCode(200) @CanEdit('adjustments')
  async adjust(@Body() body: unknown, @Username() username: string) {
    const { id } = await this.adjustments.adjust(body, username);
    const m = await this.db.manager.findOneOrFail(StockMovement, {
      where: { id },
      relations: {
        product: PRODUCT_RELATIONS, warehouse: true,
        batch: { product: PRODUCT_RELATIONS, enteredUnit: true, shipment: { supplier: true, warehouse: true } },
      },
    });
    return {
      product: productView(m.product), batch: batchView(m.batch, m.batch.shipment), warehouse: warehouseView(m.warehouse),
      id: Number(m.id), moveDate: m.moveDate, type: m.type, qty: Number(m.qty), unitCost: Number(m.unitCost),
      refType: m.refType, refNo: m.refNo, reason: m.reason, createdBy: m.createdBy, createdAt: localDateTime(m.createdAt),
    };
  }
}
