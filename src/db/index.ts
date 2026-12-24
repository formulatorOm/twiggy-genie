import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

// Cache the Postgres client across Next.js hot reloads in development.
const globalForDb = globalThis as unknown as {
  pgClient: postgres.Sql | undefined;
};

function createClient() {
  if (!connectionString) {
    // Allow `next build` / typecheck to import modules before env is set;
    // actual DB queries will fail clearly if DATABASE_URL is missing.
    return postgres("postgres://missing:missing@localhost:5432/missing", {
      prepare: false,
      max: 1,
    });
  }

  return postgres(connectionString, {
    prepare: false, // Required for Neon / PgBouncer transaction poolers.
    max: 5,
    idle_timeout: 20,
    connect_timeout: 15,
  });
}

const client = globalForDb.pgClient ?? createClient();
if (process.env.NODE_ENV !== "production") {
  globalForDb.pgClient = client;
}

export const db = drizzle(client, { schema });
export { schema };
