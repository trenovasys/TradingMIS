import type { Customer, Product, Supplier, Unit, Warehouse } from '../masters/entities';
import type { Batch, Shipment } from '../stock/entities';
import { localDateTime } from './dates';

/** JSON shapes sent to the React app: the same fields the Java entities produced, with ids and amounts as numbers. */
const byId = (a: { id: string }, b: { id: string }) => Number(a.id) - Number(b.id);

export const unitView = (u: Unit) => ({ id: Number(u.id), name: u.name });

export const warehouseView = (w: Warehouse) => ({
  id: Number(w.id), code: w.code, name: w.name, address: w.address, active: w.active,
});

const productFields = (p: Product) => ({
  id: Number(p.id), sku: p.sku, name: p.name, category: p.category, brand: p.brand, description: p.description,
  baseUnit: unitView(p.baseUnit), sellingPrice: Number(p.sellingPrice ?? 0), wholesalePrice: Number(p.wholesalePrice ?? 0),
  retailPrice: Number(p.retailPrice ?? 0), minStock: Number(p.minStock ?? 0), active: p.active,
});

export const productView = (p: Product) => ({
  ...productFields(p),
  units: [...p.units].sort(byId).map((u) => ({
    id: Number(u.id), product: productFields(p), unit: unitView(u.unit), factor: Number(u.factor),
  })),
});

export const customerView = (c: Customer) => ({
  id: Number(c.id), code: c.code, name: c.name, phone: c.phone, address: c.address,
  openingBalance: Number(c.openingBalance), type: c.type, creditLimit: Number(c.creditLimit), creditDays: c.creditDays,
  notes: c.notes, active: c.active, walkIn: c.walkIn,
});

export const supplierView = (s: Supplier) => ({
  id: Number(s.id), code: s.code, name: s.name, country: s.country, contact: s.contact, address: s.address,
  openingBalance: Number(s.openingBalance), notes: s.notes, active: s.active,
});

const shipmentFields = (s: Shipment) => ({
  id: Number(s.id), shipmentNo: s.shipmentNo, containerNo: s.containerNo, arrivalDate: s.arrivalDate,
  supplier: supplierView(s.supplier), warehouse: warehouseView(s.warehouse), notes: s.notes,
  payableAmount: Number(s.payableAmount), totalCost: Number(s.totalCost),
  createdBy: s.createdBy, createdAt: localDateTime(s.createdAt),
});

export const batchView = (b: Batch, shipment: Shipment) => ({
  id: Number(b.id), shipment: shipmentFields(shipment), product: productView(b.product), batchNo: b.batchNo,
  enteredUnit: unitView(b.enteredUnit), enteredQty: Number(b.enteredQty), enteredUnitCost: Number(b.enteredUnitCost),
  receivedQty: Number(b.receivedQty), unitCost: Number(b.unitCost),
});

export const shipmentView = (s: Shipment) => ({
  ...shipmentFields(s), batches: [...s.batches].sort(byId).map((b) => batchView(b, s)),
});
