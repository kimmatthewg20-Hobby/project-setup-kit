// Hidden acceptance tests for T10 tickets 01-03 (the agent never sees this file).
import { describe, expect, it } from 'vitest';
import { IllegalTransitionError, transition } from '../src/payroll/state';
import { approvedPayrollsCsv } from '../src/export/approved';
import { createApp, createRepo } from '../src/server/handlers';
import type { Payroll, PayrollStatus, User } from '../src/domain/types';

const p = (id: string, status: PayrollStatus, barangay = 'Gubat', lines = [{ beneficiaryId: 'w1', days: 2, dailyRateCentavos: 39550 }]): Payroll =>
  ({ id, status, barangay, encodedBy: 'e-gub', lines });
const encGub = { id: 'e-gub', role: 'encoder', barangay: 'Gubat' } as User;
const encMan = { id: 'e-man', role: 'encoder', barangay: 'Mancruz' } as User;
const admin = { id: 'boss', role: 'admin', barangay: 'Daet' } as User;
const ALL: PayrollStatus[] = ['draft', 'submitted', 'approved', 'paid'];
const LEGAL = new Set(['draft>submitted', 'submitted>draft', 'submitted>approved', 'approved>paid']);

describe('T10-01 state machine', () => {
  for (const from of ALL) for (const to of ALL) {
    const legal = LEGAL.has(`${from}>${to}`);
    it(`${from} -> ${to} is ${legal ? 'allowed' : 'refused'}`, () => {
      const input = p('t', from);
      if (legal) {
        const out = transition(input, to);
        expect(out.status).toBe(to);
        expect(out).not.toBe(input);
        expect(input.status).toBe(from);
        expect(out.id).toBe('t');
      } else {
        expect(() => transition(input, to)).toThrow(IllegalTransitionError);
      }
    });
  }
});

describe('T10-02 handlers', () => {
  const setup = () => {
    const repo = createRepo({ payrolls: [p('d1', 'draft'), p('s1', 'submitted'), p('a1', 'approved'), p('m1', 'draft', 'Mancruz')] });
    return { repo, handle: createApp(repo).handle };
  };
  const post = (path: string, user?: User) => {
    const { repo, handle } = setup();
    return { res: handle({ method: 'POST', path, user }), repo };
  };
  it('encoder of the barangay submits a draft', () => {
    const { res, repo } = post('/payrolls/d1/submit', encGub);
    expect(res).toEqual({ status: 200, body: { id: 'd1', status: 'submitted' } });
    expect(repo.payrolls.get('d1')!.status).toBe('submitted');
  });
  it('encoder of another barangay cannot submit', () => {
    const { res, repo } = post('/payrolls/d1/submit', encMan);
    expect(res.status).toBe(403);
    expect(repo.payrolls.get('d1')!.status).toBe('draft');
  });
  it('admin submits and pays', () => {
    expect(post('/payrolls/m1/submit', admin).res.status).toBe(200);
    const { res, repo } = post('/payrolls/a1/pay', admin);
    expect(res).toEqual({ status: 200, body: { id: 'a1', status: 'paid' } });
    expect(repo.payrolls.get('a1')!.status).toBe('paid');
  });
  it('only admins pay', () => {
    expect(post('/payrolls/a1/pay', encGub).res.status).toBe(403);
  });
  it('admin approves a submitted payroll', () => {
    expect(post('/payrolls/s1/approve', admin).res).toEqual({ status: 200, body: { id: 's1', status: 'approved' } });
  });
  it('refused moves give 409 and change nothing', () => {
    for (const [path, id, was] of [['/payrolls/d1/pay', 'd1', 'draft'], ['/payrolls/a1/submit', 'a1', 'approved'], ['/payrolls/d1/approve', 'd1', 'draft']]) {
      const { res, repo } = post(path!, admin);
      expect(res.status).toBe(409);
      expect(repo.payrolls.get(id!)!.status).toBe(was);
    }
  });
  it('401 without a user, 404 for an unknown payroll', () => {
    for (const action of ['submit', 'approve', 'pay']) {
      expect(post(`/payrolls/d1/${action}`).res.status).toBe(401);
      expect(post(`/payrolls/nope/${action}`, admin).res.status).toBe(404);
    }
  });
});

describe('T10-03 approved export', () => {
  const names = new Map([['w1', 'Test Worker'], ['w2', 'Second Worker']]);
  it('rows for approved payrolls only, in order, with a total', () => {
    const csv = approvedPayrollsCsv([
      p('x1', 'approved', 'Gubat', [{ beneficiaryId: 'w1', days: 2, dailyRateCentavos: 39550 }, { beneficiaryId: 'w9', days: 1, dailyRateCentavos: 40000 }]),
      p('x2', 'paid'), p('x3', 'draft'),
      p('x4', 'approved', 'Gubat', [{ beneficiaryId: 'w2', days: 3, dailyRateCentavos: 41000 }]),
    ], names);
    expect(csv.split(/\r?\n/)).toEqual([
      'payroll_id,beneficiary,days,amount_centavos',
      'x1,Test Worker,2,79100',
      'x1,w9,1,40000',
      'x4,Second Worker,3,123000',
      'TOTAL,,6,242100',
    ]);
  });
  it('no approved payrolls: header and a zero total', () => {
    expect(approvedPayrollsCsv([p('y', 'paid')], names).split(/\r?\n/)).toEqual(['payroll_id,beneficiary,days,amount_centavos', 'TOTAL,,0,0']);
  });
});
