import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, cr, dr, Heads } from '../accounting/accounting.service';
import { today } from '../common/dates';
import { money, ZERO } from '../common/decimal';
import { bad, conflict } from '../common/errors';
import { date, decimal, flag, id as readId, object, oneOf, text } from '../common/input';
import { ACCOUNT_TYPES, CashAccount, CashVoucher, VOUCHER_KINDS } from './entities';

/** Cash and bank accounts, manual receipts and payments, and transfers between accounts. */
@Injectable()
export class CashService {
  constructor(private readonly db: DataSource, private readonly accounting: AccountingService) {}

  saveAccount(id: string | null, input: unknown) {
    return this.db.transaction((tx) => this.saveAccountIn(tx, id, input));
  }

  async saveAccountIn(tx: EntityManager, id: string | null, input: unknown): Promise<CashAccount> {
    const r = object(input);
    const name = text(r.name, 'Account name');
    if (!name) throw bad('Account name is required');
    const a = id ? await tx.findOneBy(CashAccount, { id }) : new CashAccount();
    if (!a) throw new NotFoundException();
    a.name = name;
    if (!id) a.type = oneOf(r.type, ACCOUNT_TYPES, 'Account type') ?? 'BANK';
    a.accountNumber = text(r.accountNumber, 'Account number');
    a.openingBalance = money(decimal(r.openingBalance, 'Opening balance') ?? ZERO);
    a.active = r.active == null || flag(r.active, true);
    const saved = await tx.save(a);
    if (!saved.headCode) {
      saved.headCode = `ACC-${saved.id}`;
      await tx.update(CashAccount, { id: saved.id }, { headCode: saved.headCode });
    }
    await this.accounting.ensureHead(tx, saved.headCode, `${saved.type === 'CASH' ? 'Cash' : 'Bank'} - ${saved.name}`, 'ASSET');
    await this.accounting.postOpening(tx, 'OPENING_ACCOUNT', saved.headCode, `Opening balance - ${saved.name}`,
      saved.headCode, saved.openingBalance, true);
    return tx.findOneByOrFail(CashAccount, { id: saved.id });
  }

  /** The account a payment goes through: the chosen one, else a default for the method. */
  async resolve(tx: EntityManager, accountId: string | null, method: string | null): Promise<CashAccount> {
    if (accountId) {
      const chosen = await tx.findOneBy(CashAccount, { id: accountId });
      if (!chosen) throw bad('Unknown cash/bank account');
      if (!chosen.active) throw bad(`Account ${chosen.name} is inactive`);
      return chosen;
    }
    const active = await tx.find(CashAccount, { where: { active: true }, order: { id: 'ASC' } });
    const wanted = method?.toUpperCase() === 'CASH' ? 'CASH' : 'BANK';
    const account = active.find((a) => a.type === wanted) ?? active[0];
    if (!account) throw conflict('No cash/bank account available');
    return account;
  }

  createVoucher(input: unknown, username: string): Promise<CashVoucher> {
    const r = object(input);
    return this.db.transaction('READ COMMITTED', async (tx) => {
      const kind = oneOf(r.kind, VOUCHER_KINDS, 'Voucher type');
      if (!kind) throw bad('Voucher type is required');
      const amount = money(decimal(r.amount, 'Amount') ?? ZERO);
      if (amount.lte(0)) throw bad('Amount must be greater than zero');
      const account = await this.resolve(tx, readId(r.accountId, 'Account'), null);
      const voucherDate = date(r.date, 'Date') ?? today();
      const description = text(r.description, 'Description');

      let purpose: string | null = null;
      let toAccount: CashAccount | null = null;
      if (kind === 'RECEIPT') {
        purpose = text(r.purpose, 'Purpose') ?? 'OTHER_INCOME';
        if (!['OTHER_INCOME', 'CAPITAL_INTRODUCED'].includes(purpose)) throw bad('Unknown receipt purpose');
      } else if (kind === 'PAYMENT') {
        purpose = text(r.purpose, 'Purpose') ?? 'OTHER_EXPENSE';
        if (!['DRAWINGS', 'OTHER_EXPENSE'].includes(purpose)) throw bad('Unknown payment purpose');
      } else {
        const toId = readId(r.toAccountId, 'Destination account');
        if (!toId || toId === account.id) throw bad('Pick a different destination account');
        toAccount = await this.resolve(tx, toId, null);
      }

      const prefix = kind === 'RECEIPT' ? 'CR' : kind === 'PAYMENT' ? 'CP' : 'TRF';
      const voucherNo = await this.accounting.nextNumber(tx, 'VOUCHER', prefix);
      const saved = await tx.save(tx.create(CashVoucher, {
        voucherNo, voucherDate, kind, purpose, account, toAccount, amount, description,
        createdBy: username, createdAt: new Date(),
      }));
      const note = description ? `: ${description}` : '';
      const label = purpose?.replace(/_/g, ' ').toLowerCase();
      if (kind === 'RECEIPT') {
        await this.accounting.post(tx, voucherDate, `Cash/bank received - ${label}${note}`, 'VOUCHER', voucherNo,
          dr(account.headCode, amount), cr(purpose === 'OTHER_INCOME' ? Heads.OTHER_INCOME : Heads.CAPITAL, amount));
      } else if (kind === 'PAYMENT') {
        await this.accounting.post(tx, voucherDate, `Cash/bank paid - ${label}${note}`, 'VOUCHER', voucherNo,
          dr(purpose === 'DRAWINGS' ? Heads.DRAWINGS : Heads.OTHER_EXPENSE, amount), cr(account.headCode, amount));
      } else {
        await this.accounting.post(tx, voucherDate, `Transfer ${account.name} to ${toAccount!.name}`, 'VOUCHER', voucherNo,
          dr(toAccount!.headCode, amount), cr(account.headCode, amount));
      }
      return saved;
    });
  }

  deleteVoucher(id: string) {
    return this.db.transaction(async (tx) => {
      const voucher = await tx.findOneBy(CashVoucher, { id });
      if (!voucher) throw new NotFoundException();
      await this.accounting.removeSource(tx, 'VOUCHER', voucher.voucherNo);
      await tx.delete(CashVoucher, { id });
    });
  }
}
