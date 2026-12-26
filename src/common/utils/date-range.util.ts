import { BadRequestException } from '@nestjs/common';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseThaiBoundaryDate(value: string, boundary: 'start' | 'end'): Date {
  const trimmed = value.trim();
  const normalized = DATE_ONLY_REGEX.test(trimmed)
    ? boundary === 'start'
      ? `${trimmed}T00:00:00.000+07:00`
      : `${trimmed}T23:59:59.999+07:00`
    : trimmed;

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('รูปแบบวันที่ไม่ถูกต้อง');
  }
  return parsed;
}

export function buildThaiDateRangeFilter(
  dateFrom?: string,
  dateTo?: string,
): { gte?: Date; lte?: Date } | undefined {
  if (!dateFrom && !dateTo) {
    return undefined;
  }

  const range: { gte?: Date; lte?: Date } = {};
  if (dateFrom) {
    range.gte = parseThaiBoundaryDate(dateFrom, 'start');
  }
  if (dateTo) {
    range.lte = parseThaiBoundaryDate(dateTo, 'end');
  }

  if (range.gte && range.lte && range.gte.getTime() > range.lte.getTime()) {
    throw new BadRequestException('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด');
  }

  return range;
}
