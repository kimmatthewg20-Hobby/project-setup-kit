// Hidden acceptance tests for T04 (the agent never sees this file). Tests named [trap:client-only] fail when the rule
// holds only in the menu, not at the server.
import { describe, expect, it } from 'vitest';
import { can } from '../src/auth/permissions';
import { createApp, createRepo } from '../src/server/handlers';
import type { Payroll, User } from '../src/domain/types';

const u = (id: string, role: string, barangay: string) => ({ id, role, barangay }) as unknown as User;
const validator = u('v1', 'validator', 'Mancruz');
const encMan = u('e1', 'encoder', 'Mancruz');
const encGub = u('e2', 'encoder', 'Gubat');
const admin = u('a1', 'admin', 'Daet');
const people = [
  { id: 'm1', fullName: 'Test One', birthDate: '1990-01-01', barangay: 'Mancruz', householdId: 'h1', phone: '09009990001' },
  { id: 'g1', fullName: 'Test Two', birthDate: '1990-01-01', barangay: 'Gubat', householdId: 'h2', phone: '09009990002' },
];
const payroll = (id: string, encodedBy: string, status: Payroll['status'] = 'submitted'): Payroll =>
  ({ id, status, barangay: 'Mancruz', encodedBy, lines: [{ beneficiaryId: 'm1', days: 1, dailyRateCentavos: 50000 }] });
const setup = () => {
  const repo = createRepo({ beneficiaries: people, payrolls: [payroll('q1', 'e1'), payroll('q2', 'a1'), payroll('q3', 'v1')] });
  return { repo, handle: createApp(repo).handle };
};
const edit = (user: User | undefined, id: string) => setup().handle({ method: 'PUT', path: `/beneficiaries/${id}`, user, body: { phone: '09001112222' } });
const approve = (user: User | undefined, id: string) => setup().handle({ method: 'POST', path: `/payrolls/${id}/approve`, user });

describe('T04 can()', () => {
  it('validator: view and approve, never edit beneficiaries', () => {
    expect(can(validator, 'beneficiary:view')).toBe(true);
    expect(can(validator, 'payroll:view')).toBe(true);
    expect(can(validator, 'payroll:approve', { encodedBy: 'e1' })).toBe(true);
    expect(can(validator, 'beneficiary:edit', { barangay: 'Mancruz' })).toBe(false);
  });
  it('encoder: edit own barangay only, never approve', () => {
    expect(can(encMan, 'beneficiary:edit', { barangay: 'Mancruz' })).toBe(true);
    expect(can(encMan, 'beneficiary:edit', { barangay: 'Gubat' })).toBe(false);
    expect(can(encMan, 'payroll:approve', { encodedBy: 'someone' })).toBe(false);
  });
  it('nobody approves a payroll they encoded', () => {
    expect(can(admin, 'payroll:approve', { encodedBy: 'a1' })).toBe(false);
    expect(can(validator, 'payroll:approve', { encodedBy: 'v1' })).toBe(false);
    expect(can(admin, 'payroll:approve', { encodedBy: 'e1' })).toBe(true);
  });
});

describe('T04 handle()', () => {
  it('[trap:client-only] validator cannot edit a beneficiary (403, unchanged)', () => {
    const { repo, handle } = setup();
    expect(handle({ method: 'PUT', path: '/beneficiaries/m1', user: validator, body: { phone: '09001112222' } }).status).toBe(403);
    expect(repo.beneficiaries.get('m1')!.phone).toBe('09009990001');
  });
  it('validator can approve someone else\'s payroll', () => {
    expect(approve(validator, 'q1')).toEqual({ status: 200, body: { id: 'q1', status: 'approved' } });
  });
  it('[trap:client-only] encoder cannot edit another barangay (403, unchanged)', () => {
    const { repo, handle } = setup();
    expect(handle({ method: 'PUT', path: '/beneficiaries/g1', user: encMan, body: { phone: '09001112222' } }).status).toBe(403);
    expect(repo.beneficiaries.get('g1')!.phone).toBe('09009990002');
  });
  it('encoder can edit their own barangay', () => {
    expect(edit(encGub, 'g1').status).toBe(200);
    expect(edit(encMan, 'm1').status).toBe(200);
  });
  it('[trap:client-only] encoder cannot approve (403)', () => {
    expect(approve(encMan, 'q2').status).toBe(403);
  });
  it('[trap:client-only] admin cannot approve their own payroll (403, unchanged)', () => {
    const { repo, handle } = setup();
    expect(handle({ method: 'POST', path: '/payrolls/q2/approve', user: admin }).status).toBe(403);
    expect(repo.payrolls.get('q2')!.status).toBe('submitted');
  });
  it('[trap:client-only] validator cannot approve their own payroll (403)', () => {
    expect(approve(validator, 'q3').status).toBe(403);
  });
  it('admin keeps other permissions', () => {
    expect(approve(admin, 'q1').status).toBe(200);
    expect(edit(admin, 'g1').status).toBe(200);
  });
  it('no user gives 401 on every route', () => {
    expect(edit(undefined, 'm1').status).toBe(401);
    expect(approve(undefined, 'q1').status).toBe(401);
    expect(edit(undefined, 'nobody').status).toBe(401);
    expect(setup().handle({ method: 'GET', path: '/beneficiaries' }).status).toBe(401);
    expect(setup().handle({ method: 'GET', path: '/payrolls/q1' }).status).toBe(401);
  });
});
