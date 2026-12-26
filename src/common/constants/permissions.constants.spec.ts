import { UserRole } from './domain.constants';
import { hasRolePermission, Permission } from './permissions.constants';

describe('Role-Permission Matrix (Strict Separation of Duties)', () => {
  it('grants OFFICER case-handling actions only (no orders, payments, or user management)', () => {
    expect(hasRolePermission(UserRole.OFFICER, Permission.CASE_CREATE)).toBe(true);
    expect(hasRolePermission(UserRole.OFFICER, Permission.NOTICE_ISSUE)).toBe(true);
    expect(hasRolePermission(UserRole.OFFICER, Permission.EVIDENCE_MANAGE)).toBe(true);
    expect(hasRolePermission(UserRole.OFFICER, Permission.PROSECUTION_REQUEST)).toBe(true);

    expect(hasRolePermission(UserRole.OFFICER, Permission.ORDER_ISSUE)).toBe(false);
    expect(hasRolePermission(UserRole.OFFICER, Permission.PAYMENT_RECORD)).toBe(false);
    expect(hasRolePermission(UserRole.OFFICER, Permission.PROSECUTION_APPROVE_STEP_2)).toBe(false);
    expect(hasRolePermission(UserRole.OFFICER, Permission.PROSECUTION_REFER)).toBe(false);
  });

  it('grants SUPERVISOR legal review & step-2 approval only (no payments, step-3, or user CRUD)', () => {
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.ORDER_ISSUE)).toBe(true);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.CASE_DISMISS)).toBe(true);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.PROSECUTION_APPROVE_STEP_2)).toBe(true);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.USER_VIEW)).toBe(true);

    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.CASE_CREATE)).toBe(false);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.PAYMENT_RECORD)).toBe(false);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.PROSECUTION_APPROVE_STEP_3)).toBe(false);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.PROSECUTION_REFER)).toBe(false);
    expect(hasRolePermission(UserRole.SUPERVISOR, Permission.USER_MANAGE)).toBe(false);
  });

  it('grants COMMANDER exclusive step-3 approval and prosecutor referral', () => {
    expect(hasRolePermission(UserRole.COMMANDER, Permission.PROSECUTION_APPROVE_STEP_3)).toBe(true);
    expect(hasRolePermission(UserRole.COMMANDER, Permission.PROSECUTION_REFER)).toBe(true);
    expect(hasRolePermission(UserRole.COMMANDER, Permission.USER_VIEW)).toBe(true);

    expect(hasRolePermission(UserRole.COMMANDER, Permission.ORDER_ISSUE)).toBe(false);
    expect(hasRolePermission(UserRole.COMMANDER, Permission.PROSECUTION_APPROVE_STEP_2)).toBe(false);
    expect(hasRolePermission(UserRole.COMMANDER, Permission.USER_MANAGE)).toBe(false);
  });

  it('grants FINANCE payment recording only and ADMIN user management governance only', () => {
    expect(hasRolePermission(UserRole.FINANCE, Permission.PAYMENT_RECORD)).toBe(true);
    expect(hasRolePermission(UserRole.FINANCE, Permission.CASE_CREATE)).toBe(false);
    expect(hasRolePermission(UserRole.FINANCE, Permission.ORDER_ISSUE)).toBe(false);

    expect(hasRolePermission(UserRole.ADMIN, Permission.USER_MANAGE)).toBe(true);
    expect(hasRolePermission(UserRole.ADMIN, Permission.USER_VIEW)).toBe(true);
    expect(hasRolePermission(UserRole.ADMIN, Permission.CASE_VIEW)).toBe(true);
    expect(hasRolePermission(UserRole.ADMIN, Permission.ORDER_ISSUE)).toBe(false);
    expect(hasRolePermission(UserRole.ADMIN, Permission.PAYMENT_RECORD)).toBe(false);
    expect(hasRolePermission(UserRole.ADMIN, Permission.PROSECUTION_REFER)).toBe(false);
  });
});
