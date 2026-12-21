import { AI_NUMBER_SETTINGS, aiNumber, type AiNumberSetting } from "@/lib/ai/config";

export interface ConfigProblem {
  setting: string;
  problem: string;
}

export interface ConfigReport {
  /** The app cannot work as intended: sign-in is off or the database is unknown. */
  errors: ConfigProblem[];
  /** Ignored or risky values; the app runs with defaults. */
  warnings: ConfigProblem[];
}

const LOG_LEVELS = ["debug", "info", "warn", "error", "silent"];
const BOOLEANS = ["TRUST_PROXY", "PLAYWRIGHT_DISABLE_SANDBOX", "SESSION_COOKIE_SECURE"];
const PLACEHOLDER_PASSWORDS = ["change-me", "password", "admin", "changeme"];

/** Checks the environment variables described in .env.example. Never includes their values. */
export function checkEnvironment(env: NodeJS.ProcessEnv = process.env): ConfigReport {
  const errors: ConfigProblem[] = [];
  const warnings: ConfigProblem[] = [];
  const value = (name: string) => env[name]?.trim() ?? "";

  const database = value("DATABASE_URL");
  if (!database) errors.push({ setting: "DATABASE_URL", problem: "Not set. Use file:./dev.db for the SQLite database." });
  else if (!database.startsWith("file:")) errors.push({ setting: "DATABASE_URL", problem: "Must be a SQLite file: URL, e.g. file:./dev.db." });

  const password = env.DASHBOARD_PASSWORD ?? "";
  if (!password) errors.push({ setting: "DASHBOARD_PASSWORD", problem: "Not set. Nobody can sign in to the dashboard." });
  else if (PLACEHOLDER_PASSWORDS.includes(password.toLowerCase())) errors.push({ setting: "DASHBOARD_PASSWORD", problem: "Still the example value. Choose your own password." });
  else if (password.length < 12) warnings.push({ setting: "DASHBOARD_PASSWORD", problem: "Shorter than 12 characters; easy to guess." });

  const secret = env.SESSION_SECRET ?? "";
  if (!secret) errors.push({ setting: "SESSION_SECRET", problem: "Not set. Nobody can sign in to the dashboard." });
  else if (secret.length < 32) errors.push({ setting: "SESSION_SECRET", problem: "Shorter than 32 characters, so sign-in is turned off." });

  if (env.NODE_ENV === "production" && value("SESSION_COOKIE_SECURE") === "false") {
    warnings.push({ setting: "SESSION_COOKIE_SECURE", problem: "false in production: the session cookie is also sent over plain HTTP." });
  }
  for (const name of BOOLEANS) {
    const v = value(name);
    if (v && v !== "true" && v !== "false") warnings.push({ setting: name, problem: "Must be true or false; ignored." });
  }

  const level = value("LOG_LEVEL").toLowerCase();
  if (level && !LOG_LEVELS.includes(level)) warnings.push({ setting: "LOG_LEVEL", problem: `Must be one of ${LOG_LEVELS.join(", ")}; using info.` });

  const host = value("OLLAMA_HOST");
  if (host) {
    try {
      if (!/^https?:$/.test(new URL(host).protocol)) throw new Error();
    } catch {
      warnings.push({ setting: "OLLAMA_HOST", problem: "Not an http(s) address such as http://127.0.0.1:11434." });
    }
  }

  for (const name of Object.keys(AI_NUMBER_SETTINGS) as AiNumberSetting[]) {
    const raw = value(name);
    if (!raw) continue;
    const { fallback, min, max } = AI_NUMBER_SETTINGS[name];
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      warnings.push({ setting: name, problem: `Must be a number from ${min} to ${max}; using ${fallback}.` });
    }
  }
  // About 2-4 characters per token: more saved text than the context window holds is cut off by the model.
  if (aiNumber("AI_CONTEXT_CHARS", env) > aiNumber("OLLAMA_NUM_CTX", env) * 3) {
    warnings.push({ setting: "AI_CONTEXT_CHARS", problem: "Probably larger than OLLAMA_NUM_CTX can hold; answers may miss sources." });
  }

  const slow = value("API_SLOW_MS");
  if (slow && !(Number(slow) > 0)) warnings.push({ setting: "API_SLOW_MS", problem: "Must be a positive number of milliseconds; using 10000." });

  return { errors, warnings };
}
