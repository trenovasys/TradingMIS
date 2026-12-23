import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { canEdit } from '../access/access';
import { CanEdit, CanView, Username } from '../auth/decorators';
import { bad } from '../common/errors';
import { id, oneOf } from '../common/input';
import { adjustmentView, receiptView, supplierPaymentView } from '../common/views';
import { Role } from '../users/user.entity';
import { PARTY_TYPES, PartyAdjustment, Receipt, SupplierPayment } from './entities';
import { PaymentsService } from './payments.service';

@Controller()
export class PaymentsController {
  constructor(private readonly db: DataSource, private readonly payments: PaymentsService) {}

  @Get('receipts') @CanView('receipts')
  async receipts() {
    const rows = await this.db.manager.find(Receipt, {
      relations: { customer: true, account: true }, order: { receiptDate: 'DESC', id: 'DESC' }, take: 500,
    });
    return rows.map(receiptView);
  }

  @Post('receipts') @HttpCode(200) @CanEdit('receipts')
  async receive(@Body() body: unknown, @Username() username: string) {
    return receiptView(await this.payments.receive(body, username));
  }

  @Get('supplier-payments') @CanView('supplierpay')
  async supplierPayments() {
    const rows = await this.db.manager.find(SupplierPayment, {
      relations: { supplier: true, account: true }, order: { paymentDate: 'DESC', id: 'DESC' }, take: 500,
    });
    return rows.map(supplierPaymentView);
  }

  @Post('supplier-payments') @HttpCode(200) @CanEdit('supplierpay')
  async paySupplier(@Body() body: unknown, @Username() username: string) {
    return supplierPaymentView(await this.payments.paySupplier(body, username));
  }

  @Get('party-adjustments') @CanView('customers', 'suppliers')
  async adjustments(@Query() query: Record<string, unknown>) {
    const partyType = oneOf(query.type, PARTY_TYPES, 'Type');
    const partyId = id(query.id, 'Id');
    if (!partyType || !partyId) throw bad('Party is required');
    const rows = await this.db.manager.find(PartyAdjustment, {
      where: { partyType, partyId }, order: { adjDate: 'ASC', id: 'ASC' },
    });
    return rows.map(adjustmentView);
  }

  @Post('party-adjustments') @HttpCode(200)
  async adjust(@Body() body: unknown, @Req() request: { user: { role: Role; username: string } }) {
    const { role, username } = request.user;
    if (!canEdit(role, 'receipts') && !canEdit(role, 'supplierpay')) throw new ForbiddenException();
    return adjustmentView(await this.payments.adjust(body, username));
  }
}
