import { Role } from '../users/user.entity';

export type Module =
  | 'dash' | 'products' | 'receiving' | 'stock' | 'adjustments' | 'sales' | 'returns' | 'customers' | 'receipts'
  | 'suppliers' | 'supplierpay' | 'expenses' | 'cash' | 'reports' | 'finreports';

const { OWNER, ACCOUNTANT, SALES_OFFICER, STORE_KEEPER, IMPORT_DESK } = Role;

/** View/edit matrix copied from the Java AccessService. The owner can do everything. */
const VIEW: Partial<Record<Role, Module[]>> = {
  [ACCOUNTANT]: ['dash', 'products', 'receiving', 'stock', 'adjustments', 'sales', 'returns', 'customers',
    'receipts', 'suppliers', 'supplierpay', 'expenses', 'cash', 'reports', 'finreports'],
  [SALES_OFFICER]: ['dash', 'products', 'stock', 'sales', 'returns', 'customers', 'receipts', 'reports'],
  [STORE_KEEPER]: ['dash', 'products', 'receiving', 'stock', 'adjustments'],
  [IMPORT_DESK]: ['dash', 'products', 'receiving', 'stock', 'suppliers', 'reports'],
};

const EDIT: Partial<Record<Module, Role[]>> = {
  products: [ACCOUNTANT, STORE_KEEPER, IMPORT_DESK],
  receiving: [ACCOUNTANT, STORE_KEEPER, IMPORT_DESK],
  adjustments: [ACCOUNTANT, STORE_KEEPER],
  sales: [ACCOUNTANT, SALES_OFFICER],
  returns: [ACCOUNTANT, SALES_OFFICER],
  customers: [ACCOUNTANT, SALES_OFFICER],
  receipts: [ACCOUNTANT],
  suppliers: [ACCOUNTANT, IMPORT_DESK],
  supplierpay: [ACCOUNTANT],
  expenses: [ACCOUNTANT],
  cash: [ACCOUNTANT],
};

export const canView = (role: Role, module: Module) => role === OWNER || !!VIEW[role]?.includes(module);
export const canEdit = (role: Role, module: Module) => role === OWNER || !!EDIT[module]?.includes(role);

export interface AccessRule { action: 'view' | 'edit'; modules: Module[] }
export const allows = (role: Role, rule: AccessRule) =>
  rule.modules.some((m) => (rule.action === 'view' ? canView : canEdit)(role, m));
