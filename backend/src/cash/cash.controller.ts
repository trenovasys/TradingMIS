import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CanEdit, CanView, Roles, Username } from '../auth/decorators';
import { accountView, voucherView } from '../common/views';
import { Role } from '../users/user.entity';
import { CashService } from './cash.service';
import { CashAccount, CashVoucher } from './entities';

@Controller()
export class CashController {
  constructor(private readonly db: DataSource, private readonly cash: CashService) {}

  @Get('accounts') @CanView('cash', 'sales', 'receipts', 'expenses')
  async accounts() {
    const rows: { head_code: string; balance: string }[] = await this.db.query(
      'select head_code, sum(debit - credit) as balance from mis_journal_line group by head_code');
    const balances = new Map(rows.map((r) => [r.head_code, r.balance]));
    const accounts = await this.db.manager.find(CashAccount, { order: { id: 'ASC' } });
    return accounts.map((a) => ({ account: accountView(a), balance: Number(balances.get(a.headCode) ?? 0) }));
  }

  @Post('accounts') @HttpCode(200) @CanEdit('cash')
  async createAccount(@Body() body: unknown) {
    return accountView(await this.cash.saveAccount(null, body));
  }

  @Put('accounts/:id') @CanEdit('cash')
  async updateAccount(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return accountView(await this.cash.saveAccount(String(id), body));
  }

  @Get('vouchers') @CanView('cash')
  async vouchers() {
    const rows = await this.db.manager.find(CashVoucher, {
      relations: { account: true, toAccount: true }, order: { voucherDate: 'DESC', id: 'DESC' }, take: 500,
    });
    return rows.map(voucherView);
  }

  @Post('vouchers') @HttpCode(200) @CanEdit('cash')
  async createVoucher(@Body() body: unknown, @Username() username: string) {
    return voucherView(await this.cash.createVoucher(body, username));
  }

  @Delete('vouchers/:id') @Roles(Role.OWNER)
  async deleteVoucher(@Param('id', ParseIntPipe) id: number) {
    await this.cash.deleteVoucher(String(id));
  }
}
