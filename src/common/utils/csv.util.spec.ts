import { buildUtf8BomCsv, escapeCsvCell } from './csv.util';

describe('CSV Export Utility', () => {
  it('neutralizes formula injection characters and quotes commas cleanly', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1234')).toBe("'+1234");
    expect(escapeCsvCell('สน.ปทุมวัน, กทม.')).toBe('"สน.ปทุมวัน, กทม."');
  });

  it('prepends UTF-8 BOM for Thai Excel compatibility', () => {
    const csv = buildUtf8BomCsv(['สถานี', 'ยอดปรับ'], [['สน.ปทุมวัน', 1000]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('สถานี,ยอดปรับ');
    expect(csv).toContain('สน.ปทุมวัน,1000');
  });
});
