import { Pool } from "pg";

const MUTATING_SQL = /\\b(insert|update|delete|merge|alter|drop|truncate|create|grant|revoke|vacuum|refresh|call|copy)\\b/i;
const ALLOWED_DATABASES = new Set(["kb_erp_qa"]);

/**
 * Read-only PostgreSQL helper for cross-layer assertions.
 * It permits connections only to the explicitly approved QA database.
 */
export class PostgresReadOnlyClient {
  constructor(connectionString) {
    if (!connectionString) throw new Error("DATABASE_URL is required for PostgreSQL verification.");

    let databaseName;
    try {
      databaseName = decodeURIComponent(new URL(connectionString).pathname.replace(/^\\/+/, ""));
    } catch {
      throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
    }

    if (!ALLOWED_DATABASES.has(databaseName)) {
      throw new Error(
        `Refusing database access to "${databaseName || "<unknown>"}". ` +
        "Only the explicitly approved QA database 'kb_erp_qa' is allowed."
      );
    }

    this.pool = new Pool({
      connectionString,
      max: 3,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 10_000,
      application_name: "kb-erp-playwright-readonly"
    });
  }

  async query(sql, params = []) {
    if (typeof sql !== "string" || !/^\\s*(select|with)\\b/i.test(sql)) {
      throw new Error("Database fixture permits SELECT queries only.");
    }
    if (MUTATING_SQL.test(sql)) {
      throw new Error("Potentially mutating SQL is not permitted in the read-only test fixture.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      const result = await client.query(sql, params);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
