import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import {
  hasRolePermission,
  Permission,
  PERMISSION_LABELS,
} from '../constants/permissions.constants';
import { AuthUserPayload } from '../constants/domain.constants';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!required || required.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthUserPayload }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('ไม่พบข้อมูลสิทธิ์ผู้ใช้งาน');
    }

    const missing = required.find((perm) => !hasRolePermission(user.role, perm));
    if (missing) {
      throw new ForbiddenException(
        `บทบาท "${user.role}" ไม่มีสิทธิ์ดำเนินการ: ${PERMISSION_LABELS[missing]}`,
      );
    }

    return true;
  }
}
