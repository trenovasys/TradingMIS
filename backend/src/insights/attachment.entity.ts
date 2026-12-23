import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('mis_attachment')
@Index(['ownerType', 'ownerId'])
export class Attachment {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ name: 'owner_type', type: 'varchar', length: 24 }) ownerType: string;
  @Column({ name: 'owner_id', type: 'bigint' }) ownerId: string;
  @Column({ name: 'file_name', type: 'varchar', length: 255 }) fileName: string;
  @Column({ name: 'stored_name', type: 'varchar', length: 255 }) storedName: string;
  @Column({ name: 'content_type', type: 'varchar', length: 128, nullable: true }) contentType: string | null;
  @Column({ type: 'bigint' }) size: string;
  @Column({ name: 'uploaded_by', type: 'varchar', length: 255, nullable: true }) uploadedBy: string | null;
  @Column({ name: 'uploaded_at', type: 'datetime', precision: 6, nullable: true }) uploadedAt: Date | null;
}
