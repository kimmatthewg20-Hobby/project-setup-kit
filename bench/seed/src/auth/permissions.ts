import type { User } from '../domain/types';

export type Action = 'beneficiary:view' | 'beneficiary:edit' | 'payroll:view' | 'payroll:approve';

export interface Resource {
  barangay?: string;
  encodedBy?: string;
}

export function can(user: User, action: Action, resource: Resource = {}): boolean {
  void resource;
  if (user.role === 'admin') return true;
  if (user.role === 'encoder') return action !== 'payroll:approve';
  return false;
}
