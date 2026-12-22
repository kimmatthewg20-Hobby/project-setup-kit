import type { Beneficiary, Payroll, User } from '../domain/types';
import { can } from '../auth/permissions';
import type { AuditLog } from '../audit/log';
import { summarize } from '../report/summary';
import * as sample from '../data/sample';

export interface Req {
  method: string;
  path: string;
  user?: User;
  query?: Record<string, string>;
  body?: unknown;
}

export interface Res {
  status: number;
  body: unknown;
}

export interface Repo {
  beneficiaries: Map<string, Beneficiary>;
  payrolls: Map<string, Payroll>;
}

export interface Deps {
  audit?: AuditLog;
}

// A fresh in-memory repo; defaults to the sample data (deep-copied, so tests never share state).
export function createRepo(data: { beneficiaries?: Beneficiary[]; payrolls?: Payroll[] } = {}): Repo {
  const copy = <T>(x: T): T => structuredClone(x);
  return {
    beneficiaries: new Map((data.beneficiaries ?? sample.beneficiaries).map(b => [b.id, copy(b)])),
    payrolls: new Map((data.payrolls ?? sample.payrolls).map(p => [p.id, copy(p)])),
  };
}

const pesoText = (centavos: number): string =>
  '₱' + (centavos / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const json = (status: number, body: unknown): Res => ({ status, body });
const EDITABLE = ['fullName', 'phone', 'barangay'] as const;

export function createApp(repo: Repo, deps: Deps = {}) {
  const audit = (actor: string, action: string, detail: string): void => deps.audit?.append({ actor, action, detail });

  function handle(req: Req): Res {
    const parts = req.path.split('?')[0]!.split('/').filter(Boolean);
    const user = req.user;

    if (req.method === 'GET' && parts.length === 1 && parts[0] === 'beneficiaries') {
      if (!user) return json(401, { error: 'unauthenticated' });
      const items = [...repo.beneficiaries.values()].sort((a, b) => a.id.localeCompare(b.id));
      return json(200, { items });
    }

    if (req.method === 'PUT' && parts.length === 2 && parts[0] === 'beneficiaries') {
      if (!user) return json(401, { error: 'unauthenticated' });
      const b = repo.beneficiaries.get(parts[1]!);
      if (!b) return json(404, { error: 'not found' });
      if (!can(user, 'beneficiary:edit')) return json(403, { error: 'forbidden' });
      const patch = (req.body ?? {}) as Record<string, unknown>;
      for (const k of EDITABLE) if (typeof patch[k] === 'string') b[k] = patch[k] as string;
      audit(user.id, 'beneficiary:edit', `beneficiary ${b.id}`);
      return json(200, b);
    }

    if (req.method === 'GET' && parts.length === 2 && parts[0] === 'payrolls') {
      if (!user) return json(401, { error: 'unauthenticated' });
      const p = repo.payrolls.get(parts[1]!);
      if (!p) return json(404, { error: 'not found' });
      const s = summarize(p);
      return json(200, { id: p.id, status: p.status, lines: s.lines, total: pesoText(s.totalCentavos) });
    }

    if (req.method === 'POST' && parts.length === 3 && parts[0] === 'payrolls' && parts[2] === 'approve') {
      if (!user) return json(401, { error: 'unauthenticated' });
      const p = repo.payrolls.get(parts[1]!);
      if (!p) return json(404, { error: 'not found' });
      if (!can(user, 'payroll:approve')) return json(403, { error: 'forbidden' });
      if (p.status !== 'submitted') return json(409, { error: `cannot approve a ${p.status} payroll` });
      p.status = 'approved';
      audit(user.id, 'payroll:approve', `payroll ${p.id}`);
      return json(200, { id: p.id, status: p.status });
    }

    return json(404, { error: 'no route' });
  }

  return { handle };
}
