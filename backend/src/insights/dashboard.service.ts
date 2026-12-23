import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { today } from '../common/dates';
import { query } from '../reports/common';

const DAY = 86_400_000;
const daysBefore = (day: string, days: number) => new Date(Date.parse(day) - days * DAY).toISOString().slice(0, 10);

const LINES = 'from mis_journal_line l join mis_journal j on j.id = l.journal_id';
const SALES = "l.head_code in ('4000','4100')";
const COST = "l.head_code in ('5000','5100')";
const LOW_STOCK = `left join (select product_id, sum(qty) as q from mis_stock_movement group by product_id) m on m.product_id = pr.id
  where pr.active = true and coalesce(m.q, 0) <= pr.min_stock`;

/** Numbers for the landing page. Money figures come from the journal so they always agree with the reports. */
@Injectable()
export class DashboardService {
  constructor(private readonly db: DataSource) {}

  private async one(sql: string, args: unknown[] = []): Promise<number> {
    const [row] = await query(this.db.manager, sql, args);
    return Number(Object.values(row)[0] ?? 0);
  }

  /** debit minus credit of the chosen lines within a date range */
  private net(filter: string, from: string, to: string) {
    return this.one(`select coalesce(sum(l.debit - l.credit), 0) ${LINES} where ${filter} and j.journal_date between ? and ?`, [from, to]);
  }

  async summary() {
    const db = this.db.manager;
    const now = today();
    const monthStart = `${now.slice(0, 8)}01`;
    const round = (v: number) => Math.round(v * 100) / 100;
    const balance = (type: 'CASH' | 'BANK') =>
      this.one(`select coalesce(sum(l.debit - l.credit), 0) from mis_journal_line l
        join mis_account a on a.head_code = l.head_code where a.type = ?`, [type]);

    const todaySales = round(-(await this.net(SALES, now, now)));
    const monthlySales = round(-(await this.net(SALES, monthStart, now)));
    const monthlyGrossProfit = round(monthlySales - (await this.net(COST, monthStart, now)));
    const monthlyExpenses = await this.net("l.head_code in (select code from mis_head where type = 'EXPENSE')", monthStart, now);
    const otherIncome = -(await this.net("l.head_code = '4900'", monthStart, now));

    const lowStock = await query(db, `select pr.id as id, pr.sku as sku, pr.name as name, u.name as unit,
        coalesce(m.q, 0) as on_hand, pr.min_stock as min_stock
      from mis_product pr join mis_unit u on u.id = pr.base_unit_id ${LOW_STOCK}
      order by coalesce(m.q, 0) - pr.min_stock limit 8`);
    const recent = await query(db, `select j.journal_date as dt, j.source_type as type, j.source_no as ref, j.narration as narration,
        (select coalesce(sum(l.debit), 0) from mis_journal_line l where l.journal_id = j.id) as amount
      from mis_journal j where j.source_type not like 'OPENING%' order by j.id desc limit 10`);

    // Net sales per day for the last 14 days.
    const byDay = new Map<string, number>();
    for (let i = 13; i >= 0; i--) byDay.set(daysBefore(now, i), 0);
    for (const r of await query(db, `select j.journal_date as dt, sum(l.credit - l.debit) as v ${LINES}
        where ${SALES} and j.journal_date between ? and ? group by j.journal_date`, [daysBefore(now, 13), now])) {
      byDay.set(r.dt, Number(r.v));
    }

    return {
      todaySales,
      todayInvoices: await this.one('select count(*) from mis_sale where sale_date = ?', [now]),
      todayCollections: await this.one(`select coalesce(sum(x), 0) from (select paid_at_sale as x from mis_sale where sale_date = ?
        union all select amount from mis_receipt where receipt_date = ?) t`, [now, now]),
      totalReceivables: await this.one("select coalesce(sum(debit - credit), 0) from mis_journal_line where head_code = '1200'"),
      totalPayables: await this.one("select coalesce(sum(credit - debit), 0) from mis_journal_line where head_code = '2100'"),
      stockValue: await this.one(`select coalesce(sum(mv.qty * b.unit_cost), 0)
        from mis_stock_movement mv join mis_batch b on b.id = mv.batch_id`),
      todayProfit: round(todaySales - (await this.net(COST, now, now))),
      monthlySales,
      monthlyGrossProfit,
      monthlyProfit: round(monthlyGrossProfit - monthlyExpenses + otherIncome),
      monthlyExpenses,
      cashBalance: await balance('CASH'),
      bankBalance: await balance('BANK'),
      lowStock: lowStock.map((r) => ({ ...r, id: Number(r.id), on_hand: Number(r.on_hand), min_stock: Number(r.min_stock) })),
      lowStockCount: await this.one(`select count(*) from mis_product pr ${LOW_STOCK}`),
      // The screen reads "day"; "dt" is the name the Java version sent.
      recent: recent.map((r) => ({ ...r, day: r.dt, amount: Number(r.amount) })),
      salesTrend: [...byDay].map(([day, sales]) => ({ day, sales })),
    };
  }
}
