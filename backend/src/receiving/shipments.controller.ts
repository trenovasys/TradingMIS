import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CanEdit, CanView, Username } from '../auth/decorators';
import { batchView, expenseView, shipmentView } from '../common/views';
import { Expense } from '../expenses/entities';
import { EXPENSE_RELATIONS } from '../expenses/expenses.controller';
import { Shipment } from '../stock/entities';
import { StockService } from '../stock/stock.service';
import { SHIPMENT_RELATIONS, ShipmentsService } from './shipments.service';

@Controller('shipments')
export class ShipmentsController {
  constructor(
    private readonly db: DataSource,
    private readonly shipments: ShipmentsService,
    private readonly stock: StockService,
  ) {}

  @Get() @CanView('receiving')
  async all() {
    const shipments = await this.db.manager.find(Shipment, {
      relations: SHIPMENT_RELATIONS, order: { arrivalDate: 'DESC', id: 'DESC' },
    });
    return shipments.map(shipmentView);
  }

  @Get(':id') @CanView('receiving')
  async one(@Param('id', ParseIntPipe) id: number) {
    const shipment = await this.db.manager.findOne(Shipment, { where: { id: String(id) }, relations: SHIPMENT_RELATIONS });
    if (!shipment) throw new NotFoundException();
    const onHand = await this.stock.onHandByBatch(this.db.manager, 'shipment', shipment.id);
    return {
      shipment: shipmentView(shipment),
      batches: shipment.batches
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((b) => ({ batch: batchView(b, shipment), onHand: Number(onHand.get(b.id) ?? 0) })),
      payments: (await this.db.manager.find(Expense, {
        where: { shipment: { id: shipment.id } }, relations: EXPENSE_RELATIONS, order: { id: 'ASC' },
      })).map(expenseView),
    };
  }

  @Post() @HttpCode(200) @CanEdit('receiving')
  async receive(@Body() body: unknown, @Username() username: string) {
    return shipmentView(await this.shipments.create(body, username));
  }
}
