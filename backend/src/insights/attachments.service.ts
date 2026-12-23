import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { bad } from '../common/errors';
import { localDateTime } from '../common/dates';
import { id, text } from '../common/input';
import { Attachment } from './attachment.entity';

const OWNERS = ['SHIPMENT', 'EXPENSE', 'SALE'];

export interface Upload { originalname: string; mimetype: string; size: number; buffer: Buffer }

export const attachmentView = (a: Attachment) => ({
  id: Number(a.id), ownerType: a.ownerType, ownerId: Number(a.ownerId), fileName: a.fileName, storedName: a.storedName,
  contentType: a.contentType, size: Number(a.size), uploadedBy: a.uploadedBy, uploadedAt: localDateTime(a.uploadedAt),
});

@Injectable()
export class AttachmentsService implements OnModuleInit {
  /** backend/attachments unless ATTACHMENTS_DIR says otherwise; a relative setting is read from the backend folder. */
  private readonly root = resolve(join(__dirname, '../..'), process.env.ATTACHMENTS_DIR || 'attachments');

  constructor(private readonly db: DataSource) {}

  async onModuleInit() {
    await mkdir(this.root, { recursive: true });
    new Logger('Attachments').log(`Uploaded documents are kept in ${this.root}`);
  }

  private owner(ownerType: unknown, ownerId: unknown) {
    const type = text(ownerType, 'ownerType')?.toUpperCase();
    const target = id(ownerId, 'ownerId');
    if (!type || !target) throw bad('ownerType and ownerId are required');
    return { ownerType: type, ownerId: target };
  }

  async list(ownerType: unknown, ownerId: unknown) {
    const where = this.owner(ownerType, ownerId);
    return (await this.db.manager.find(Attachment, { where, order: { id: 'ASC' } })).map(attachmentView);
  }

  async upload(ownerType: unknown, ownerId: unknown, file: Upload | undefined, username: string) {
    const owner = this.owner(ownerType, ownerId);
    if (!OWNERS.includes(owner.ownerType)) throw bad(`Attachments are not supported for ${ownerType}`);
    if (!file?.size) throw bad('Choose a file to upload');
    const original = (basename(file.originalname.replace(/\\/g, '/')) || 'file').slice(-200);
    const storedName = `${randomUUID()}-${original.replace(/[^A-Za-z0-9._-]/g, '_')}`;
    const path = join(this.root, storedName);
    await writeFile(path, file.buffer, { flag: 'wx' });
    try {
      const saved = await this.db.manager.save(this.db.manager.create(Attachment, {
        ...owner, fileName: original, storedName, contentType: file.mimetype.slice(0, 128) || null,
        size: String(file.size), uploadedBy: username, uploadedAt: new Date(),
      }));
      return attachmentView(saved);
    } catch (e) {
      await unlink(path).catch(() => undefined); // no record, so do not keep the file
      throw e;
    }
  }

  private async find(attachmentId: string) {
    const attachment = await this.db.manager.findOneBy(Attachment, { id: attachmentId });
    if (!attachment) throw new NotFoundException();
    return attachment;
  }

  async file(attachmentId: string) {
    const attachment = await this.find(attachmentId);
    const path = join(this.root, basename(attachment.storedName));
    if (!existsSync(path)) throw new NotFoundException();
    return { attachment, path };
  }

  async remove(attachmentId: string) {
    const attachment = await this.find(attachmentId);
    await unlink(join(this.root, basename(attachment.storedName))).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    });
    await this.db.manager.remove(attachment);
  }
}
