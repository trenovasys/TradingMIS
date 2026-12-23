import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum Role {
  OWNER = 'OWNER',
  ACCOUNTANT = 'ACCOUNTANT',
  SALES_OFFICER = 'SALES_OFFICER',
  STORE_KEEPER = 'STORE_KEEPER',
  IMPORT_DESK = 'IMPORT_DESK',
}

@Entity('app_user')
export class AppUser {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ type: 'varchar', length: 64, unique: true }) username: string;
  @Column({ name: 'password_hash', type: 'varchar', length: 255 }) passwordHash: string;
  @Column({ name: 'full_name', type: 'varchar', length: 128 }) fullName: string;
  @Column({ type: 'varchar', length: 32 }) role: Role;
  @Column({ type: 'boolean', default: true }) active: boolean;
}
