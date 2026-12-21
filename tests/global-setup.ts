import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

/**
 * Builds a fresh test database (prisma/test.db) from the migrations, as a production install does,
 * so a schema change without a migration makes the tests fail.
 */
export default function setup() {
  const dbFile = path.resolve(__dirname, "..", "prisma", "test.db");
  rmSync(dbFile, { force: true });
  rmSync(`${dbFile}-journal`, { force: true });
  execSync("npx prisma migrate deploy", {
    cwd: path.resolve(__dirname, ".."),
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
  });

  return () => {
    rmSync(dbFile, { force: true });
    rmSync(`${dbFile}-journal`, { force: true });
  };
}
