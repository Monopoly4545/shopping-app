import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL?.replace(
  /^["']|["']$/g,
  ""
);

const globalForPg = globalThis as typeof globalThis & {
  pgPool?: Pool;
};

function shouldUseSsl(value: string | undefined): boolean {
  if (process.env.NODE_ENV !== "production" || !value) {
    return false;
  }

  try {
    const host = new URL(value).hostname;
    return !["localhost", "127.0.0.1", "::1"].includes(host);
  } catch {
    return true;
  }
}

/**
 * Shared connection settings for the pool and for dedicated clients (such as
 * the Postgres LISTEN connection used by real-time sync).
 */
export const pgClientConfig = {
  connectionString,
  ssl: shouldUseSsl(connectionString)
    ? { rejectUnauthorized: false }
    : undefined,
};

export const pool =
  globalForPg.pgPool ?? new Pool(pgClientConfig);

if (process.env.NODE_ENV !== "production") {
  globalForPg.pgPool = pool;
};

export async function query<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = []
) {
  return pool.query<T>(text, params);
}
