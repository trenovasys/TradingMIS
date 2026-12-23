import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { CanEdit, Username } from '../auth/decorators';
import { localDateTime } from '../common/dates';
import { AdjustmentsService } from './adjustments.service';

@Controller('stock-adjustments')
export class AdjustmentsController {
  constructor(private readonly adjustments: AdjustmentsService) {}

  @Post() @HttpCode(200) @CanEdit('adjustments')
  async adjust(@Body() body: unknown, @Username() username: string) {
    const m = await this.adjustments.adjust(body, username);
    return {
      id: Number(m.id), moveDate: m.moveDate, type: m.type, qty: Number(m.qty), unitCost: Number(m.unitCost),
      refType: m.refType, refNo: m.refNo, reason: m.reason, createdBy: m.createdBy, createdAt: localDateTime(m.createdAt),
    };
  }
}
