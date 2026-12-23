import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Decimal, decimalColumn, ZERO } from '../common/decimal';

export const ACCOUNT_TYPES = ['CASH', 'BANK'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const VOUCHER_KINDS = ['RECEIPT', 'PAYMENT', 'TRANSFER'] as const;
export type VoucherKind = (typeof VOUCHER_KINDS)[number];

const money = { type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn } as const;

@Entity('mis_account')
export class CashAccount {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 128 }) name: string;
  @Column({ type: 'varchar', length: 8 }) type: AccountType;
  @Column({ name: 'account_number', type: 'varchar', length: 64, nullable: true }) accountNumber: string | null;
  @Column({ ...money, name: 'opening_balance' }) openingBalance: Decimal = ZERO;
  @Column({ name: 'head_code', type: 'varchar', length: 16, nullable: true, unique: true }) headCode: string;
  @Column({ type: 'boolean' }) active: boolean = true;
}

@Entity('mis_cash_voucher')
export class CashVoucher {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'voucher_no', type: 'varchar', length: 32, unique: true }) voucherNo: string;
  @Column({ name: 'voucher_date', type: 'date' }) voucherDate: string;
  @Column({ type: 'varchar', length: 12 }) kind: VoucherKind;
  @Column({ type: 'varchar', length: 24, nullable: true }) purpose: string | null;
  @ManyToOne(() => CashAccount, { nullable: false }) @JoinColumn({ name: 'account_id' }) account: CashAccount;
  @ManyToOne(() => CashAccount, { nullable: true }) @JoinColumn({ name: 'to_account_id' }) toAccount: CashAccount | null;
  @Column({ ...money }) amount: Decimal;
  @Column({ type: 'varchar', length: 500, nullable: true }) description: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}
