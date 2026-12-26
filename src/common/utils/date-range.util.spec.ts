import { BadRequestException } from '@nestjs/common';
import { buildThaiDateRangeFilter } from './date-range.util';

describe('buildThaiDateRangeFilter', () => {
  it('returns undefined when both dateFrom and dateTo are omitted', () => {
    expect(buildThaiDateRangeFilter()).toBeUndefined();
  });

  it('parses YYYY-MM-DD consistently in Asia/Bangkok (+07:00) boundaries', () => {
    const range = buildThaiDateRangeFilter('2026-12-10', '2026-12-10');
    expect(range?.gte?.toISOString()).toBe('2026-12-09T17:00:00.000Z');
    expect(range?.lte?.toISOString()).toBe('2026-12-10T16:59:59.999Z');
  });

  it('rejects reversed date ranges (dateFrom > dateTo)', () => {
    expect(() =>
      buildThaiDateRangeFilter('2026-12-20', '2026-12-10'),
    ).toThrow(BadRequestException);
  });
});
