import type { User } from '../domain/types';

// Which buttons the web page shows. Display only: the server decides what is allowed.
export function visibleActions(user: User): string[] {
  const actions = ['View beneficiaries', 'View payrolls'];
  if (user.role === 'encoder' || user.role === 'admin') actions.push('Edit beneficiary');
  if (user.role === 'admin') actions.push('Approve payroll');
  return actions;
}
