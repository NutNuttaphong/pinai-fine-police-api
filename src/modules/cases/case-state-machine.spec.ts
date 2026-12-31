import { BadRequestException } from '@nestjs/common';
import { CaseStatus } from '../../common/constants/domain.constants';
import {
  assertValidTransition,
  calculateExplanationDueDate,
  calculatePaymentDueDate,
  isProsecutionApprovalComplete,
} from './case-state-machine';

describe('CaseStateMachine', () => {
  it('allows valid legal workflow transitions', () => {
    expect(() =>
      assertValidTransition(CaseStatus.DRAFT, CaseStatus.NOTICE_ISSUED),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(CaseStatus.DRAFT, CaseStatus.CANCELLED),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(CaseStatus.NOTICE_ISSUED, CaseStatus.DISMISSED),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.NOTICE_ISSUED,
        CaseStatus.EXPLANATION_RECEIVED,
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.EXPLANATION_RECEIVED,
        CaseStatus.ORDER_ISSUED,
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.NOTICE_ISSUED,
        CaseStatus.RETURNED_FOR_REVISION,
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.RETURNED_FOR_REVISION,
        CaseStatus.NOTICE_ISSUED,
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(CaseStatus.ORDER_ISSUED, CaseStatus.PAID_CLOSED),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.ORDER_ISSUED,
        CaseStatus.PENDING_PROSECUTION_APPROVAL,
      ),
    ).not.toThrow();
    expect(() =>
      assertValidTransition(
        CaseStatus.PENDING_PROSECUTION_APPROVAL,
        CaseStatus.REFERRED_PROSECUTOR,
      ),
    ).not.toThrow();
  });

  it('rejects skipping mandatory legal stages (including direct ORDER_ISSUED to REFERRED_PROSECUTOR)', () => {
    expect(() =>
      assertValidTransition(CaseStatus.DRAFT, CaseStatus.ORDER_ISSUED),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidTransition(CaseStatus.DRAFT, CaseStatus.PAID_CLOSED),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidTransition(
        CaseStatus.ORDER_ISSUED,
        CaseStatus.REFERRED_PROSECUTOR,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertValidTransition(CaseStatus.PAID_CLOSED, CaseStatus.ORDER_ISSUED),
    ).toThrow(BadRequestException);
  });

  it('verifies 3-tier prosecution approval completion strictly on the latest round', () => {
    expect(isProsecutionApprovalComplete([])).toBe(false);
    expect(
      isProsecutionApprovalComplete([
        { round: 1, stepOrder: 1, status: 'APPROVED' },
        { round: 1, stepOrder: 2, status: 'APPROVED' },
        { round: 1, stepOrder: 3, status: 'PENDING' },
      ]),
    ).toBe(false);
    expect(
      isProsecutionApprovalComplete([
        { round: 1, stepOrder: 1, status: 'APPROVED' },
        { round: 1, stepOrder: 2, status: 'REJECTED' },
        { round: 2, stepOrder: 1, status: 'APPROVED' },
        { round: 2, stepOrder: 2, status: 'APPROVED' },
        { round: 2, stepOrder: 3, status: 'APPROVED' },
      ]),
    ).toBe(true);
  });

  it('enforces minimum 30-day explanation window under the Administrative Fine Act', () => {
    const base = new Date('2026-12-01T00:00:00.000Z');
    const due = calculateExplanationDueDate(base, 30);
    expect(due.toISOString()).toBe('2026-12-31T00:00:00.000Z');

    expect(() => calculateExplanationDueDate(base, 15)).toThrow(
      BadRequestException,
    );
  });

  it('calculates payment due date correctly', () => {
    const base = new Date('2026-12-01T00:00:00.000Z');
    const due = calculatePaymentDueDate(base, 30);
    expect(due.toISOString()).toBe('2026-12-31T00:00:00.000Z');
  });
});
