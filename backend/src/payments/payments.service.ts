import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { CashService } from '../cash/cash.service';
import { today } from '../common/dates';
import { Decimal, money, ZERO } from '../common/decimal';
import { bad } from '../common/errors';
import { date, decimal, id, object, oneOf, text } from '../common/input';
import { Customer, Supplier } from '../masters/entities';
import { Sale } from '../sales/entities';
import { PARTY_TYPES, PartyAdjustment, Receipt, SupplierPayment } from './entities';

const lock = { mode: 'pessimistic_write' } as const;

/** Customer receipts, supplier payments and manual balance corrections. */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly cash: CashService,
  ) {}

  receive(input: unknown, username: string): Promise<Receipt> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const amount = this.positive(r.amount);
      const customerId = id(r.customerId, 'Customer');
      if (!customerId) throw bad('Customer is required');
      // Locked so two receipts cannot settle the same invoice twice.
      const customer = await tx.findOne(Customer, { where: { id: customerId }, lock });
      if (!customer) throw bad('Unknown customer');
      const method = text(r.method, 'Method');
      const account = await this.cash.resolve(tx, id(r.accountId, 'Account'), method);
      const receiptDate = date(r.date, 'Date') ?? today();
      const receiptNo = await this.accounting.nextNumber(tx, 'RECEIPT', 'RCP');
      const saved = await tx.save(tx.create(Receipt, {
        receiptNo, receiptDate, customer, amount, method, account,
        reference: text(r.reference, 'Reference'), notes: text(r.notes, 'Notes'),
        createdBy: username, createdAt: new Date(),
      }));
      await this.settleOldestFirst(tx, customer.id, amount);
      await this.accounting.post(tx, receiptDate, `Payment received from ${customer.name}`, 'RECEIPT', receiptNo,
        dr(account.headCode, amount), cr(Heads.AR, amount));
      return saved;
    });
  }

  paySupplier(input: unknown, username: string): Promise<SupplierPayment> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const amount = this.positive(r.amount);
      const supplierId = id(r.supplierId, 'Supplier');
      if (!supplierId) throw bad('Supplier is required');
      const supplier = await tx.findOneBy(Supplier, { id: supplierId });
      if (!supplier) throw bad('Unknown supplier');
      const method = text(r.method, 'Method');
      const account = await this.cash.resolve(tx, id(r.accountId, 'Account'), method);
      const paymentDate = date(r.date, 'Date') ?? today();
      const paymentNo = await this.accounting.nextNumber(tx, 'SUPPAY', 'SPY');
      const saved = await tx.save(tx.create(SupplierPayment, {
        paymentNo, paymentDate, supplier, amount, method, account,
        reference: text(r.reference, 'Reference'), notes: text(r.notes, 'Notes'),
        createdBy: username, createdAt: new Date(),
      }));
      await this.accounting.post(tx, paymentDate, `Payment to supplier ${supplier.name}`, 'SUPPLIER_PAYMENT', paymentNo,
        dr(Heads.AP, amount), cr(account.headCode, amount));
      return saved;
    });
  }

  adjust(input: unknown, username: string): Promise<PartyAdjustment> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const partyType = oneOf(r.partyType, PARTY_TYPES, 'Party type');
      const partyId = id(r.partyId, 'Party');
      if (!partyType || !partyId) throw bad('Party is required');
      const amount = money(decimal(r.amount, 'Amount') ?? ZERO);
      if (amount.isZero()) throw bad('Adjustment amount cannot be zero');
      const reason = text(r.reason, 'Reason');
      if (!reason) throw bad('A reason is required for every adjustment');
      const party = partyType === 'CUSTOMER'
        ? await tx.findOneBy(Customer, { id: partyId })
        : await tx.findOneBy(Supplier, { id: partyId });
      if (!party) throw bad(partyType === 'CUSTOMER' ? 'Unknown customer' : 'Unknown supplier');

      const adjDate = date(r.date, 'Date') ?? today();
      const saved = await tx.save(tx.create(PartyAdjustment, {
        partyType, partyId, adjDate, amount, reason, createdBy: username, createdAt: new Date(),
      }));
      const abs = amount.abs();
      const up = amount.gt(0);
      const customer = partyType === 'CUSTOMER';
      const lines = customer
        ? (up ? [dr(Heads.AR, abs), cr(Heads.OTHER_INCOME, abs)] : [dr(Heads.OTHER_EXPENSE, abs), cr(Heads.AR, abs)])
        : (up ? [dr(Heads.OTHER_EXPENSE, abs), cr(Heads.AP, abs)] : [dr(Heads.AP, abs), cr(Heads.OTHER_INCOME, abs)]);
      await this.accounting.post(tx, adjDate, `${customer ? 'Customer' : 'Supplier'} adjustment - ${party.name}: ${reason}`,
        'PARTY_ADJ', `ADJ-${saved.id}`, ...lines);
      return saved;
    });
  }

  private positive(value: unknown): Decimal {
    const amount = money(decimal(value, 'Amount') ?? ZERO);
    if (amount.lte(0)) throw bad('Amount must be greater than zero');
    return amount;
  }

  /** Oldest unpaid invoices are settled first so overdue ageing stays honest. */
  private async settleOldestFirst(tx: EntityManager, customerId: string, amount: Decimal) {
    const sales = await tx.find(Sale, {
      where: { customer: { id: customerId } }, order: { saleDate: 'ASC', id: 'ASC' }, lock,
    });
    let left = amount;
    for (const sale of sales) {
      if (left.lte(0)) break;
      const open = sale.total.minus(sale.paidAmount).minus(sale.returnedAmount);
      if (open.lte(0)) continue;
      const applied = Decimal.min(open, left);
      await tx.update(Sale, { id: sale.id }, { paidAmount: sale.paidAmount.plus(applied) });
      left = left.minus(applied);
    }
  }
}
