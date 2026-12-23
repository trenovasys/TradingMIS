import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { CashAccount } from '../cash/entities';
import { Decimal, decimalColumn } from '../common/decimal';
import { Customer, Supplier } from '../masters/entities';

export const PARTY_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

const money = { type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn } as const;

@Entity('mis_receipt')
export class Receipt {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'receipt_no', type: 'varchar', length: 32, unique: true }) receiptNo: string;
  @Column({ name: 'receipt_date', type: 'date' }) receiptDate: string;
  @ManyToOne(() => Customer, { nullable: false }) @JoinColumn({ name: 'customer_id' }) customer: Customer;
  @Column({ ...money }) amount: Decimal;
  @Column({ type: 'varchar', length: 32, nullable: true }) method: string | null;
  @ManyToOne(() => CashAccount, { nullable: false }) @JoinColumn({ name: 'account_id' }) account: CashAccount;
  @Column({ type: 'varchar', length: 96, nullable: true }) reference: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) notes: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}

@Entity('mis_supplier_payment')
export class SupplierPayment {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'payment_no', type: 'varchar', length: 32, unique: true }) paymentNo: string;
  @Column({ name: 'payment_date', type: 'date' }) paymentDate: string;
  @ManyToOne(() => Supplier, { nullable: false }) @JoinColumn({ name: 'supplier_id' }) supplier: Supplier;
  @Column({ ...money }) amount: Decimal;
  @Column({ type: 'varchar', length: 32, nullable: true }) method: string | null;
  @ManyToOne(() => CashAccount, { nullable: false }) @JoinColumn({ name: 'account_id' }) account: CashAccount;
  @Column({ type: 'varchar', length: 96, nullable: true }) reference: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) notes: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}

/** Positive raises what the customer owes us, or what we owe the supplier. */
@Entity('mis_party_adjustment')
@Index(['partyType', 'partyId'])
export class PartyAdjustment {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'party_type', type: 'varchar', length: 12 }) partyType: PartyType;
  @Column({ name: 'party_id', type: 'bigint' }) partyId: string;
  @Column({ name: 'adj_date', type: 'date' }) adjDate: string;
  @Column({ ...money }) amount: Decimal;
  @Column({ type: 'varchar', length: 500 }) reason: string;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}
