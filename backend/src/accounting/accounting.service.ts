import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { today } from '../common/dates';
import { Decimal, ZERO } from '../common/decimal';
import { conflict } from '../common/errors';
import { AccountHead, AppSetting, DocSequence, HeadType, Journal, JournalLine } from './entities';

/** Codes of the fixed accounting heads. */
export const Heads = {
  AR: '1200', INVENTORY: '1300', NON_OPERATING: '1400', AP: '2100', SALES_TAX: '2200', IMPORT_CLEARING: '3100',
  CAPITAL: '3200', DRAWINGS: '3300', OPENING: '3900', SALES: '4000', SALES_RETURNS: '4100', OTHER_INCOME: '4900',
  COGS: '5000', STOCK_LOSS: '5100', OTHER_EXPENSE: '6900',
} as const;

export interface Line { head: string; debit: Decimal; credit: Decimal }
export const dr = (head: string, amount: Decimal): Line => ({ head, debit: amount, credit: ZERO });
export const cr = (head: string, amount: Decimal): Line => ({ head, debit: ZERO, credit: amount });

/**
 * Double-entry core. Every method takes the caller's EntityManager, so a journal is always saved in the same
 * database transaction as the business record it belongs to.
 */
@Injectable()
export class AccountingService {
  async post(tx: EntityManager, date: string, narration: string, sourceType: string, sourceNo: string, ...all: Line[]) {
    const lines = all.filter((l) => !l.debit.isZero() || !l.credit.isZero());
    let debit = ZERO;
    let credit = ZERO;
    for (const l of lines) {
      if (l.debit.decimalPlaces() > 2 || l.credit.decimalPlaces() > 2) {
        throw new Error(`Journal amounts for ${sourceType} ${sourceNo} must be rounded to 2 decimals`);
      }
      debit = debit.plus(l.debit);
      credit = credit.plus(l.credit);
    }
    if (!debit.eq(credit)) throw conflict(`Unbalanced journal for ${sourceType} ${sourceNo}: ${debit} vs ${credit}`);
    if (!lines.length) return;

    const codes = [...new Set(lines.map((l) => l.head))];
    const known = new Set((await tx.findBy(AccountHead, { code: In(codes) })).map((h) => h.code));
    const unknown = codes.find((c) => !known.has(c));
    if (unknown) throw conflict(`Unknown account head ${unknown}`);

    const journal = await tx.save(
      tx.create(Journal, { journalDate: date, narration: narration.slice(0, 250), sourceType, sourceNo }),
    );
    await tx.save(lines.map((l) => tx.create(JournalLine, { journal, headCode: l.head, debit: l.debit, credit: l.credit })));
  }

  async removeSource(tx: EntityManager, sourceType: string, sourceNo: string) {
    const ids = (await tx.findBy(Journal, { sourceType, sourceNo })).map((j) => j.id);
    if (!ids.length) return;
    await tx.delete(JournalLine, { journal: { id: In(ids) } });
    await tx.delete(Journal, { id: In(ids) });
  }

  /** (Re)posts an opening balance. A positive amount is a balance on the head's normal side. */
  async postOpening(tx: EntityManager, sourceType: string, sourceNo: string, narration: string, head: string,
                    amount: Decimal, headIsDebitNormal: boolean) {
    await this.removeSource(tx, sourceType, sourceNo);
    if (amount.isZero()) return;
    const abs = amount.abs();
    const debitHead = headIsDebitNormal === amount.gt(0);
    const lines = debitHead ? [dr(head, abs), cr(Heads.OPENING, abs)] : [cr(head, abs), dr(Heads.OPENING, abs)];
    await this.post(tx, await this.booksStart(tx), narration, sourceType, sourceNo, ...lines);
  }

  /** Opening balances are dated here so they never fall inside a later profit and loss period. */
  async booksStart(tx: EntityManager): Promise<string> {
    const setting = await tx.findOneBy(AppSetting, { settingKey: 'books.startDate' });
    return setting?.settingValue.trim() || today();
  }

  async ensureHead(tx: EntityManager, code: string, name: string, type: HeadType) {
    const head = await tx.findOneBy(AccountHead, { code });
    if (!head) await tx.insert(AccountHead, { code, name, type });
    else if (head.name !== name) await tx.update(AccountHead, { code }, { name });
  }

  /** Next document number, e.g. SHP-000001. The row stays locked until the transaction ends, so numbers never repeat. */
  async nextNumber(tx: EntityManager, name: string, prefix: string): Promise<string> {
    await tx.query('insert ignore into mis_sequence (name, next_val) values (?, 1)', [name]);
    const seq = await tx.findOneOrFail(DocSequence, { where: { name }, lock: { mode: 'pessimistic_write' } });
    const n = BigInt(seq.nextVal);
    await tx.update(DocSequence, { name }, { nextVal: String(n + 1n) });
    return `${prefix}-${String(n).padStart(6, '0')}`;
  }
}
