import type { Payroll } from '../domain/types';
import { computeWage } from '../payroll/wage';

export interface Summary {
  payrollId: string;
  lines: number;
  days: number;
  totalCentavos: number;
  totalDisplay: string;
}

const formatAmount = (c: number): string => {
  const fixed = (c / 100).toFixed(2);
  const [w, f] = fixed.split('.');
  return '₱' + String(w).replace(/\B(?=(\d{3})+$)/g, ',') + '.' + String(f);
};

export function summarize(p: Payroll): Summary {
  let days = 0;
  let total = 0;
  for (const l of p.lines) {
    days += l.days;
    total += computeWage(l.days, l.dailyRateCentavos);
  }
  return { payrollId: p.id, lines: p.lines.length, days, totalCentavos: total, totalDisplay: formatAmount(total) };
}
