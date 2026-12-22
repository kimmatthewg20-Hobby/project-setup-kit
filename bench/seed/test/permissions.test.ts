import { describe, expect, it } from 'vitest';
import { can } from '../src/auth/permissions';
import { users } from '../src/data/sample';

const [encoder, , admin] = users;

describe('can', () => {
  it('lets an admin approve payrolls', () => {
    expect(can(admin!, 'payroll:approve')).toBe(true);
  });
  it('does not let an encoder approve payrolls', () => {
    expect(can(encoder!, 'payroll:approve')).toBe(false);
  });
});
