import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Decimal, decimalColumn, ZERO } from '../common/decimal';

export const SALE_TYPES = ['WHOLESALE', 'RETAIL'] as const;
export type SaleType = (typeof SALE_TYPES)[number];

/** Table and column names match the Java (Hibernate) schema, so existing data can be moved across. */
const money = { type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn } as const;
const quantity = { type: 'decimal', precision: 18, scale: 4, transformer: decimalColumn } as const;

@Entity('mis_unit')
export class Unit {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 32, unique: true }) name: string;
}

@Entity('mis_warehouse')
export class Warehouse {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 32, unique: true }) code: string;
  @Column({ type: 'varchar', length: 128 }) name: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) address: string | null;
  @Column({ type: 'boolean' }) active: boolean = true;
}

@Entity('mis_product')
export class Product {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 48, unique: true }) sku: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 96, nullable: true }) category: string | null;
  @Column({ type: 'varchar', length: 96, nullable: true }) brand: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) description: string | null;
  /** All stock quantities are kept in this unit; other units convert through ProductUnit.factor. */
  @ManyToOne(() => Unit, { nullable: false }) @JoinColumn({ name: 'base_unit_id' }) baseUnit: Unit;
  @Column({ ...money, name: 'selling_price', nullable: true }) sellingPrice: Decimal = ZERO;
  @Column({ ...money, name: 'wholesale_price', nullable: true }) wholesalePrice: Decimal = ZERO;
  @Column({ ...money, name: 'retail_price', nullable: true }) retailPrice: Decimal = ZERO;
  @Column({ ...quantity, name: 'min_stock', nullable: true }) minStock: Decimal = ZERO;
  @Column({ type: 'boolean' }) active: boolean = true;
  @OneToMany(() => ProductUnit, (u) => u.product) units: ProductUnit[];
}

/** 1 of [unit] = [factor] base units, e.g. 1 Carton = 200 Piece. */
@Entity('mis_product_unit')
@Unique(['product', 'unit'])
export class ProductUnit {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @ManyToOne(() => Product, (p) => p.units, { nullable: false }) @JoinColumn({ name: 'product_id' }) product: Product;
  @ManyToOne(() => Unit, { nullable: false }) @JoinColumn({ name: 'unit_id' }) unit: Unit;
  @Column({ ...quantity }) factor: Decimal;
}

@Entity('mis_customer')
export class Customer {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 32, unique: true }) code: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 64, nullable: true }) phone: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) address: string | null;
  @Column({ ...money, name: 'opening_balance' }) openingBalance: Decimal = ZERO;
  @Column({ type: 'varchar', length: 16 }) type: SaleType = 'RETAIL';
  /** 0 = no limit. */
  @Column({ ...money, name: 'credit_limit' }) creditLimit: Decimal = ZERO;
  /** Days after the invoice date before an unpaid invoice is overdue. */
  @Column({ name: 'credit_days', type: 'int' }) creditDays: number = 30;
  @Column({ type: 'varchar', length: 500, nullable: true }) notes: string | null;
  @Column({ type: 'boolean' }) active: boolean = true;
  /** The built-in cash-sale customer; cannot buy on credit. */
  @Column({ name: 'walk_in', type: 'boolean' }) walkIn: boolean = false;
}

@Entity('mis_supplier')
export class Supplier {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 32, unique: true }) code: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 96, nullable: true }) country: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) contact: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) address: string | null;
  @Column({ ...money, name: 'opening_balance' }) openingBalance: Decimal = ZERO;
  @Column({ type: 'varchar', length: 500, nullable: true }) notes: string | null;
  @Column({ type: 'boolean' }) active: boolean = true;
}
