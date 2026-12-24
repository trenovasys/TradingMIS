import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { Public } from './auth/decorators';
import { required } from './config';
import { refuseToSyncJavaTables } from './database-guard';
import { AccountingService } from './accounting/accounting.service';
import { MastersController } from './masters/masters.controller';
import { MastersService } from './masters/masters.service';
import { ShipmentsController } from './receiving/shipments.controller';
import { ShipmentsService } from './receiving/shipments.service';
import { StockService } from './stock/stock.service';
import { LedgerService } from './accounting/ledger.service';
import { CashController } from './cash/cash.controller';
import { CashService } from './cash/cash.service';
import { ExpensesController } from './expenses/expenses.controller';
import { ExpensesService } from './expenses/expenses.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';
import { ReturnsService } from './sales/returns.service';
import { SalesController } from './sales/sales.controller';
import { SalesService } from './sales/sales.service';
import { SettingsController } from './settings/settings.controller';
import { AdjustmentsController } from './stock/adjustments.controller';
import { AdjustmentsService } from './stock/adjustments.service';
import * as accounting from './accounting/entities';
import * as cash from './cash/entities';
import * as expenses from './expenses/entities';
import * as payments from './payments/entities';
import * as sales from './sales/entities';
import * as masters from './masters/entities';
import * as stock from './stock/entities';
import { Attachment } from './insights/attachment.entity';
import { AttachmentsService } from './insights/attachments.service';
import { DashboardService } from './insights/dashboard.service';
import { InsightsController } from './insights/insights.controller';
import { SearchService } from './insights/search.service';
import { SuggestionsController } from './insights/suggestions.controller';
import { ReportsService } from './reports/reports.service';
import { SeedService } from './users/seed.service';
import { AppUser } from './users/user.entity';

interface DbField { type: string; length: number; buffer(): Buffer | null }

/** The Java version stored yes/no columns as BIT(1), which would otherwise arrive as bytes and always read as "yes". */
function readBits(field: DbField, next: () => unknown) {
  if (field.type !== 'BIT' || field.length !== 1) return next();
  const bytes = field.buffer();
  return bytes && bytes[0] === 1;
}

@Controller('health')
class HealthController {
  @Public() @Get()
  health() { return { status: 'UP' }; }
}

const entities = [
  masters.Unit, masters.Warehouse, masters.Product, masters.ProductUnit, masters.Customer, masters.Supplier,
  accounting.AccountHead, accounting.Journal, accounting.JournalLine, accounting.DocSequence, accounting.AppSetting,
  stock.Shipment, stock.Batch, stock.StockMovement,
  sales.Sale, sales.SaleLine, sales.SaleReturn, sales.SaleReturnLine, cash.CashAccount, cash.CashVoucher,
  payments.Receipt, payments.SupplierPayment, payments.PartyAdjustment, expenses.ExpenseCategory, expenses.Expense,
  Attachment,
];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: async () => {
        // "||" rather than "??": a hosting panel may hand over a setting that is present but empty.
        const db = {
          host: process.env.DB_HOST || '127.0.0.1',
          port: Number(process.env.DB_PORT || 3306),
          database: required('DB_NAME'),
          password: required('DB_PASSWORD'),
        };
        const username = required('DB_USER');
        const synchronize = process.env.DB_SYNC === 'true';
        if (synchronize) await refuseToSyncJavaTables({ ...db, user: username });
        return {
          type: 'mysql' as const,
          ...db,
          username,
          entities: [AppUser, ...entities],
          synchronize,
          extra: { typeCast: readBits },
          // As the Java version did: moments are stored in UTC, and plain dates stay plain text.
          timezone: 'Z',
          dateStrings: ['DATE'],
        };
      },
    }),
    TypeOrmModule.forFeature([AppUser]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: required('JWT_SECRET', 32),
        signOptions: { expiresIn: Number(process.env.JWT_EXPIRATION_MINUTES || 480) * 60 },
      }),
    }),
  ],
  controllers: [AuthController, HealthController, MastersController, ShipmentsController, SalesController, PaymentsController,
    ExpensesController, CashController, AdjustmentsController, SettingsController,
    InsightsController, SuggestionsController],
  providers: [
    SeedService, AccountingService, StockService, MastersService, ShipmentsService,
    LedgerService, CashService, SalesService, ReturnsService, PaymentsService, ExpensesService, AdjustmentsService,
    DashboardService, ReportsService, SearchService, AttachmentsService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
