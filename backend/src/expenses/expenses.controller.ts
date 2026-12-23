import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Between, DataSource, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { CanEdit, CanView, Roles, Username } from '../auth/decorators';
import { date, oneOf } from '../common/input';
import { categoryView, expenseView } from '../common/views';
import { SHIPMENT_RELATIONS } from '../receiving/shipments.service';
import { Role } from '../users/user.entity';
import { Expense, ExpenseCategory, NATURES } from './entities';
import { ExpensesService } from './expenses.service';

export const EXPENSE_RELATIONS = {
  category: true, account: true, shipment: SHIPMENT_RELATIONS,
} as const;

@Controller()
export class ExpensesController {
  constructor(private readonly db: DataSource, private readonly expenses: ExpensesService) {}

  @Get('expense-categories') @CanView('expenses')
  async categories() {
    return (await this.db.manager.find(ExpenseCategory, { order: { id: 'ASC' } })).map(categoryView);
  }

  @Post('expense-categories') @HttpCode(200) @CanEdit('expenses')
  async createCategory(@Body() body: unknown) {
    return categoryView(await this.expenses.createCategory(body));
  }

  @Get('expenses') @CanView('expenses')
  async all(@Query() query: Record<string, unknown>) {
    const from = date(query.from, 'From'), to = date(query.to, 'To');
    const nature = oneOf(query.nature, NATURES, 'Nature');
    const expenseDate = from && to ? Between(from, to) : from ? MoreThanOrEqual(from) : to ? LessThanOrEqual(to) : undefined;
    const rows = await this.db.manager.find(Expense, {
      where: { ...(expenseDate && { expenseDate }), ...(nature && { nature }) },
      relations: EXPENSE_RELATIONS, order: { expenseDate: 'DESC', id: 'DESC' }, take: 500,
    });
    return rows.map(expenseView);
  }

  @Post('expenses') @HttpCode(200) @CanEdit('expenses')
  async create(@Body() body: unknown, @Username() username: string) {
    const { id } = await this.expenses.create(body, username);
    return expenseView(await this.db.manager.findOneOrFail(Expense, { where: { id }, relations: EXPENSE_RELATIONS }));
  }

  @Delete('expenses/:id') @Roles(Role.OWNER)
  async delete(@Param('id', ParseIntPipe) id: number) {
    await this.expenses.delete(String(id));
  }
}
