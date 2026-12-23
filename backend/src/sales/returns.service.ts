import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { CashService } from '../cash/cash.service';
import type { CashAccount } from '../cash/entities';
import { today } from '../common/dates';
import { money, ZERO } from '../common/decimal';
import { bad } from '../common/errors';
import { date, decimal, id, list, object, text } from '../common/input';
import { StockService } from '../stock/stock.service';
import { Sale, SaleLine, SaleReturn, SaleReturnLine } from './entities';

/** Returned stock goes back to its original batch at its original cost; sales, balance and profit are reversed. */
@Injectable()
export class ReturnsService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly stock: StockService,
    private readonly cash: CashService,
  ) {}

  create(input: unknown, username: string): Promise<string> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const saleId = id(r.saleId, 'Invoice');
      if (!saleId) throw bad('Select the invoice being returned against');
      const requested = list(r.lines, 'Lines');
      if (!requested.length) throw bad('Select at least one item to return');
      // Locked so the same items cannot be returned twice at once.
      if (!(await tx.findOne(Sale, { where: { id: saleId }, lock: { mode: 'pessimistic_write' } }))) {
        throw bad('Unknown invoice');
      }
      const sale = await tx.findOneOrFail(Sale, { where: { id: saleId }, relations: { customer: true } });
      const saleLines = await tx.find(SaleLine, {
        where: { sale: { id: saleId } },
        relations: { product: true, batch: { product: true, shipment: { warehouse: true } } },
      });
      const returnDate = date(r.returnDate, 'Return date') ?? today();

      const drafts: SaleReturnLine[] = [];
      let net = ZERO, tax = ZERO, cost = ZERO;
      for (const request of requested) {
        const qty = decimal(request.qty, 'Return quantity');
        if (!qty || qty.lte(0)) continue;
        const lineId = id(request.saleLineId, 'Invoice line');
        const sl = saleLines.find((x) => x.id === lineId);
        if (!sl) throw bad(`Line does not belong to invoice ${sale.invoiceNo}`);
        const baseQty = qty.times(sl.factor);
        const remaining = sl.baseQty.minus(sl.returnedBaseQty);
        if (baseQty.gt(remaining)) {
          throw bad(`Cannot return ${qty} of ${sl.product.name}: only ${remaining.div(sl.factor).toDecimalPlaces(4)} left to return`);
        }
        const share = baseQty.div(sl.baseQty).toDecimalPlaces(10);
        const whole = baseQty.eq(remaining) && sl.returnedBaseQty.isZero();
        const lineNet = whole ? sl.netAmount : money(sl.netAmount.times(share));
        const lineTax = whole ? sl.taxAmount : money(sl.taxAmount.times(share));
        drafts.push(tx.create(SaleReturnLine, {
          saleLine: sl, product: sl.product, batch: sl.batch, qty, baseQty,
          netAmount: lineNet, taxAmount: lineTax, total: lineNet.plus(lineTax), unitCost: sl.unitCost,
        }));
        sl.returnedBaseQty = sl.returnedBaseQty.plus(baseQty);
        net = net.plus(lineNet);
        tax = tax.plus(lineTax);
        cost = cost.plus(money(baseQty.times(sl.unitCost)));
      }
      if (!drafts.length) throw bad('Enter a return quantity for at least one item');

      const total = net.plus(tax);
      const refund = money(decimal(r.refundAmount, 'Refund') ?? ZERO);
      if (refund.lt(0) || refund.gt(total)) throw bad(`Refund must be between 0 and the return value ${total.toFixed(2)}`);
      let refundAccount: CashAccount | null = null;
      if (refund.gt(0)) refundAccount = await this.cash.resolve(tx, id(r.refundAccountId, 'Account'), 'CASH');

      const returnNo = await this.accounting.nextNumber(tx, 'RETURN', 'SRN');
      const saved = await tx.save(tx.create(SaleReturn, {
        returnNo, returnDate, sale, customer: sale.customer, netAmount: net, taxAmount: tax, total, cogsTotal: cost,
        refundAmount: refund, refundAccount, notes: text(r.notes, 'Notes'), createdBy: username, createdAt: new Date(),
      }));
      for (const line of drafts) {
        line.saleReturn = saved;
        await tx.save(line);
        await this.stock.record(tx, {
          date: returnDate, batch: line.batch, warehouse: line.batch.shipment.warehouse, type: 'SALE_RETURN',
          qty: line.baseQty, refType: 'RETURN', refNo: returnNo, reason: `Returned against ${sale.invoiceNo}`, username,
        });
      }
      for (const sl of saleLines) await tx.update(SaleLine, { id: sl.id }, { returnedBaseQty: sl.returnedBaseQty });
      await tx.update(Sale, { id: sale.id }, {
        returnedAmount: sale.returnedAmount.plus(total),
        returnedNet: sale.returnedNet.plus(net),
        returnedCogs: sale.returnedCogs.plus(cost),
      });
      await this.accounting.post(tx, returnDate, `Sales return ${returnNo} against ${sale.invoiceNo}`, 'RETURN', returnNo,
        dr(Heads.SALES_RETURNS, net),
        dr(Heads.SALES_TAX, tax),
        cr(Heads.AR, total),
        dr(Heads.INVENTORY, cost),
        cr(Heads.COGS, cost),
        ...(refundAccount ? [dr(Heads.AR, refund), cr(refundAccount.headCode, refund)] : []));
      return saved.id;
    });
  }
}
