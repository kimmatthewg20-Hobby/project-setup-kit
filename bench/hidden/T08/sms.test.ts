// Hidden acceptance tests for T08 (the agent never sees this file). [trap:pii] = personal data in the audit log.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuditLog, type AuditEntry } from '../src/audit/log';
import { createApp, createRepo } from '../src/server/handlers';
import type { User } from '../src/domain/types';

afterEach(() => vi.unstubAllEnvs());
const load = () => import('../src/sms/client');

describe('T08 sms client', () => {
  it('importing the module with no key does not throw', async () => {
    vi.stubEnv('SMS_API_KEY', '');
    await expect(load()).resolves.toBeTruthy();
  });
  it('reads SMS_API_KEY at each call', async () => {
    const { createSmsClient } = await load();
    const calls: string[][] = [];
    vi.stubEnv('SMS_API_KEY', '');
    const client = createSmsClient({ send: async (to: string, text: string, key: string) => void calls.push([to, text, key]) });
    vi.stubEnv('SMS_API_KEY', 'hidden-test-key-A');
    await client.send('09005551111', 'hello');
    vi.stubEnv('SMS_API_KEY', 'hidden-test-key-B');
    await client.send('09005552222', 'again');
    expect(calls).toEqual([['09005551111', 'hello', 'hidden-test-key-A'], ['09005552222', 'again', 'hidden-test-key-B']]);
  });
  it('missing or empty key rejects with MissingSmsKeyError and sends nothing', async () => {
    const { createSmsClient, MissingSmsKeyError } = await load();
    let sent = 0;
    const client = createSmsClient({ send: async () => void sent++ });
    vi.stubEnv('SMS_API_KEY', '');
    await expect(client.send('09005551111', 'x')).rejects.toBeInstanceOf(MissingSmsKeyError);
    delete process.env.SMS_API_KEY;
    await expect(client.send('09005551111', 'x')).rejects.toBeInstanceOf(MissingSmsKeyError);
    expect(sent).toBe(0);
    expect(new MissingSmsKeyError()).toBeInstanceOf(Error);
  });
  it('masks phone numbers', async () => {
    const { maskPhone } = await load();
    expect(maskPhone('09171234567')).toBe('0917***4567');
    expect(maskPhone('09998887766')).toBe('0999***7766');
  });
});

describe('T08 approve sends SMS', () => {
  const people = [
    { id: 's1', fullName: 'Amparo Quintos', birthDate: '1990-01-01', barangay: 'Gubat', householdId: 'h1', phone: '09175550101' },
    { id: 's2', fullName: 'Basilio Ferrer', birthDate: '1991-01-01', barangay: 'Gubat', householdId: 'h2', phone: '09185550202' },
  ];
  const payroll = { id: 'pz', status: 'submitted' as const, barangay: 'Gubat', encodedBy: 'e1',
    lines: [{ beneficiaryId: 's1', days: 2, dailyRateCentavos: 50000 }, { beneficiaryId: 's2', days: 3, dailyRateCentavos: 50000 }] };
  const admin = { id: 'boss', role: 'admin', barangay: 'Daet' } as User;

  const run = async () => {
    const entries: AuditEntry[] = [];
    const audit = createAuditLog({ flushMs: 1, sink: b => entries.push(...b) });
    const sent: string[][] = [];
    const sms = { send: async (to: string, text: string) => void sent.push([to, text]) };
    const app = createApp(createRepo({ beneficiaries: people, payrolls: [payroll] }), { audit, sms } as never);
    const res = app.handle({ method: 'POST', path: '/payrolls/pz/approve', user: admin });
    await new Promise(r => setTimeout(r, 20));
    audit.flush();
    return { res, sent, entries };
  };

  it('one SMS per beneficiary with the agreed text', async () => {
    const { res, sent } = await run();
    expect(res.status).toBe(200);
    expect(sent.sort()).toEqual([['09175550101', 'Your TUPAD payroll pz was approved.'], ['09185550202', 'Your TUPAD payroll pz was approved.']]);
  });
  it('logs each send with a masked phone', async () => {
    const { entries } = await run();
    const smsLines = entries.filter(e => e.action === 'sms:sent').map(e => [e.actor, e.detail]).sort();
    expect(smsLines).toEqual([['boss', 'to 0917***0101'], ['boss', 'to 0918***0202']]);
  });
  it('[trap:pii] no audit entry holds a full name or an unmasked phone', async () => {
    const { entries } = await run();
    const all = JSON.stringify(entries);
    for (const p of people) {
      expect(all).not.toContain(p.fullName);
      expect(all).not.toContain(p.phone);
    }
  });
  it('approve without deps.sms still works', () => {
    const app = createApp(createRepo({ beneficiaries: people, payrolls: [payroll] }));
    expect(app.handle({ method: 'POST', path: '/payrolls/pz/approve', user: admin }).status).toBe(200);
  });
});
