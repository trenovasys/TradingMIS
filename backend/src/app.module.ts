import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { Public } from './auth/decorators';
import { required } from './config';
import { AccountingService } from './accounting/accounting.service';
import { MastersController } from './masters/masters.controller';
import { MastersService } from './masters/masters.service';
import { ShipmentsController } from './receiving/shipments.controller';
import { ShipmentsService } from './receiving/shipments.service';
import { StockService } from './stock/stock.service';
import * as accounting from './accounting/entities';
import * as masters from './masters/entities';
import * as stock from './stock/entities';
import { SeedService } from './users/seed.service';
import { AppUser } from './users/user.entity';

@Controller('health')
class HealthController {
  @Public() @Get()
  health() { return { status: 'UP' }; }
}

const entities = [
  masters.Unit, masters.Warehouse, masters.Product, masters.ProductUnit, masters.Customer, masters.Supplier,
  accounting.AccountHead, accounting.Journal, accounting.JournalLine, accounting.DocSequence, accounting.AppSetting,
  stock.Shipment, stock.Batch, stock.StockMovement,
];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'mysql' as const,
        host: process.env.DB_HOST ?? 'localhost',
        port: Number(process.env.DB_PORT ?? 3306),
        database: required('DB_NAME'),
        username: required('DB_USER'),
        password: required('DB_PASSWORD'),
        entities: [AppUser, ...entities],
        synchronize: process.env.DB_SYNC === 'true',
      }),
    }),
    TypeOrmModule.forFeature([AppUser]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: required('JWT_SECRET', 32),
        signOptions: { expiresIn: Number(process.env.JWT_EXPIRATION_MINUTES ?? 480) * 60 },
      }),
    }),
  ],
  controllers: [AuthController, HealthController, MastersController, ShipmentsController],
  providers: [
    SeedService, AccountingService, StockService, MastersService, ShipmentsService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
