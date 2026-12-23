import { EntityManager } from 'typeorm';
import { today } from '../common/dates';
import { Decimal, ZERO } from '../common/decimal';

export type ColType = 'text' | 'money' | 'qty' | 'date' | 'pct' | 'int';
export interface Col { key: string; label: string; type: ColType }
export type Row = Record<string, any>;
export interface Report {
  code: string; title: string; subtitle: string; columns: Col[]; rows: Row[]; totals: Row;
}

const col = (type: ColType) => (key: string, label: string): Col => ({ key, label, type });
export const text = col('text'), money = col('money'), qty = col('qty'), date = col('date'), pct = col('pct'), int = col('int');

export interface Params { from: string | null; to: string | null; id: string | null; q: string | null; type: string | null }

export const fromOf = (p: Params) => p.from ?? `${today().slice(0, 8)}01`;
export const toOf = (p: Params) => p.to ?? today();
export const period = (p: Params) => `${fromOf(p)} to ${toOf(p)}`;
export const range = (p: Params) => [fromOf(p), toOf(p)];
export const likeOf = (p: Params) => (p.q ? `%${p.q.toLowerCase()}%` : null);

/** " and (lower(a) like ? or lower(b) like ?) " plus its arguments, or nothing without a search term. */
export function search(p: Params, ...fields: string[]): [string, string[]] {
  const like = likeOf(p);
  if (!like) return ['', []];
  return [` and (${fields.map((f) => `lower(${f}) like ?`).join(' or ')}) `, fields.map(() => like)];
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Raw rows with DATE values turned into yyyy-mm-dd text. */
export async function query(db: EntityManager, sql: string, args: unknown[] = []): Promise<Row[]> {
  const rows: Row[] = await db.query(sql, args);
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (v instanceof Date) r[k] = `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    }
  }
  return rows;
}

export const n = (v: unknown): Decimal => (v == null ? ZERO : new Decimal(v as Decimal.Value));
export const sum = (rows: Row[], key: string) => rows.reduce((s, r) => s.plus(n(r[key])), ZERO);
export const totals = (rows: Row[], ...keys: string[]): Row => Object.fromEntries(keys.map((k) => [k, sum(rows, k)]));
/** part / whole to four places, 0 when there is no whole. */
export const ratio = (part: Decimal, whole: Decimal) => (whole.isZero() ? ZERO : part.div(whole).toDecimalPlaces(4));
export const two = (v: unknown) => n(v).toDecimalPlaces(2);

export const report = (code: string, title: string, subtitle: string, columns: Col[], rows: Row[], sums: Row = {}): Report =>
  ({ code, title, subtitle, columns, rows, totals: sums });

const ID_KEYS = ['id', 'hid', 'bid', 'cid', 'sid', 'batch_id', 'dr', 'cr', 'val', 'opening', 'sales', 'payments', 'returns',
  'adjustments', 'credit_limit'];

/** The database returns decimals as text and sums are Decimal objects; the screens expect JSON numbers. */
export function toJson(r: Report): Report {
  const numeric = new Set(r.columns.filter((c) => !['text', 'date'].includes(c.type)).map((c) => c.key));
  for (const row of r.rows) {
    for (const [k, v] of Object.entries(row)) {
      if (v != null && (numeric.has(k) || ID_KEYS.includes(k) || Decimal.isDecimal(v))) row[k] = Number(v);
    }
  }
  for (const [k, v] of Object.entries(r.totals)) r.totals[k] = Number(v);
  return r;
}
