import { QueryFailedError } from 'typeorm';

/**
 * Cross-dialect unique-constraint-violation check by driver code/message, for the two dialects we ship
 * (sqlite dev, postgres prod). Lets insert-or-converge (RMW) paths distinguish a real duplicate from an
 * unrelated failure without depending on a specific driver. Add another branch if a third driver is ever
 * supported.
 */
export function isUniqueViolation(err: unknown): boolean {
  const driver =
    err instanceof QueryFailedError
      ? (err.driverError as { code?: string; message?: string } | undefined)
      : err instanceof Error
        ? (err as Error & { code?: string })
        : undefined;
  if (!driver) return false;
  const code = driver?.code ?? '';
  const message = driver.message ?? (err instanceof Error ? err.message : '');
  return (
    code === '23505' /* postgres */ ||
    /^SQLITE_CONSTRAINT(?:_UNIQUE|_PRIMARYKEY)?$/.test(code) ||
    /UNIQUE constraint failed/i.test(message)
  );
}

/**
 * Cross-dialect "the table does not exist" check. Used to keep a table-clearing DELETE tolerant of a
 * genuinely-absent table while STILL surfacing every other failure (lock, I/O, syntax) — the opposite of
 * a blind `.catch(() => {})`. Postgres has a precise code (42P01 undefined_table). SQLite is matched by
 * MESSAGE only: its generic `SQLITE_ERROR` code (errno 1) is shared with syntax and other real errors, so
 * a code check would over-swallow. The message is read from both the driver error and the wrapped
 * QueryFailedError so a future TypeORM change to the nesting fails toward the regex still matching.
 */
export function isMissingTableError(err: unknown): boolean {
  const driver =
    err instanceof QueryFailedError
      ? (err.driverError as { code?: string; message?: string } | undefined)
      : err instanceof Error
        ? (err as Error & { code?: string })
        : undefined;
  if (!driver) return false;
  if (driver?.code === '42P01') return true; // postgres undefined_table
  const message = `${driver.message ?? ''} ${err instanceof Error ? err.message : ''}`;
  return driver.code === 'SQLITE_ERROR' && /no such table/i.test(message);
}
