import dotenv from "dotenv";
import path from "node:path";

const ENVIRONMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Load private local overrides first, then the selected named environment.
 * Existing process/CI variables always win because dotenv does not override
 * values already present in process.env.
 */
export function loadEnv(defaultEnvironment = "qa") {
  const environment = process.env.ENV || process.env.ENVIRONMENT || defaultEnvironment;

  if (!ENVIRONMENT_PATTERN.test(environment)) {
    throw new Error("ENV/ENVIRONMENT must contain only letters, numbers, hyphens or underscores.");
  }

  const localPath = path.resolve(process.cwd(), ".env.local");
  const environmentPath = path.resolve(process.cwd(), `config/env/.env.${environment}`);
  const result = dotenv.config({ path: [localPath, environmentPath] });

  if (result.error && result.error.code !== "ENOENT") {
    throw result.error;
  }

  if (!result.parsed || Object.keys(result.parsed).length === 0) {
    console.warn("[env] No local or named environment file was loaded; using process environment variables.");
  } else {
    console.info(`[env] Environment configuration loaded for "${environment}" (values are not logged).`);
  }

  return environment;
}
