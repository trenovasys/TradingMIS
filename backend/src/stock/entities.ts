import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Decimal, decimalColumn, ZERO } from '../common/decimal';
import { Product, Supplier, Unit, Warehouse } from '../masters/entities';

export type MovementType =
  | 'RECEIPT' | 'SALE' | 'SALE_RETURN' | 'DAMAGED' | 'MISSING' | 'CORRECTION' | 'OTHER_ADJUSTMENT';

const money = { type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn } as const;
const quantity = { type: 'decimal', precision: 18, scale: 4, transformer: decimalColumn } as const;

/** Goods arrival. One batch per product line. */
@Entity('mis_shipment')
export class Shipment {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'shipment_no', type: 'varchar', length: 48, unique: true }) shipmentNo: string;
  @Column({ name: 'container_no', type: 'varchar', length: 32, nullable: true }) containerNo: string | null;
  @Column({ name: 'arrival_date', type: 'date' }) arrivalDate: string;
  @ManyToOne(() => Supplier, { nullable: false }) @JoinColumn({ name: 'supplier_id' }) supplier: Supplier;
  @ManyToOne(() => Warehouse, { nullable: false }) @JoinColumn({ name: 'warehouse_id' }) warehouse: Warehouse;
  @Column({ type: 'varchar', length: 1000, nullable: true }) notes: string | null;
  /** Part of the shipment value still owed to the supplier. */
  @Column({ ...money, name: 'payable_amount' }) payableAmount: Decimal = ZERO;
  @Column({ ...money, name: 'total_cost' }) totalCost: Decimal = ZERO;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
  @OneToMany(() => Batch, (b) => b.shipment) batches: Batch[];
}

/** One product received in one shipment at one cost: the unit of cost tracking. */
@Entity('mis_batch')
export class Batch {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @ManyToOne(() => Shipment, (s) => s.batches, { nullable: false }) @JoinColumn({ name: 'shipment_id' }) shipment: Shipment;
  @ManyToOne(() => Product, { nullable: false }) @JoinColumn({ name: 'product_id' }) product: Product;
  @Column({ name: 'batch_no', type: 'varchar', length: 64, unique: true }) batchNo: string;
  /** Quantity and cost as typed on the receiving screen. */
  @ManyToOne(() => Unit, { nullable: false }) @JoinColumn({ name: 'entered_unit_id' }) enteredUnit: Unit;
  @Column({ ...quantity, name: 'entered_qty' }) enteredQty: Decimal;
  @Column({ ...quantity, name: 'entered_unit_cost' }) enteredUnitCost: Decimal;
  /** The same figures converted to the product's base unit. */
  @Column({ ...quantity, name: 'received_qty' }) receivedQty: Decimal;
  @Column({ ...quantity, name: 'unit_cost' }) unitCost: Decimal;
}

@Entity('mis_stock_movement')
export class StockMovement {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'move_date', type: 'date' }) moveDate: string;
  @ManyToOne(() => Product, { nullable: false }) @JoinColumn({ name: 'product_id' }) product: Product;
  @ManyToOne(() => Batch, { nullable: false }) @JoinColumn({ name: 'batch_id' }) batch: Batch;
  @ManyToOne(() => Warehouse, { nullable: false }) @JoinColumn({ name: 'warehouse_id' }) warehouse: Warehouse;
  @Column({ type: 'varchar', length: 24 }) type: MovementType;
  /** Base units; positive adds to stock, negative removes. */
  @Column({ ...quantity }) qty: Decimal;
  @Column({ ...quantity, name: 'unit_cost' }) unitCost: Decimal;
  @Column({ name: 'ref_type', type: 'varchar', length: 32, nullable: true }) refType: string | null;
  @Column({ name: 'ref_no', type: 'varchar', length: 48, nullable: true }) refNo: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) reason: string | null;
  @Column({ name: 'created_by', type: 'varchar', length: 255, nullable: true }) createdBy: string | null;
  @Column({ name: 'created_at', type: 'datetime', precision: 6, nullable: true }) createdAt: Date | null;
}
