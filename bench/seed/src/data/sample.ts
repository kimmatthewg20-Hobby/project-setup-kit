import type { Beneficiary, Payroll, User } from '../domain/types';

// Fake people only: generated names, numbers in the 0900 test range.
export const beneficiaries: Beneficiary[] = [
  { id: 'b01', fullName: 'Ligaya Dimaculangan', birthDate: '1990-03-14', barangay: 'Bagasbas', householdId: 'h01', phone: '09001230001' },
  { id: 'b02', fullName: 'Ramil Sangalang', birthDate: '1985-11-02', barangay: 'Bagasbas', householdId: 'h02', phone: '09001230002' },
  { id: 'b03', fullName: 'Corazon Malabanan', birthDate: '1972-07-30', barangay: 'Calasgasan', householdId: 'h03', phone: '09001230003' },
  { id: 'b04', fullName: 'Dindo Pacheco', birthDate: '2001-01-19', barangay: 'Calasgasan', householdId: 'h03', phone: '09001230004' },
  { id: 'b05', fullName: 'Marites Villanueva', birthDate: '1966-05-05', barangay: 'Lag-on', householdId: 'h04', phone: '09001230005' },
  { id: 'b06', fullName: 'Jonel Abrenica', birthDate: '1998-09-23', barangay: 'Lag-on', householdId: 'h05', phone: '09001230006' },
  { id: 'b07', fullName: 'Rosalinda Bautista', birthDate: '1979-12-12', barangay: 'Bagasbas', householdId: 'h06', phone: '09001230007' },
  { id: 'b08', fullName: 'Efren Cabañero', birthDate: '1993-04-08', barangay: 'Calasgasan', householdId: 'h07', phone: '09001230008' },
];

export const users: User[] = [
  { id: 'u-enc-bag', role: 'encoder', barangay: 'Bagasbas' },
  { id: 'u-enc-cal', role: 'encoder', barangay: 'Calasgasan' },
  { id: 'u-admin', role: 'admin', barangay: 'Daet' },
];

export const payrolls: Payroll[] = [
  {
    id: 'p01', status: 'submitted', barangay: 'Bagasbas', encodedBy: 'u-enc-bag',
    lines: [
      { beneficiaryId: 'b01', days: 10, dailyRateCentavos: 39550 },
      { beneficiaryId: 'b02', days: 8, dailyRateCentavos: 39550 },
    ],
  },
  {
    id: 'p02', status: 'draft', barangay: 'Calasgasan', encodedBy: 'u-enc-cal',
    lines: [{ beneficiaryId: 'b03', days: 5, dailyRateCentavos: 41000 }],
  },
];
