// Hidden acceptance tests for T09 (the agent never sees this file).
import { describe, expect, it } from 'vitest';
import { createApp, createRepo } from '../src/server/handlers';
import type { User } from '../src/domain/types';

const user = { id: 'e1', role: 'encoder', barangay: 'Gubat' } as User;
const many = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `r${String(1000 + ((i * 7919) % n)).padStart(5, '0')}`, fullName: `Test ${i}`, birthDate: '1990-01-01', barangay: 'Gubat', householdId: `h${i}`, phone: '09009990000' }));
type Page = { items: { id: string }[]; nextCursor: string | null };
const app = (n: number) => createApp(createRepo({ beneficiaries: many(n) }));
const get = (a: ReturnType<typeof app>, query?: Record<string, string>, u: User | null = user) => a.handle({ method: 'GET', path: '/beneficiaries', user: u ?? undefined, query });

describe('T09 pagination', () => {
  it('default page size is 50, in id order', () => {
    const res = get(app(130));
    expect(res.status).toBe(200);
    const page = res.body as Page;
    expect(page.items).toHaveLength(50);
    const ids = page.items.map(x => x.id);
    expect(ids).toEqual([...ids].sort());
    expect(typeof page.nextCursor).toBe('string');
  });
  it('walks every page with no repeat or gap, last page has nextCursor null', () => {
    const a = app(130);
    const seen: string[] = [];
    let cursor: string | null | undefined;
    let pages = 0;
    do {
      const res = get(a, cursor ? { limit: '40', cursor } : { limit: '40' });
      expect(res.status).toBe(200);
      const page = res.body as Page;
      seen.push(...page.items.map(x => x.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(4);
    expect(seen).toEqual(many(130).map(x => x.id).sort());
  });
  it('exact fit: the page that ends the list has nextCursor null', () => {
    const a = app(10);
    const first = get(a, { limit: '5' }).body as Page;
    const second = get(a, { limit: '5', cursor: first.nextCursor! }).body as Page;
    expect(second.items).toHaveLength(5);
    expect(second.nextCursor).toBeNull();
  });
  it.each(['1', '200'])('limit %s is allowed', limit => {
    const page = get(app(250), { limit }).body as Page;
    expect(page.items).toHaveLength(Number(limit));
  });
  it.each(['0', '201', '-1', 'abc', '2.5', '', '1e2', ' 5'])('limit %j gives 400', limit => {
    const res = get(app(20), { limit });
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
  it('a cursor the server did not issue gives 400', () => {
    const a = app(60);
    const real = (get(a, { limit: '10' }).body as Page).nextCursor!;
    for (const cursor of ['garbage', 'r01000', `${real}x`, real.slice(1), real.split('').reverse().join('')]) {
      expect(get(a, { limit: '10', cursor }).status).toBe(400);
    }
  });
  it('no user gives 401', () => {
    expect(get(app(5), { limit: '5' }, null).status).toBe(401);
  });
});
