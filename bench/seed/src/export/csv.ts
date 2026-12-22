import type { Payroll } from '../domain/types';
import { computeWage } from '../payroll/wage';

export function toCsv(rows: string[][]): string {
  return rows.map(r => r.join(',')).join('\n');
}

function peso(centavos: number): string {
  const [whole, cents] = (centavos / 100).toFixed(2).split('.');
  return `₱${(whole ?? '0').replace(/\B(?=(\d{3})+$)/g, ',')}.${cents}`;
}

// One row per pay line. Amount is display text, for people reading the file.
export function payrollCsv(p: Payroll, names: Map<string, string>): string {
  const rows = [['beneficiary', 'days', 'amount']];
  for (const l of p.lines) {
    rows.push([names.get(l.beneficiaryId) ?? l.beneficiaryId, String(l.days), peso(computeWage(l.days, l.dailyRateCentavos))]);
  }
  return toCsv(rows);
}
