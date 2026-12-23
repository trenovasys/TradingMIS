import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { LedgerService } from '../accounting/ledger.service';
import { CashService } from '../cash/cash.service';
import type { CashAccount } from '../cash/entities';
import { today } from '../common/dates';
import { Decimal, money, ZERO } from '../common/decimal';
import { bad, conflict } from '../common/errors';
import { Body, date, decimal, id, list, object, oneOf, text } from '../common/input';
import { Customer, Product, SALE_TYPES, Unit } from '../masters/entities';
import { PRODUCT_RELATIONS } from '../masters/masters.service';
import { StockService } from '../stock/stock.service';
import { Sale, SaleLine } from './entities';

const lock = { mode: 'pessimistic_write' } as const;

/**
 * Wholesale and retail invoicing: stock comes from the oldest batches (or a chosen one) at each batch's own cost,
 * and stock, payment and journal are saved in one transaction.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly stock: StockService,
    private readonly ledger: LedgerService,
    private readonly cash: CashService,
  ) {}

  create(input: unknown, username: string): Promise<string> {
    const r = object(input);
    // READ COMMITTED: after waiting for a lock, the next read sees what the other sale saved.
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const lines = list(r.lines, 'Lines');
      if (!lines.length) throw bad('Add at least one product');
      const type = oneOf(r.type, SALE_TYPES, 'Sale type') ?? 'RETAIL';
      const customer = await this.customer(tx, id(r.customerId, 'Customer'));
      const saleDate = date(r.saleDate, 'Sale date') ?? today();

      // Lock products in a fixed order so two sales cannot deadlock or both take the last unit.
      const productIds = [...new Set(lines.map((l) => id(l.productId, 'Product')).filter((p): p is string => !!p))];
      for (const productId of productIds.sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))) {
        await tx.findOne(Product, { where: { id: productId }, lock });
      }

      const sale = tx.create(Sale, {
        saleDate, type, customer, remarks: text(r.remarks, 'Remarks'), createdBy: username, createdAt: new Date(),
      });
      const drafts: SaleLine[] = [];
      const taken = new Map<string, Decimal>(); // stock already used by earlier lines of this invoice
      let gross = ZERO, discount = ZERO, tax = ZERO, total = ZERO, cogs = ZERO;
      for (const [i, l] of lines.entries()) {
        for (const line of await this.lines(tx, l, i + 1, type, taken)) {
          drafts.push(line.line);
          gross = gross.plus(line.gross);
          discount = discount.plus(line.line.discount);
          tax = tax.plus(line.line.taxAmount);
          total = total.plus(line.line.lineTotal);
          cogs = cogs.plus(money(line.line.baseQty.times(line.line.unitCost)));
        }
      }
      Object.assign(sale, { grossAmount: gross, discountTotal: discount, taxTotal: tax, total, cogsTotal: cogs });

      const paid = money(decimal(r.paidAmount, 'Paid amount') ?? (customer.walkIn ? total : ZERO));
      if (paid.lt(0) || paid.gt(total)) throw bad(`Paid amount must be between 0 and the invoice total ${total.toFixed(2)}`);
      if (customer.walkIn && paid.lt(total)) {
        throw bad('Credit sales need a named customer - select or create the customer first');
      }
      if (!customer.walkIn && customer.creditLimit.gt(0) && r.overrideCreditLimit !== true) {
        const after = (await this.ledger.customerBalance(tx, customer.id)).plus(total.minus(paid));
        if (after.gt(customer.creditLimit)) {
          throw conflict(`Credit limit exceeded for ${customer.name}: balance would be ${after.toFixed(2)}`
            + ` against a limit of ${customer.creditLimit.toFixed(2)}`);
        }
      }
      const method = text(r.paymentMethod, 'Payment method');
      let account: CashAccount | null = null;
      if (paid.gt(0)) account = await this.cash.resolve(tx, id(r.accountId, 'Account'), method);
      Object.assign(sale, {
        account, paymentMethod: method ?? (paid.gt(0) ? 'CASH' : 'CREDIT'), paidAtSale: paid, paidAmount: paid,
      });
      sale.invoiceNo = await this.accounting.nextNumber(tx, 'INVOICE', 'INV');
      await tx.save(sale);

      for (const line of drafts) {
        line.sale = sale;
        await tx.save(line);
        await this.stock.record(tx, {
          date: saleDate, batch: line.batch, warehouse: line.batch.shipment.warehouse, type: 'SALE',
          qty: line.baseQty.negated(), refType: 'SALE', refNo: sale.invoiceNo, reason: `Sold to ${customer.name}`, username,
        });
      }
      await this.accounting.post(tx, saleDate, `Sale ${sale.invoiceNo} - ${customer.name}`, 'SALE', sale.invoiceNo,
        ...(account ? [dr(account.headCode, paid)] : []),
        dr(Heads.AR, total.minus(paid)),
        cr(Heads.SALES, gross.minus(discount)),
        cr(Heads.SALES_TAX, tax),
        dr(Heads.COGS, cogs),
        cr(Heads.INVENTORY, cogs));
      return sale.id;
    });
  }

  private async customer(tx: EntityManager, customerId: string | null): Promise<Customer> {
    const where = customerId ? { id: customerId } : { walkIn: true };
    // The walk-in customer is not locked: it has no credit limit, and locking it would queue every cash sale.
    const found = await tx.findOneBy(Customer, where);
    if (!found) throw bad(customerId ? 'Unknown customer' : 'Select a customer');
    if (!found.walkIn) await tx.findOne(Customer, { where: { id: found.id }, lock });
    const customer = await tx.findOneByOrFail(Customer, { id: found.id });
    if (!customer.active) throw bad(`Customer ${customer.name} is inactive`);
    return customer;
  }

  /** One typed line becomes one invoice line per batch it draws from. */
  private async lines(tx: EntityManager, l: Body, number: number, type: string, taken: Map<string, Decimal>) {
    const label = `Line ${number}`;
    const productId = id(l.productId, `${label}: product`);
    if (!productId) throw bad(`${label}: product is required`);
    const product = await tx.findOne(Product, { where: { id: productId }, relations: PRODUCT_RELATIONS });
    if (!product) throw bad('Unknown product');
    if (!product.active) throw bad(`Product ${product.sku} is inactive`);
    const unitId = id(l.unitId, `${label}: unit`);
    const unit = unitId ? await tx.findOneBy(Unit, { id: unitId }) : product.baseUnit;
    if (!unit) throw bad('Unknown unit');
    const qty = decimal(l.qty, `${label}: quantity`);
    if (!qty || qty.lte(0)) throw bad(`${label}: quantity must be greater than zero`);
    const factor = this.stock.factor(product, unit);
    const baseQty = qty.times(factor);

    let rate = decimal(l.rate, `${label}: rate`);
    if (!rate) {
      let perBase = type === 'WHOLESALE' ? product.wholesalePrice : product.retailPrice;
      if (!perBase || perBase.isZero()) perBase = product.sellingPrice;
      rate = (perBase ?? ZERO).times(factor);
    }
    if (rate.lt(0)) throw bad(`${label}: rate cannot be negative`);
    const lineGross = money(qty.times(rate));
    const lineDiscount = money(decimal(l.discount, `${label}: discount`) ?? ZERO);
    if (lineDiscount.lt(0) || lineDiscount.gt(lineGross)) throw bad(`${label}: discount must be between 0 and the line amount`);
    const taxPct = decimal(l.taxPct, `${label}: tax`) ?? ZERO;

    const parts = await this.stock.allocate(tx, product, baseQty, id(l.batchId, `${label}: batch`), taken);
    let grossLeft = lineGross, discountLeft = lineDiscount;
    return parts.map((part, i) => {
      const last = i === parts.length - 1;
      const share = part.qty.div(baseQty).toDecimalPlaces(10);
      const gross = last ? grossLeft : money(lineGross.times(share));
      const discount = last ? discountLeft : money(lineDiscount.times(share));
      grossLeft = grossLeft.minus(gross);
      discountLeft = discountLeft.minus(discount);
      const netAmount = gross.minus(discount);
      const taxAmount = money(netAmount.times(taxPct).div(100).toDecimalPlaces(6));
      const line = tx.create(SaleLine, {
        product, batch: part.batch, unit, qty: part.qty.div(factor).toDecimalPlaces(4), factor, baseQty: part.qty, rate,
        discount, taxPct, netAmount, taxAmount, lineTotal: netAmount.plus(taxAmount), unitCost: part.batch.unitCost,
        returnedBaseQty: ZERO,
      });
      return { line, gross };
    });
  }
}
