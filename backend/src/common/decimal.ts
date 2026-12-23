import Decimal from 'decimal.js';
import type { ValueTransformer } from 'typeorm';

// Money and quantities never touch floating point. 60 digits covers any product of two DECIMAL(18,4) values.
Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -40, toExpPos: 40 });

export { Decimal };
export const ZERO = new Decimal(0);

/** Two decimals, HALF_UP, like the Java StockService.money(). */
export const money = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export const decimalColumn: ValueTransformer = {
  to: (v: Decimal | null | undefined) => (Decimal.isDecimal(v) ? v.toFixed() : v),
  from: (v: string | null) => (v == null ? null : new Decimal(v)),
};
