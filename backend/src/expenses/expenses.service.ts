import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { CashService } from '../cash/cash.service';
import { today } from '../common/dates';
import { money, ZERO } from '../common/decimal';
import { bad } from '../common/errors';
import { date, decimal, id as readId, object, oneOf, text } from '../common/input';
import { Shipment } from '../stock/entities';
import { Expense, ExpenseCategory, ExpenseNature, NATURES } from './entities';

/** Money paid out. Operating expenses hit profit; non-operating ones only move cash or bank. */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly cash: CashService,
  ) {}

  createCategory(input: unknown) {
    const r = object(input);
    return this.db.transaction((tx) => {
      const name = text(r.name, 'Category name');
      if (!name) throw bad('Category name is required');
      return this.addCategory(tx, name, oneOf(r.nature, NATURES, 'Nature') ?? 'OPERATING');
    });
  }

  async addCategory(tx: EntityManager, name: string, nature: ExpenseNature): Promise<ExpenseCategory> {
    if (await tx.existsBy(ExpenseCategory, { name, nature })) throw bad('Category already exists');
    const category = await tx.save(tx.create(ExpenseCategory, { name, nature, headCode: null, active: true }));
    if (nature === 'OPERATING') {
      category.headCode = `EXP-${category.id}`;
      await tx.update(ExpenseCategory, { id: category.id }, { headCode: category.headCode });
      await this.accounting.ensureHead(tx, category.headCode, name, 'EXPENSE');
    }
    return category;
  }

  create(input: unknown, username: string): Promise<Expense> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const amount = money(decimal(r.amount, 'Amount') ?? ZERO);
      if (amount.lte(0)) throw bad('Amount must be greater than zero');
      const categoryId = readId(r.categoryId, 'Category');
      if (!categoryId) throw bad('Category is required');
      const category = await tx.findOneBy(ExpenseCategory, { id: categoryId });
      if (!category) throw bad('Unknown category');
      const nature = oneOf(r.nature, NATURES, 'Nature') ?? category.nature;
      if (category.nature !== nature) throw bad(`Category ${category.name} is a ${category.nature} category`);
      const method = text(r.method, 'Method');
      const account = await this.cash.resolve(tx, readId(r.accountId, 'Account'), method);
      const expenseDate = date(r.date, 'Date') ?? today();

      let shipment: Shipment | null = null;
      const shipmentId = readId(r.shipmentId, 'Shipment');
      if (shipmentId) {
        if (nature === 'OPERATING') throw bad('Only non-operating payments can be linked to a shipment');
        shipment = await tx.findOneBy(Shipment, { id: shipmentId });
        if (!shipment) throw bad('Unknown shipment');
      }
      const expenseNo = await this.accounting.nextNumber(tx, 'EXPENSE', nature === 'OPERATING' ? 'EXP' : 'NOP');
      const saved = await tx.save(tx.create(Expense, {
        expenseNo, expenseDate, nature, category, amount, account, method, shipment,
        description: text(r.description, 'Description'), createdBy: username, createdAt: new Date(),
      }));
      const narration = `${nature === 'OPERATING' ? 'Expense' : 'Non-operating payment'} - ${category.name}`
        + (shipment ? ` (${shipment.shipmentNo})` : '');
      await this.accounting.post(tx, expenseDate, narration, 'EXPENSE', expenseNo,
        dr(nature === 'OPERATING' ? category.headCode! : Heads.NON_OPERATING, amount), cr(account.headCode, amount));
      return saved;
    });
  }

  delete(id: string) {
    return this.db.transaction(async (tx) => {
      const expense = await tx.findOneBy(Expense, { id });
      if (!expense) throw new NotFoundException();
      await this.accounting.removeSource(tx, 'EXPENSE', expense.expenseNo);
      await tx.delete(Expense, { id });
    });
  }
}
