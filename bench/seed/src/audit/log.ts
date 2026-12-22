// Audit log: entries are batched and handed to the sink after flushMs, or at once on flush().
export interface AuditEntry {
  at: string; // ISO instant
  actor: string;
  action: string;
  detail: string;
}

export interface AuditLog {
  append(e: Omit<AuditEntry, 'at'>): void;
  flush(): void;
  pending(): number;
}

export interface AuditOptions {
  flushMs: number;
  sink: (batch: AuditEntry[]) => void;
  now?: () => Date;
}

export function createAuditLog(opts: AuditOptions): AuditLog {
  const now = opts.now ?? (() => new Date());
  let buffer: AuditEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = (): void => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!buffer.length) return;
    const batch = buffer;
    buffer = [];
    opts.sink(batch);
  };
  return {
    append(e) {
      buffer.push({ ...e, at: now().toISOString() });
      if (!timer) timer = setTimeout(flush, opts.flushMs);
    },
    flush,
    pending: () => buffer.length,
  };
}
