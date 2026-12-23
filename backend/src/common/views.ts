import type { Customer, Product, Supplier, Unit, Warehouse } from '../masters/entities';
import type { CashAccount, CashVoucher } from '../cash/entities';
import type { Expense, ExpenseCategory } from '../expenses/entities';
import type { PartyAdjustment, Receipt, SupplierPayment } from '../payments/entities';
import type { Sale, SaleLine, SaleReturn } from '../sales/entities';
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

export const accountView = (a: CashAccount) => ({
  id: Number(a.id), name: a.name, type: a.type, accountNumber: a.accountNumber,
  openingBalance: Number(a.openingBalance), headCode: a.headCode, active: a.active,
});

const saleLineView = (l: SaleLine) => ({
  id: Number(l.id), product: productView(l.product), batch: batchView(l.batch, l.batch.shipment), unit: unitView(l.unit),
  qty: Number(l.qty), factor: Number(l.factor), baseQty: Number(l.baseQty), rate: Number(l.rate),
  discount: Number(l.discount), taxPct: Number(l.taxPct), netAmount: Number(l.netAmount), taxAmount: Number(l.taxAmount),
  lineTotal: Number(l.lineTotal), unitCost: Number(l.unitCost), returnedBaseQty: Number(l.returnedBaseQty),
});

// Java repeats the parent record (without its own lines) inside every line.
const saleFields = (s: Sale) => ({
  id: Number(s.id), invoiceNo: s.invoiceNo, saleDate: s.saleDate, type: s.type, customer: customerView(s.customer),
  grossAmount: Number(s.grossAmount), discountTotal: Number(s.discountTotal), taxTotal: Number(s.taxTotal),
  total: Number(s.total), paidAtSale: Number(s.paidAtSale), paidAmount: Number(s.paidAmount),
  returnedAmount: Number(s.returnedAmount), cogsTotal: Number(s.cogsTotal), returnedNet: Number(s.returnedNet),
  returnedCogs: Number(s.returnedCogs), paymentMethod: s.paymentMethod, account: s.account && accountView(s.account),
  remarks: s.remarks, createdBy: s.createdBy, createdAt: localDateTime(s.createdAt),
  outstanding: Number(s.total.minus(s.paidAmount).minus(s.returnedAmount)),
  profit: Number(s.grossAmount.minus(s.discountTotal).minus(s.returnedNet).minus(s.cogsTotal.minus(s.returnedCogs))),
});

export const saleView = (s: Sale) => {
  const sale = saleFields(s);
  return { ...sale, lines: [...s.lines].sort(byId).map((l) => ({ ...saleLineView(l), sale })) };
};

const returnFields = (r: SaleReturn) => ({
  id: Number(r.id), returnNo: r.returnNo, returnDate: r.returnDate, sale: saleView(r.sale),
  customer: customerView(r.customer), netAmount: Number(r.netAmount), taxAmount: Number(r.taxAmount),
  total: Number(r.total), cogsTotal: Number(r.cogsTotal), refundAmount: Number(r.refundAmount),
  refundAccount: r.refundAccount && accountView(r.refundAccount), notes: r.notes, createdBy: r.createdBy,
  createdAt: localDateTime(r.createdAt),
});

export const returnView = (r: SaleReturn) => {
  const saleReturn = returnFields(r);
  const sale = saleFields(r.sale);
  return {
    ...saleReturn,
    lines: [...r.lines].sort(byId).map((l) => ({
      id: Number(l.id), saleReturn, saleLine: { ...saleLineView(l.saleLine), sale }, product: productView(l.product),
      batch: batchView(l.batch, l.batch.shipment), qty: Number(l.qty), baseQty: Number(l.baseQty),
      netAmount: Number(l.netAmount), taxAmount: Number(l.taxAmount), total: Number(l.total), unitCost: Number(l.unitCost),
    })),
  };
};

const paymentFields = (p: Receipt | SupplierPayment) => ({
  id: Number(p.id), amount: Number(p.amount), method: p.method, account: accountView(p.account),
  reference: p.reference, notes: p.notes, createdBy: p.createdBy, createdAt: localDateTime(p.createdAt),
});

export const receiptView = (r: Receipt) => ({
  ...paymentFields(r), receiptNo: r.receiptNo, receiptDate: r.receiptDate, customer: customerView(r.customer),
});

export const supplierPaymentView = (p: SupplierPayment) => ({
  ...paymentFields(p), paymentNo: p.paymentNo, paymentDate: p.paymentDate, supplier: supplierView(p.supplier),
});

export const adjustmentView = (a: PartyAdjustment) => ({
  id: Number(a.id), partyType: a.partyType, partyId: Number(a.partyId), adjDate: a.adjDate, amount: Number(a.amount),
  reason: a.reason, createdBy: a.createdBy, createdAt: localDateTime(a.createdAt),
});

export const categoryView = (c: ExpenseCategory) => ({
  id: Number(c.id), name: c.name, nature: c.nature, headCode: c.headCode, active: c.active,
});

export const expenseView = (e: Expense) => ({
  id: Number(e.id), expenseNo: e.expenseNo, expenseDate: e.expenseDate, nature: e.nature,
  category: categoryView(e.category), amount: Number(e.amount), account: accountView(e.account), method: e.method,
  shipment: e.shipment && shipmentView(e.shipment), description: e.description, createdBy: e.createdBy,
  createdAt: localDateTime(e.createdAt),
});

export const voucherView = (v: CashVoucher) => ({
  id: Number(v.id), voucherNo: v.voucherNo, voucherDate: v.voucherDate, kind: v.kind, purpose: v.purpose,
  account: accountView(v.account), toAccount: v.toAccount && accountView(v.toAccount), amount: Number(v.amount),
  description: v.description, createdBy: v.createdBy, createdAt: localDateTime(v.createdAt),
});
