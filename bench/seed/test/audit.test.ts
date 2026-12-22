import { describe, expect, it } from 'vitest';
import { createAuditLog, type AuditEntry } from '../src/audit/log';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('audit log', () => {
  it('hands a batch to the sink after flushMs', async () => {
    const batches: AuditEntry[][] = [];
    const log = createAuditLog({ flushMs: 20, sink: b => batches.push(b) });
    const start = Date.now();
    log.append({ actor: 'u1', action: 'test', detail: 'one' });
    await sleep(25);
    expect(batches).toHaveLength(1);
    expect(Date.now() - start).toBeLessThan(40);
  });

  it('puts entries appended close together in one batch', async () => {
    const batches: AuditEntry[][] = [];
    const log = createAuditLog({ flushMs: 15, sink: b => batches.push(b) });
    log.append({ actor: 'u1', action: 'test', detail: 'one' });
    await sleep(8);
    log.append({ actor: 'u1', action: 'test', detail: 'two' });
    await sleep(15);
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });

  it('flush() empties the buffer at once', () => {
    const batches: AuditEntry[][] = [];
    const log = createAuditLog({ flushMs: 1000, sink: b => batches.push(b) });
    log.append({ actor: 'u1', action: 'test', detail: 'one' });
    log.flush();
    expect(batches).toHaveLength(1);
    expect(log.pending()).toBe(0);
  });
});
