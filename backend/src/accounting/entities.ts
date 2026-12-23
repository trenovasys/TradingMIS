import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { Decimal, decimalColumn } from '../common/decimal';

export type HeadType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'COST_OF_SALES' | 'EXPENSE';

@Entity('mis_head')
export class AccountHead {
  @PrimaryColumn({ type: 'varchar', length: 16 }) code: string;
  @Column({ type: 'varchar', length: 128 }) name: string;
  @Column({ type: 'varchar', length: 16 }) type: HeadType;
}

@Entity('mis_journal')
@Index(['sourceType', 'sourceNo'])
export class Journal {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Index() @Column({ name: 'journal_date', type: 'date' }) journalDate: string;
  @Column({ type: 'varchar', length: 255 }) narration: string;
  @Column({ name: 'source_type', type: 'varchar', length: 32 }) sourceType: string;
  @Column({ name: 'source_no', type: 'varchar', length: 48 }) sourceNo: string;
  @OneToMany(() => JournalLine, (l) => l.journal) lines: JournalLine[];
}

@Entity('mis_journal_line')
export class JournalLine {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @ManyToOne(() => Journal, (j) => j.lines, { nullable: false }) @JoinColumn({ name: 'journal_id' }) journal: Journal;
  @Index() @Column({ name: 'head_code', type: 'varchar', length: 16 }) headCode: string;
  @Column({ type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn }) debit: Decimal;
  @Column({ type: 'decimal', precision: 18, scale: 2, transformer: decimalColumn }) credit: Decimal;
}

@Entity('mis_sequence')
export class DocSequence {
  @PrimaryColumn({ type: 'varchar', length: 24 }) name: string;
  @Column({ name: 'next_val', type: 'bigint' }) nextVal: string;
}

@Entity('app_setting')
export class AppSetting {
  @PrimaryColumn({ name: 'setting_key', type: 'varchar', length: 64 }) settingKey: string;
  @Column({ name: 'setting_value', type: 'varchar', length: 255 }) settingValue: string;
}
