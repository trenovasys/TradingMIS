import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import type { CashAccount } from '../cash/entities';
import { CashAccount as Account } from '../cash/entities';
import { Decimal, decimalColumn, ZERO } from '../common/decimal';
import { Customer, Product, SaleType, Unit } from '../masters/entities';
import { Batch } from '../stock/entities';

const money = { type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn } as const;
const quantity = { type: 'decimal', precision: 18, scale: 4, transformer: decimalColumn } as const;

@Entity('mis_sale')
export class Sale {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'invoice_no', type: 'varchar', length: 32, unique: true }) invoiceNo: string;
  @Column({ name: 'sale_date', type: 'date' }) saleDate: string;
  @Column({ type: 'varchar', length: 16 }) type: SaleType;
  @ManyToOne(() => Customer, { nullable: false }) @JoinColumn({ name: 'customer_id' }) customer: Customer;
  @Column({ ...money, name: 'gross_amount' }) grossAmount: Decimal = ZERO;
  @Column({ ...money, name: 'discount_total' }) discountTotal: Decimal = ZERO;
  @Column({ ...money, name: 'tax_total' }) taxTotal: Decimal = ZERO;
  @Column({ ...money }) total: Decimal = ZERO;
  /** Paid at the time of sale; never changes afterwards. */
  @Column({ ...money, name: 'paid_at_sale' }) paidAtSale: Decimal = ZERO;
  /** paidAtSale plus later receipts allocated to this invoice. */
  @Column({ ...money, name: 'paid_amount' }) paidAmount: Decimal = ZERO;
  @Column({ ...money, name: 'returned_amount' }) returnedAmount: Decimal = ZERO;
  @Column({ ...money, name: 'cogs_total' }) cogsTotal: Decimal = ZERO;
  @Column({ ...money, name: 'returned_net' }) returnedNet: Decimal = ZERO;
  @Column({ ...money, name: 'returned_cogs' }) returnedCogs: Decimal = ZERO;
  @Column({ name: 'payment_method', type: 'varchar', length: 32, nullable: true }) paymentMethod: string | null;
  @ManyToOne(() => Account, { nullable: true }) @JoinColumn({ name: 'account_id' }) account: CashAccount | null;
  @Column({ type: 'varchar', length: 1000, nullable: true }) remarks: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
  @OneToMany(() => SaleLine, (l) => l.sale) lines: SaleLine[];
}

@Entity('mis_sale_line')
export class SaleLine {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @ManyToOne(() => Sale, (s) => s.lines, { nullable: false }) @JoinColumn({ name: 'sale_id' }) sale: Sale;
  @ManyToOne(() => Product, { nullable: false }) @JoinColumn({ name: 'product_id' }) product: Product;
  @ManyToOne(() => Batch, { nullable: false }) @JoinColumn({ name: 'batch_id' }) batch: Batch;
  @ManyToOne(() => Unit, { nullable: false }) @JoinColumn({ name: 'unit_id' }) unit: Unit;
  @Column({ ...quantity }) qty: Decimal;
  @Column({ ...quantity }) factor: Decimal;
  @Column({ ...quantity, name: 'base_qty' }) baseQty: Decimal;
  @Column({ ...quantity }) rate: Decimal;
  @Column({ ...money }) discount: Decimal = ZERO;
  @Column({ name: 'tax_pct', type: 'decimal', precision: 9, scale: 3, transformer: decimalColumn }) taxPct: Decimal = ZERO;
  @Column({ ...money, name: 'net_amount' }) netAmount: Decimal;
  @Column({ ...money, name: 'tax_amount' }) taxAmount: Decimal = ZERO;
  @Column({ ...money, name: 'line_total' }) lineTotal: Decimal;
  /** Batch cost per base unit when sold. */
  @Column({ ...quantity, name: 'unit_cost' }) unitCost: Decimal;
  @Column({ ...quantity, name: 'returned_base_qty' }) returnedBaseQty: Decimal = ZERO;
}

@Entity('mis_sale_return')
export class SaleReturn {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'return_no', type: 'varchar', length: 32, unique: true }) returnNo: string;
  @Column({ name: 'return_date', type: 'date' }) returnDate: string;
  @ManyToOne(() => Sale, { nullable: false }) @JoinColumn({ name: 'sale_id' }) sale: Sale;
  @ManyToOne(() => Customer, { nullable: false }) @JoinColumn({ name: 'customer_id' }) customer: Customer;
  @Column({ ...money, name: 'net_amount' }) netAmount: Decimal = ZERO;
  @Column({ ...money, name: 'tax_amount' }) taxAmount: Decimal = ZERO;
  @Column({ ...money }) total: Decimal = ZERO;
  @Column({ ...money, name: 'cogs_total' }) cogsTotal: Decimal = ZERO;
  @Column({ ...money, name: 'refund_amount' }) refundAmount: Decimal = ZERO;
  @ManyToOne(() => Account, { nullable: true }) @JoinColumn({ name: 'refund_account_id' }) refundAccount: CashAccount | null;
  @Column({ type: 'varchar', length: 1000, nullable: true }) notes: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
  @OneToMany(() => SaleReturnLine, (l) => l.saleReturn) lines: SaleReturnLine[];
}

@Entity('mis_sale_return_line')
export class SaleReturnLine {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @ManyToOne(() => SaleReturn, (r) => r.lines, { nullable: false }) @JoinColumn({ name: 'sale_return_id' }) saleReturn: SaleReturn;
  @ManyToOne(() => SaleLine, { nullable: false }) @JoinColumn({ name: 'sale_line_id' }) saleLine: SaleLine;
  @ManyToOne(() => Product, { nullable: false }) @JoinColumn({ name: 'product_id' }) product: Product;
  @ManyToOne(() => Batch, { nullable: false }) @JoinColumn({ name: 'batch_id' }) batch: Batch;
  @Column({ ...quantity }) qty: Decimal;
  @Column({ ...quantity, name: 'base_qty' }) baseQty: Decimal;
  @Column({ ...money, name: 'net_amount' }) netAmount: Decimal;
  @Column({ ...money, name: 'tax_amount' }) taxAmount: Decimal;
  @Column({ ...money }) total: Decimal;
  @Column({ ...quantity, name: 'unit_cost' }) unitCost: Decimal;
}

/** What a corrected or cancelled invoice said, kept after its stock and account entries are removed. */
@Entity('mis_sale_cancellation')
export class SaleCancellation {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'invoice_no', type: 'varchar', length: 32 }) invoiceNo: string;
  @Column({ name: 'sale_date', type: 'date' }) saleDate: string;
  @Column({ name: 'customer_name', type: 'varchar', length: 255 }) customerName: string;
  @Column({ ...money }) total: Decimal;
  @Column({ type: 'varchar', length: 500 }) reason: string;
  /** The corrected invoice, or null when the sale was simply cancelled. */
  @Column({ name: 'replaced_by', type: 'varchar', length: 32, nullable: true }) replacedBy: string | null;
  @Column({ type: 'longtext' }) details: string;
  @Column({ name: 'cancelled_by', type: 'varchar', length: 255 }) cancelledBy: string;
  @Column({ name: 'cancelled_at', type: 'datetime', precision: 6 }) cancelledAt: Date;
}
