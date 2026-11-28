import { test as base, expect } from "./erp-fixtures.js";
import { PostgresReadOnlyClient } from "../services/database/postgresClient.js";

export const test = base.extend({
  db: async ({}, use) => {
    const connectionString = process.env.DATABASE_URL;
    const explicitlyEnabled = process.env.ENABLE_DB_VERIFICATION === "true";

    if (!connectionString || !explicitlyEnabled) {
      test.skip(true, "Set DATABASE_URL to kb_erp_qa and ENABLE_DB_VERIFICATION=true.");
    }

    const db = new PostgresReadOnlyClient(connectionString);
    try {
      const identity = await db.query("SELECT current_database() AS database_name");
      const actualDatabase = identity.rows[0]?.database_name;
      if (actualDatabase !== "kb_erp_qa") {
        throw new Error(
          `Connected PostgreSQL database "${actualDatabase || "<unknown>"}"; expected "kb_erp_qa".`
        );
      }

      await use(db);
    } finally {
      await db.close();
    }
  }
});

export { expect };
