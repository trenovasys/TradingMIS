import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, Heads } from '../accounting/accounting.service';
import { AppSetting, HeadType } from '../accounting/entities';
import { CashAccount } from '../cash/entities';
import { CashService } from '../cash/cash.service';
import { today } from '../common/dates';
import { ExpenseCategory } from '../expenses/entities';
import { ExpensesService } from '../expenses/expenses.service';
import { required } from '../config';
import { Customer, Unit, Warehouse } from '../masters/entities';
import { AppUser, Role } from './user.entity';

const UNITS = ['Piece', 'Box', 'Carton', 'Kg', 'Dozen', 'Pack', 'Set', 'Meter', 'Litre'];

const HEADS: [string, string, HeadType][] = [
  [Heads.AR, 'Accounts receivable (customers)', 'ASSET'],
  [Heads.INVENTORY, 'Inventory', 'ASSET'],
  [Heads.NON_OPERATING, 'Shipment / non-operating payments (not in P&L)', 'ASSET'],
  [Heads.AP, 'Accounts payable (suppliers)', 'LIABILITY'],
  [Heads.SALES_TAX, 'Sales tax payable', 'LIABILITY'],
  [Heads.IMPORT_CLEARING, 'Imported stock introduced (import settled outside system)', 'EQUITY'],
  [Heads.CAPITAL, 'Owner capital', 'EQUITY'],
  [Heads.DRAWINGS, 'Owner drawings', 'EQUITY'],
  [Heads.OPENING, 'Opening balance equity', 'EQUITY'],
  [Heads.SALES, 'Sales', 'INCOME'],
  [Heads.SALES_RETURNS, 'Sales returns', 'INCOME'],
  [Heads.OTHER_INCOME, 'Other income', 'INCOME'],
  [Heads.COGS, 'Cost of goods sold', 'COST_OF_SALES'],
  [Heads.STOCK_LOSS, 'Stock losses & adjustments', 'COST_OF_SALES'],
  [Heads.OTHER_EXPENSE, 'Other expenses', 'EXPENSE'],
];

/** First-run data. Safe to run on every start: it only adds what is missing. */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  constructor(
    private readonly db: DataSource,
    private readonly accounting: AccountingService,
    private readonly cash: CashService,
    private readonly expenses: ExpensesService,
  ) {}

  onApplicationBootstrap() {
    return this.db.transaction(async (tx) => {
      await this.users(tx);
      for (const name of UNITS) if (!(await tx.existsBy(Unit, { name }))) await tx.insert(Unit, { name });
      if (!(await tx.count(Warehouse))) {
        await tx.insert(Warehouse, { code: 'LHR-01', name: 'Lahore Main Warehouse', address: 'Lahore, Pakistan', active: true });
      }
      for (const [code, name, type] of HEADS) await this.accounting.ensureHead(tx, code, name, type);
      if (!(await tx.existsBy(Customer, { walkIn: true }))) {
        await tx.save(Object.assign(new Customer(), { code: 'WALKIN', name: 'Walk-in Customer', walkIn: true, creditDays: 0 }));
      }
      if (!(await tx.count(CashAccount))) {
        await this.cash.saveAccountIn(tx, null, { name: 'Cash in Hand', type: 'CASH' });
        await this.cash.saveAccountIn(tx, null, { name: 'Main Bank Account', type: 'BANK' });
      }
      if (!(await tx.count(ExpenseCategory))) {
        for (const name of ['Warehouse expenses', 'Salaries', 'Electricity', 'Rent', 'Transport', 'Packing',
          'Loading / unloading', 'Office expenses', 'Repairs', 'Commission', 'Bank charges', 'Other expenses']) {
          await this.expenses.addCategory(tx, name, 'OPERATING');
        }
        for (const name of ['Customs duty', 'Port & clearing charges', 'Freight / shipping', 'Other shipment payment',
          'Capital / non-operating payment']) {
          await this.expenses.addCategory(tx, name, 'NON_OPERATING');
        }
      }
      if (!(await tx.existsBy(AppSetting, { settingKey: 'books.startDate' }))) {
        await tx.insert(AppSetting, { settingKey: 'books.startDate', settingValue: today() });
      }
    });
  }

  private async users(tx: EntityManager) {
    if (await tx.count(AppUser)) return;
    const passwordHash = await bcrypt.hash(required('SEED_PASSWORD', 10), 10);
    const accounts: [string, string, Role][] = [
      ['owner', 'Shahzad Rauf', Role.OWNER],
      ['accountant', 'Bilal Sheikh', Role.ACCOUNTANT],
      ['sales', 'Imran Qadri', Role.SALES_OFFICER],
      ['storekeeper', 'Rashid Mehmood', Role.STORE_KEEPER],
      ['importdesk', 'Faisal Rana', Role.IMPORT_DESK],
    ];
    await tx.insert(AppUser, accounts.map(([username, fullName, role]) => ({ username, fullName, role, passwordHash, active: true })));
  }
}
