import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AccessRule, Module } from '../access/access';
import type { Role } from '../users/user.entity';

export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
/** Allowed when the user can view at least one of the modules. */
export const CanView = (...modules: Module[]) => SetMetadata('access', { action: 'view', modules } satisfies AccessRule);
export const CanEdit = (...modules: Module[]) => SetMetadata('access', { action: 'edit', modules } satisfies AccessRule);

export const Username = createParamDecorator(
  (_: unknown, context: ExecutionContext): string => context.switchToHttp().getRequest().user.username,
);
