import { describe, expect, it } from 'vitest';
import { visibleActions } from '../src/ui/menu';
import { users } from '../src/data/sample';

describe('visibleActions', () => {
  it('hides approval from encoders', () => {
    expect(visibleActions(users[0]!)).not.toContain('Approve payroll');
  });
});
