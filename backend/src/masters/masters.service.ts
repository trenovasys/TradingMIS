import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountingService, Heads } from '../accounting/accounting.service';
import { decimal, flag, id as readId, list, object, oneOf, text } from '../common/input';
import { bad, conflict } from '../common/errors';
import { Decimal, money, ZERO } from '../common/decimal';
import { SaleLine, SaleReturnLine } from '../sales/entities';
import { Batch, StockMovement } from '../stock/entities';
import { Customer, Product, ProductUnit, SALE_TYPES, Supplier, Unit } from './entities';

export const PRODUCT_RELATIONS = { baseUnit: true, units: { unit: true } } as const;

/** Create and update for products, customers and suppliers. Opening balances are journalled in the same transaction. */
@Injectable()
export class MastersService {
  constructor(private readonly db: DataSource, private readonly accounting: AccountingService) {}

  async createUnit(input: unknown): Promise<Unit> {
    const name = text(object(input).name, 'Unit name');
    if (!name) throw bad('Unit name is required');
    if (await this.db.manager.findOneBy(Unit, { name })) throw bad('Unit already exists');
    return this.db.manager.save(this.db.manager.create(Unit, { name }));
  }

  /** Ids of products that appear in receiving, stock, sales or returns: all of them, or just the one asked about. */
  async usedProductIds(manager: EntityManager = this.db.manager, productId?: string): Promise<Set<string>> {
    const used = new Set<string>();
    for (const entity of [Batch, StockMovement, SaleLine, SaleReturnLine]) {
      const query = manager.createQueryBuilder(entity, 'row').select('row.product_id', 'id').distinct(true);
      if (productId) query.where('row.product_id = :productId', { productId });
      for (const row of await query.getRawMany<{ id: string }>()) used.add(String(row.id));
    }
    return used;
  }

  /** Only a product that nothing refers to can be removed; anything else is made inactive instead. */
  deleteProduct(id: string): Promise<void> {
    return this.db.transaction('READ COMMITTED', async (tx) => {
      if (!(await tx.findOne(Product, { where: { id }, lock: { mode: 'pessimistic_write' } }))) throw new NotFoundException();
      if ((await this.usedProductIds(tx, id)).size) {
        throw conflict('This product has stock or sales records, so it cannot be deleted; set it to Inactive instead');
      }
      await tx.delete(ProductUnit, { product: { id } });
      await tx.delete(Product, { id });
    });
  }

  saveProduct(id: string | null, input: unknown): Promise<Product> {
    const r = object(input);
    return this.db.transaction(async (tx) => {
      const sku = text(r.sku, 'Product code');
      const name = text(r.name, 'Product name');
      const baseUnitId = readId(r.baseUnitId, 'Unit of measurement');
      if (!sku) throw bad('Product code / SKU is required');
      if (!name) throw bad('Product name is required');
      if (!baseUnitId) throw bad('Unit of measurement is required');

      const existing = id ? await tx.findOne(Product, { where: { id }, relations: { baseUnit: true } }) : null;
      if (id && !existing) throw new NotFoundException();
      const sameSku = await tx.findOneBy(Product, { sku });
      if (sameSku && sameSku.id !== id) throw bad(`Product code ${sku} already exists`);
      const baseUnit = await this.unit(tx, baseUnitId);
      if (existing && existing.baseUnit.id !== baseUnit.id && (await this.usedProductIds(tx, existing.id)).size) {
        throw conflict('The base unit cannot be changed once the product has stock or sales; add a conversion instead');
      }

      const p = existing ?? new Product();
      p.sku = sku;
      p.name = name;
      p.category = text(r.category, 'Category');
      p.brand = text(r.brand, 'Brand');
      p.description = text(r.description, 'Description');
      p.baseUnit = baseUnit;
      p.sellingPrice = decimal(r.sellingPrice, 'Selling price') ?? ZERO;
      p.wholesalePrice = decimal(r.wholesalePrice, 'Wholesale price') ?? ZERO;
      p.retailPrice = decimal(r.retailPrice, 'Retail price') ?? ZERO;
      p.minStock = decimal(r.minStock, 'Minimum stock') ?? ZERO;
      p.active = r.active == null || flag(r.active, true);
      const saved = await tx.save(p);

      const factors = new Map<string, Decimal>();
      for (const u of list(r.units, 'Units')) {
        const unitId = readId(u.unitId, 'Unit');
        if (!unitId || unitId === baseUnit.id || factors.has(unitId)) continue;
        const factor = decimal(u.factor, 'Unit conversion factor');
        if (!factor || factor.lte(0)) throw bad('Unit conversion factor must be greater than zero');
        factors.set(unitId, factor);
      }
      await tx.delete(ProductUnit, { product: { id: saved.id } });
      for (const [unitId, factor] of factors) {
        await tx.save(tx.create(ProductUnit, { product: saved, unit: await this.unit(tx, unitId), factor }));
      }
      return tx.findOneOrFail(Product, { where: { id: saved.id }, relations: PRODUCT_RELATIONS });
    });
  }

  saveCustomer(id: string | null, input: unknown): Promise<Customer> {
    const r = object(input);
    return this.db.transaction(async (tx) => {
      const name = text(r.name, 'Customer name');
      if (!name) throw bad('Customer name is required');
      const c = id ? await tx.findOneBy(Customer, { id }) : new Customer();
      if (!c) throw new NotFoundException();
      if (!id) c.code = text(r.code, 'Code') ?? (await this.accounting.nextNumber(tx, 'CUSTOMER', 'CUS'));
      c.name = name;
      c.phone = text(r.phone, 'Phone');
      c.address = text(r.address, 'Address');
      c.type = oneOf(r.type, SALE_TYPES, 'Type') ?? 'RETAIL';
      c.creditLimit = decimal(r.creditLimit, 'Credit limit') ?? ZERO;
      const days = r.creditDays === undefined ? new Decimal(30) : (decimal(r.creditDays, 'Credit days') ?? ZERO);
      c.creditDays = Math.max(0, days.trunc().toNumber());
      c.notes = text(r.notes, 'Notes');
      c.active = flag(r.active, true);
      c.openingBalance = money(decimal(r.openingBalance, 'Opening balance') ?? ZERO);
      const saved = await tx.save(c);
      await this.accounting.postOpening(tx, 'OPENING_CUSTOMER', saved.code, `Opening balance - ${saved.name}`,
        Heads.AR, saved.openingBalance, true);
      return tx.findOneByOrFail(Customer, { id: saved.id });
    });
  }

  saveSupplier(id: string | null, input: unknown): Promise<Supplier> {
    const r = object(input);
    return this.db.transaction(async (tx) => {
      const name = text(r.name, 'Supplier name');
      if (!name) throw bad('Supplier name is required');
      const s = id ? await tx.findOneBy(Supplier, { id }) : new Supplier();
      if (!s) throw new NotFoundException();
      if (!id) s.code = text(r.code, 'Code') ?? (await this.accounting.nextNumber(tx, 'SUPPLIER', 'SUP'));
      s.name = name;
      s.country = text(r.country, 'Country');
      s.contact = text(r.contact, 'Contact');
      s.address = text(r.address, 'Address');
      s.notes = text(r.notes, 'Notes');
      s.active = flag(r.active, true);
      s.openingBalance = money(decimal(r.openingBalance, 'Opening balance') ?? ZERO);
      const saved = await tx.save(s);
      await this.accounting.postOpening(tx, 'OPENING_SUPPLIER', saved.code, `Opening balance - ${saved.name}`,
        Heads.AP, saved.openingBalance, false);
      return tx.findOneByOrFail(Supplier, { id: saved.id });
    });
  }

  private async unit(tx: EntityManager, id: string): Promise<Unit> {
    const unit = await tx.findOneBy(Unit, { id });
    if (!unit) throw bad('Unknown unit');
    return unit;
  }
}
