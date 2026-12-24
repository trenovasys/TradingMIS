import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { CanEdit, CanView, Roles, Username } from '../auth/decorators';
import { Role } from '../users/user.entity';
import { date, id, oneOf, text } from '../common/input';
import { returnView, saleView } from '../common/views';
import { SALE_TYPES } from '../masters/entities';
import { PRODUCT_RELATIONS } from '../masters/masters.service';
import { Sale, SaleCancellation, SaleReturn } from './entities';
import { ReturnsService } from './returns.service';
import { SalesService } from './sales.service';

const BATCH = { product: PRODUCT_RELATIONS, enteredUnit: true, shipment: { supplier: true, warehouse: true } } as const;
const LINE = { product: PRODUCT_RELATIONS, unit: true, batch: BATCH } as const;
const SALE = { customer: true, account: true, lines: LINE } as const;
const RETURN = {
  customer: true, refundAccount: true, sale: SALE,
  lines: { product: PRODUCT_RELATIONS, batch: BATCH, saleLine: LINE },
} as const;

@Controller()
export class SalesController {
  constructor(
    private readonly db: DataSource,
    private readonly sales: SalesService,
    private readonly returns: ReturnsService,
  ) {}

  @Get('sales') @CanView('sales')
  async all(@Query() query: Record<string, unknown>) {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, ...values: unknown[]) => { where.push(sql); args.push(...values); };
    const from = date(query.from, 'From'), to = date(query.to, 'To');
    const type = oneOf(query.type, SALE_TYPES, 'Type'), customerId = id(query.customerId, 'Customer');
    const needle = text(query.q, 'Search')?.toLowerCase();
    if (from) add('s.sale_date >= ?', from);
    if (to) add('s.sale_date <= ?', to);
    if (type) add('s.type = ?', type);
    if (customerId) add('s.customer_id = ?', customerId);
    if (needle) add('(instr(lower(s.invoice_no), ?) > 0 or instr(lower(c.name), ?) > 0)', needle, needle);
    const rows: { id: string }[] = await this.db.query(
      `select s.id from mis_sale s join mis_customer c on c.id = s.customer_id
       ${where.length ? `where ${where.join(' and ')}` : ''} order by s.sale_date desc, s.id desc limit 500`, args);
    if (!rows.length) return [];
    const sales = await this.db.manager.find(Sale, {
      where: { id: In(rows.map((r) => r.id)) }, relations: SALE, relationLoadStrategy: 'query',
      order: { saleDate: 'DESC', id: 'DESC' },
    });
    return sales.map(saleView);
  }

  @Get('sales/:id') @CanView('sales')
  one(@Param('id', ParseIntPipe) id: number) {
    return this.sale(String(id));
  }

  @Post('sales') @HttpCode(200) @CanEdit('sales')
  async create(@Body() body: unknown, @Username() username: string) {
    return this.sale(await this.sales.create(body, username));
  }

  @Post('sales/:id/cancel') @HttpCode(200) @Roles(Role.OWNER)
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Username() username: string) {
    await this.sales.cancel(String(id), body, username);
    return { cancelled: true };
  }

  @Post('sales/:id/correct') @HttpCode(200) @Roles(Role.OWNER)
  async correct(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Username() username: string) {
    return this.sale(await this.sales.correct(String(id), body, username));
  }

  @Get('sale-cancellations') @CanView('sales')
  async cancellations() {
    const rows = await this.db.manager.find(SaleCancellation, { order: { id: 'DESC' }, take: 100 });
    return rows.map((c) => ({
      id: Number(c.id), invoiceNo: c.invoiceNo, saleDate: c.saleDate, customerName: c.customerName, total: Number(c.total),
      reason: c.reason, replacedBy: c.replacedBy, cancelledBy: c.cancelledBy, cancelledAt: c.cancelledAt,
    }));
  }

  @Get('sale-returns') @CanView('returns')
  allReturns() {
    return this.findReturns({});
  }

  @Get('sales/:id/returns') @CanView('returns')
  async returnsFor(@Param('id', ParseIntPipe) id: number) {
    return (await this.findReturns({ sale: { id: String(id) } })).reverse();
  }

  @Post('sale-returns') @HttpCode(200) @CanEdit('returns')
  async createReturn(@Body() body: unknown, @Username() username: string) {
    const id = await this.returns.create(body, username);
    return (await this.findReturns({ id }))[0];
  }

  private async sale(id: string) {
    const sale = await this.db.manager.findOne(Sale, { where: { id }, relations: SALE, relationLoadStrategy: 'query' });
    if (!sale) throw new NotFoundException();
    return saleView(sale);
  }

  private async findReturns(where: object) {
    const returns = await this.db.manager.find(SaleReturn, {
      where, relations: RETURN, relationLoadStrategy: 'query', order: { returnDate: 'DESC', id: 'DESC' },
    });
    return returns.map(returnView);
  }
}
