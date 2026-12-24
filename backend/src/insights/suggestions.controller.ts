import { Controller, Get, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { CashAccount } from '../cash/entities';
import { CanView } from '../auth/decorators';
import { bad } from '../common/errors';
import { id, oneOf } from '../common/input';
import { Expense } from '../expenses/entities';
import { Customer } from '../masters/entities';
import { Receipt, SupplierPayment } from '../payments/entities';
import { Sale, SaleLine } from '../sales/entities';
import { Batch, Shipment } from '../stock/entities';

/** How many recent lines are searched for a product's last price or cost. */
const HISTORY = 500;

/** The way money moved last time. A closed account is not suggested. */
const payment = (last: { method: string | null; account: CashAccount | null } | null) => ({
  method: last?.method ?? null,
  accountId: last?.account?.active ? Number(last.account.id) : null,
});

/** Keeps the first (newest) entry for each product. */
function newestPerProduct<T extends { productId: number }>(entries: T[]): T[] {
  const seen = new Map<number, T>();
  for (const e of entries) if (!seen.has(e.productId)) seen.set(e.productId, e);
  return [...seen.values()];
}

const required = (value: unknown, label: string) => {
  const parsed = id(value, label);
  if (!parsed) throw bad(`${label} is required`);
  return parsed;
};

/** Read-only defaults for the entry screens, taken from earlier entries. */
@Controller('suggestions')
export class SuggestionsController {
  constructor(private readonly db: DataSource) {}

  @Get('sale') @CanView('sales')
  async sale(@Query() query: Record<string, unknown>) {
    const customerId = required(query.customerId, 'Customer');
    const type = oneOf(query.type, ['RETAIL', 'WHOLESALE'] as const, 'Type') ?? 'RETAIL';
    const customer = await this.db.manager.findOneBy(Customer, { id: customerId });
    if (!customer) throw bad('Unknown customer');
    const order = { saleDate: 'DESC', id: 'DESC' } as const;
    const last = await this.db.manager.find(Sale, {
      where: { customer: { id: customerId } }, relations: { account: true }, order, take: 20,
    });
    // Walk-in buyers are different people each time, so they always get the list price.
    const lines = customer.walkIn ? [] : await this.db.manager.find(SaleLine, {
      where: { sale: { customer: { id: customerId }, type } },
      relations: { sale: true, product: true }, order: { sale: order, id: 'DESC' }, take: HISTORY,
    });
    const paid = last.find((s) => s.paymentMethod && s.paymentMethod !== 'CREDIT');
    return {
      ...payment(paid ? { method: paid.paymentMethod, account: paid.account } : null),
      prices: newestPerProduct(lines.filter((l) => l.rate.gt(0)).map((l) => ({
        productId: Number(l.product.id), baseRate: l.rate.div(l.factor).toNumber(), date: l.sale.saleDate,
      }))),
    };
  }

  @Get('receiving') @CanView('receiving')
  async receiving(@Query() query: Record<string, unknown>) {
    const supplierId = required(query.supplierId, 'Supplier');
    const order = { arrivalDate: 'DESC', id: 'DESC' } as const;
    const last = await this.db.manager.find(Shipment, {
      where: { supplier: { id: supplierId } }, relations: { warehouse: true }, order, take: 1,
    });
    const batches = await this.db.manager.find(Batch, {
      where: { shipment: { supplier: { id: supplierId } } },
      relations: { shipment: true, product: true }, order: { shipment: order, id: 'DESC' }, take: HISTORY,
    });
    return {
      warehouseId: last[0] ? Number(last[0].warehouse.id) : null,
      costs: newestPerProduct(batches.map((b) => ({
        productId: Number(b.product.id), baseCost: b.unitCost.toNumber(), date: b.shipment.arrivalDate,
      }))),
    };
  }

  @Get('receipt') @CanView('receipts')
  async receipt(@Query() query: Record<string, unknown>) {
    const customerId = required(query.customerId, 'Customer');
    const rows = await this.db.manager.find(Receipt, {
      where: { customer: { id: customerId } }, relations: { account: true },
      order: { receiptDate: 'DESC', id: 'DESC' }, take: 1,
    });
    return payment(rows[0] ?? null);
  }

  @Get('supplier-payment') @CanView('supplierpay')
  async supplierPayment(@Query() query: Record<string, unknown>) {
    const supplierId = required(query.supplierId, 'Supplier');
    const rows = await this.db.manager.find(SupplierPayment, {
      where: { supplier: { id: supplierId } }, relations: { account: true },
      order: { paymentDate: 'DESC', id: 'DESC' }, take: 1,
    });
    return payment(rows[0] ?? null);
  }

  @Get('expense') @CanView('expenses')
  async expense(@Query() query: Record<string, unknown>) {
    const categoryId = required(query.categoryId, 'Category');
    const rows = await this.db.manager.find(Expense, {
      where: { category: { id: categoryId } }, relations: { account: true },
      order: { expenseDate: 'DESC', id: 'DESC' }, take: 1,
    });
    return payment(rows[0] ?? null);
  }
}
