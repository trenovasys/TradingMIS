import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { CashAccount } from '../cash/entities';
import { Decimal, decimalColumn } from '../common/decimal';
import { Shipment } from '../stock/entities';

/** OPERATING reaches profit and loss; NON_OPERATING (e.g. customs duty) only moves cash or bank. */
export const NATURES = ['OPERATING', 'NON_OPERATING'] as const;
export type ExpenseNature = (typeof NATURES)[number];

@Entity('mis_expense_category')
export class ExpenseCategory {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 96 }) name: string;
  @Column({ type: 'varchar', length: 16 }) nature: ExpenseNature;
  @Column({ name: 'head_code', type: 'varchar', length: 16, nullable: true, unique: true }) headCode: string | null;
  @Column({ type: 'boolean' }) active: boolean = true;
}

@Entity('mis_expense')
export class Expense {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'expense_no', type: 'varchar', length: 32, unique: true }) expenseNo: string;
  @Column({ name: 'expense_date', type: 'date' }) expenseDate: string;
  @Column({ type: 'varchar', length: 16 }) nature: ExpenseNature;
  @ManyToOne(() => ExpenseCategory, { nullable: false }) @JoinColumn({ name: 'category_id' }) category: ExpenseCategory;
  @Column({ type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn }) amount: Decimal;
  @ManyToOne(() => CashAccount, { nullable: false }) @JoinColumn({ name: 'account_id' }) account: CashAccount;
  @Column({ type: 'varchar', length: 32, nullable: true }) method: string | null;
  @ManyToOne(() => Shipment, { nullable: true }) @JoinColumn({ name: 'shipment_id' }) shipment: Shipment | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) description: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}
