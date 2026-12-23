import {
  Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, Res,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { CanView, Roles, Username } from '../auth/decorators';
import { bad } from '../common/errors';
import { date, id, text } from '../common/input';
import { canRunReport, ReportsService } from '../reports/reports.service';
import { Role } from '../users/user.entity';
import { AttachmentsService, Upload } from './attachments.service';
import { DashboardService } from './dashboard.service';
import { SearchService } from './search.service';

const MAX_UPLOAD = 15 * 1024 * 1024;

@Controller()
export class InsightsController {
  constructor(
    private readonly dashboards: DashboardService,
    private readonly reports: ReportsService,
    private readonly searches: SearchService,
    private readonly attachments: AttachmentsService,
  ) {}

  @Get('dashboard') @CanView('dash')
  dashboard() {
    return this.dashboards.summary();
  }

  @Get('reports/:code')
  report(@Param('code') code: string, @Query() query: Record<string, unknown>, @Req() req: { user: { role: Role } }) {
    if (!canRunReport(req.user.role, code)) throw new ForbiddenException('Not allowed to view this report');
    return this.reports.run(code, {
      from: date(query.from, 'From'), to: date(query.to, 'To'), id: id(query.id, 'id'),
      q: text(query.q, 'q'), type: text(query.type, 'type'),
    });
  }

  @Get('search')
  search(@Query('q') q: unknown) {
    if (q === undefined) throw bad('q is required');
    return this.searches.search(text(q, 'q') ?? '');
  }

  @Get('attachments')
  list(@Query() query: Record<string, unknown>) {
    return this.attachments.list(query.ownerType, query.ownerId);
  }

  @Post('attachments') @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 }, defParamCharset: 'utf8' } as object))
  upload(
    @Query() query: Record<string, unknown>, @Body() body: Record<string, unknown> | undefined,
    @UploadedFile() file: Upload | undefined, @Username() username: string,
  ) {
    return this.attachments.upload(query.ownerType ?? body?.ownerType, query.ownerId ?? body?.ownerId, file, username);
  }

  @Get('attachments/:id/download')
  async download(@Param('id', ParseIntPipe) attachmentId: number, @Res() res: ServerResponse & { attachment(fileName: string): void }) {
    const { attachment, path } = await this.attachments.file(String(attachmentId));
    res.attachment(attachment.fileName);
    res.setHeader('Content-Type', attachment.contentType || 'application/octet-stream');
    await pipeline(createReadStream(path), res);
  }

  @Delete('attachments/:id') @Roles(Role.OWNER)
  async remove(@Param('id', ParseIntPipe) attachmentId: number) {
    await this.attachments.remove(String(attachmentId));
  }
}
