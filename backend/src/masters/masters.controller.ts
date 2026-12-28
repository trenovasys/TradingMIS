import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LedgerService } from '../accounting/ledger.service';
import { CanEdit, CanView, Roles } from '../auth/decorators';
import { Role } from '../users/user.entity';
import { Decimal, ZERO } from '../common/decimal';
import { customerView, productView, supplierView, unitView, warehouseView } from '../common/views';
import { StockService } from '../stock/stock.service';
import { Customer, Product, Supplier, Unit, Warehouse } from './entities';
import { MastersService, PRODUCT_RELATIONS } from './masters.service';

@Controller()
export class MastersController {
  constructor(
    private readonly db: DataSource,
    private readonly masters: MastersService,
    private readonly stock: StockService,
    private readonly ledger: LedgerService,
  ) {}

  @Get('units')
  async units() {
    return (await this.db.manager.find(Unit, { order: { name: 'ASC' } })).map(unitView);
  }

  @Post('units') @HttpCode(200) @CanEdit('products')
  async createUnit(@Body() body: unknown) {
    return unitView(await this.masters.createUnit(body));
  }

  @Get('warehouses')
  async warehouses() {
    return (await this.db.manager.find(Warehouse, { order: { id: 'ASC' } })).map(warehouseView);
  }

  /** Products with live stock figures, used by the product list and every product picker. */
  @Get('products') @CanView('products')
  async products() {
    const totals: { product_id: string; qty: string; value: string }[] = await this.db.query(
      `select m.product_id, sum(m.qty) as qty, sum(m.qty * b.unit_cost) as value
         from mis_stock_movement m join mis_batch b on b.id = m.batch_id group by m.product_id`);
    const costs: { product_id: string; unit_cost: string }[] = await this.db.query(
      `select b.product_id, b.unit_cost from mis_batch b join mis_shipment h on h.id = b.shipment_id
        order by h.arrival_date, b.id`);
    const stock = new Map(totals.map((t) => [String(t.product_id), t]));
    const lastCost = new Map(costs.map((c) => [String(c.product_id), c.unit_cost])); // the newest row wins

    const products = await this.db.manager.find(Product, { relations: PRODUCT_RELATIONS, order: { id: 'ASC' } });
    const used = await this.masters.usedProductIds();
    return products.map((p) => {
      const onHand = new Decimal(stock.get(p.id)?.qty ?? 0);
      return {
        product: productView(p),
        used: used.has(String(p.id)),
        onHand: Number(onHand),
        stockValue: Number(stock.get(p.id)?.value ?? 0),
        lastCost: Number(lastCost.get(p.id) ?? 0),
        lowStock: p.active && onHand.lte(p.minStock ?? ZERO),
      };
    });
  }

  /** Batches that still have stock, oldest first, for choosing a batch while selling. */
  @Get('products/:id/batches') @CanView('products')
  async productBatches(@Param('id', ParseIntPipe) id: number) {
    return (await this.stock.availableBatches(this.db.manager, String(id))).map(({ batch, available }) => ({
      batchId: Number(batch.id), batchNo: batch.batchNo, shipmentNo: batch.shipment.shipmentNo,
      containerNo: batch.shipment.containerNo, arrivalDate: batch.shipment.arrivalDate,
      unitCost: Number(batch.unitCost), available: Number(available),
    }));
  }

  @Post('products') @HttpCode(200) @CanEdit('products')
  async createProduct(@Body() body: unknown) {
    return productView(await this.masters.saveProduct(null, body));
  }

  @Put('products/:id') @CanEdit('products')
  async updateProduct(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return productView(await this.masters.saveProduct(String(id), body));
  }

  @Delete('products/:id') @HttpCode(204) @Roles(Role.OWNER)
  async deleteProduct(@Param('id', ParseIntPipe) id: number) {
    await this.masters.deleteProduct(String(id));
  }

  @Get('customers') @CanView('customers', 'sales')
  async customers() {
    const customers = await this.db.manager.find(Customer, { order: { id: 'ASC' } });
    const balances = await this.ledger.customerBalances(this.db.manager);
    return customers.map((c) => ({ customer: customerView(c), balance: Number(balances.get(c.id) ?? 0) }));
  }

  @Post('customers') @HttpCode(200) @CanEdit('customers')
  async createCustomer(@Body() body: unknown) {
    return customerView(await this.masters.saveCustomer(null, body));
  }

  @Put('customers/:id') @CanEdit('customers')
  async updateCustomer(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return customerView(await this.masters.saveCustomer(String(id), body));
  }

  @Get('suppliers') @CanView('suppliers', 'receiving')
  async suppliers() {
    const balances = await this.ledger.supplierBalances(this.db.manager);
    const suppliers = await this.db.manager.find(Supplier, { order: { id: 'ASC' } });
    return suppliers.map((s) => ({ supplier: supplierView(s), balance: Number(balances.get(s.id) ?? 0) }));
  }

  @Get('suppliers/:id') @CanView('suppliers')
  async supplier(@Param('id', ParseIntPipe) id: number) {
    const supplier = await this.db.manager.findOneBy(Supplier, { id: String(id) });
    if (!supplier) throw new NotFoundException();
    return supplierView(supplier);
  }

  @Post('suppliers') @HttpCode(200) @CanEdit('suppliers')
  async createSupplier(@Body() body: unknown) {
    return supplierView(await this.masters.saveSupplier(null, body));
  }

  @Put('suppliers/:id') @CanEdit('suppliers')
  async updateSupplier(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return supplierView(await this.masters.saveSupplier(String(id), body));
  }
}
