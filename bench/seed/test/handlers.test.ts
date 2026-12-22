import { describe, expect, it } from 'vitest';
import { createApp, createRepo } from '../src/server/handlers';
import { users } from '../src/data/sample';

const [encoder, , admin] = users;
const app = () => createApp(createRepo());

describe('handle', () => {
  it('needs a user to list beneficiaries', () => {
    expect(app().handle({ method: 'GET', path: '/beneficiaries' }).status).toBe(401);
  });
  it('lists beneficiaries in id order', () => {
    const res = app().handle({ method: 'GET', path: '/beneficiaries', user: encoder });
    const ids = (res.body as { items: { id: string }[] }).items.map(b => b.id);
    expect(ids).toEqual([...ids].sort());
  });
  it('shows a payroll total in pesos', () => {
    const res = app().handle({ method: 'GET', path: '/payrolls/p01', user: admin });
    expect(res.body).toMatchObject({ id: 'p01', total: '₱7,119.00' });
  });
  it('lets an admin approve a submitted payroll', () => {
    const res = app().handle({ method: 'POST', path: '/payrolls/p01/approve', user: admin });
    expect(res).toEqual({ status: 200, body: { id: 'p01', status: 'approved' } });
  });
  it('rejects approving a draft', () => {
    expect(app().handle({ method: 'POST', path: '/payrolls/p02/approve', user: admin }).status).toBe(409);
  });
});
