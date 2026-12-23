import { bad } from './errors';
import { Decimal } from './decimal';

/** Readers for request bodies. Missing, null and blank values become null, as they did in Java. */
export type Body = Record<string, unknown>;

export function object(v: unknown): Body {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw bad('Invalid request body');
  return v as Body;
}

export function list(v: unknown, field: string): Body[] {
  if (v == null) return [];
  if (!Array.isArray(v)) throw bad(`${field} must be a list`);
  return v.map(object);
}

export function text(v: unknown, field: string): string | null {
  if (v == null) return null;
  if (typeof v !== 'string' && typeof v !== 'number') throw bad(`${field} must be text`);
  return String(v).trim() || null;
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?$/i;

export function decimal(v: unknown, field: string): Decimal | null {
  if (v == null || v === '') return null;
  const s = typeof v === 'number' || typeof v === 'string' ? String(v).trim() : '';
  if (!NUMBER.test(s)) throw bad(`${field} must be a number`);
  const d = new Decimal(s);
  if (d.abs().gte('1e14')) throw bad(`${field} is too large`);
  return d;
}

/** Database ids are handled as strings, which is how TypeORM returns BIGINT. */
export function id(v: unknown, field: string): string | null {
  if (v == null || v === '') return null;
  const s = String(v);
  if (!/^\d{1,18}$/.test(s)) throw bad(`${field} is not valid`);
  return String(BigInt(s));
}

export function flag(v: unknown, whenMissing: boolean): boolean {
  if (v === undefined) return whenMissing;
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === 'false') return v === 'true';
  throw bad('Expected true or false');
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T | null {
  if (v == null || v === '') return null;
  if (!allowed.includes(v as T)) throw bad(`${field} is not valid`);
  return v as T;
}

export function date(v: unknown, field: string): string | null {
  if (v == null || v === '') return null;
  const s = String(v);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== s) {
    throw bad(`${field} must be a date like 2026-01-31`);
  }
  return s;
}
