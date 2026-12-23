import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { canView } from '../access/access';
import { bad } from '../common/errors';
import { Role } from '../users/user.entity';
import { Params, Report, toJson } from './common';
import * as f from './finance.reports';
import * as party from './party.reports';
import * as s from './sales.reports';
import * as stock from './stock.reports';

/** Reports that expose cost, profit or the books need the finance permission. */
const FINANCIAL = new Set(['profit-loss', 'gross-profit', 'net-profit', 'expense-report', 'cash-book', 'bank-book',
  'cash-flow', 'trial-balance', 'balance-sheet', 'payables', 'supplier-ledger', 'supplier-transactions',
  'supplier-payment-history', 'stock-valuation']);

export const canRunReport = (role: Role, code: string) => canView(role, FINANCIAL.has(code) ? 'finreports' : 'reports');

const required = (id: string | null, what: string) => {
  if (!id) throw bad(`Select a ${what}`);
  return id;
};

type Run = (db: EntityManager, p: Params) => Promise<Report>;

const REPORTS: Record<string, Run> = {
  'daily-sales': s.dailySales,
  'monthly-sales': s.monthlySales,
  'customer-wise-sales': s.customerWiseSales,
  'product-wise-sales': (db, p) => s.productWiseSales(db, p, 'product-wise-sales'),
  'gross-profit': (db, p) => s.productWiseSales(db, p, 'gross-profit'),
  'wholesale-sales': (db, p) => s.invoiceReport(db, p, 'wholesale-sales', 'Wholesale sales', 'WHOLESALE'),
  'retail-sales': (db, p) => s.invoiceReport(db, p, 'retail-sales', 'Retail sales', 'RETAIL'),
  'sales-by-invoice': (db, p) => s.invoiceReport(db, p, 'sales-by-invoice', 'Sales by invoice (invoice-wise profit)', null),
  'invoice-profit': (db, p) => s.invoiceReport(db, p, 'invoice-profit', 'Sales by invoice (invoice-wise profit)', null),
  'sales-by-range': s.salesDetail,
  'sales-returns': s.salesReturns,
  'container-wise-sales': s.containerSales,
  'container-product-sales': s.containerProductSales,
  'current-stock': (db, p) => stock.currentStock(db, p, false, false),
  'stock-valuation': (db, p) => stock.currentStock(db, p, true, false),
  'low-stock': (db, p) => stock.currentStock(db, p, false, true),
  'product-wise-stock': stock.productWiseStock,
  'batch-wise-stock': stock.batchWiseStock,
  'stock-received': stock.stockReceived,
  'stock-sold': (db, p) => stock.movements(db, p, 'stock-sold', 'Stock sold', ['SALE']),
  'stock-adjustments': (db, p) => stock.movements(db, p, 'stock-adjustments', 'Stock adjustments',
    ['DAMAGED', 'MISSING', 'CORRECTION', 'OTHER_ADJUSTMENT']),
  'damaged-stock': (db, p) => stock.movements(db, p, 'damaged-stock', 'Damaged stock', ['DAMAGED']),
  'stock-movement': (db, p) => stock.movements(db, p, 'stock-movement', 'Stock movement / history', null),
  'customer-ledger': (db, p) => party.customerLedger(db, p, required(p.id, 'customer')),
  'customer-balances': party.customerBalances,
  receivables: party.receivables,
  overdue: party.overdue,
  'customer-payment-history': party.customerPayments,
  'supplier-ledger': (db, p) => party.supplierLedger(db, p, required(p.id, 'supplier')),
  payables: (db) => party.payables(db),
  'supplier-transactions': party.supplierTransactions,
  'supplier-payment-history': party.supplierPayments,
  'profit-loss': f.profitLoss,
  'net-profit': f.netProfitTrend,
  'expense-report': f.expenseReport,
  'cash-book': (db, p) => f.cashBook(db, p, 'CASH', 'cash-book', 'Cash book'),
  'bank-book': (db, p) => f.cashBook(db, p, 'BANK', 'bank-book', 'Bank book'),
  'cash-flow': f.cashFlow,
  'trial-balance': f.trialBalance,
  'balance-sheet': f.balanceSheet,
};

@Injectable()
export class ReportsService {
  constructor(private readonly db: DataSource) {}

  async run(code: string, params: Params): Promise<Report> {
    if (!Object.hasOwn(REPORTS, code)) throw bad(`Unknown report ${code}`);
    return toJson(await REPORTS[code](this.db.manager, params));
  }
}
