import { Body, Controller, Get, Put } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppSetting } from '../accounting/entities';
import { Roles } from '../auth/decorators';
import { date, object, text } from '../common/input';
import { Role } from '../users/user.entity';

/** Business details printed on invoices, plus a few defaults. */
const DEFAULTS: Record<string, string> = {
  'business.name': 'Portside Trading', 'business.address': 'Lahore, Pakistan', 'business.phone': '',
  'business.email': '', 'business.taxNo': '', 'invoice.footer': 'Thank you for your business.',
  'tax.defaultPct': '0', 'books.startDate': '',
};

@Controller('settings')
export class SettingsController {
  constructor(private readonly db: DataSource) {}

  @Get()
  async all() {
    const out = { ...DEFAULTS };
    for (const s of await this.db.manager.find(AppSetting)) if (s.settingKey in DEFAULTS) out[s.settingKey] = s.settingValue;
    return out;
  }

  @Put() @Roles(Role.OWNER)
  async update(@Body() body: unknown) {
    const values = Object.entries(object(body))
      .filter(([key]) => Object.hasOwn(DEFAULTS, key))
      .map(([settingKey, v]) => {
        const settingValue = text(v, settingKey) ?? '';
        if (settingKey === 'books.startDate') date(settingValue, 'Books start date');
        return { settingKey, settingValue };
      });
    if (values.length) await this.db.manager.save(AppSetting, values);
    return this.all();
  }
}
