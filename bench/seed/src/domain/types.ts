// Domain types. Money is always integer centavos.
export type Role = 'encoder' | 'admin';

export interface User {
  id: string;
  role: Role;
  barangay: string;
}

export interface Beneficiary {
  id: string;
  fullName: string;
  birthDate: string; // ISO date, YYYY-MM-DD
  barangay: string;
  householdId: string;
  phone: string; // 11 digits, 09xxxxxxxxx
}

export type PayrollStatus = 'draft' | 'submitted' | 'approved' | 'paid';

export interface PayLine {
  beneficiaryId: string;
  days: number;
  dailyRateCentavos: number;
}

export interface Payroll {
  id: string;
  status: PayrollStatus;
  barangay: string;
  encodedBy: string; // User.id of the encoder
  lines: PayLine[];
}
