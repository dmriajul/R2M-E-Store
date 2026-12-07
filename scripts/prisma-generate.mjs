#!/usr/bin/env node
/**
 * Build-time Prisma Client generation with a fail-closed deployment guard.
 *
 * `npm run build` runs this before `next build`.
 *
 * - **Deployment builds** (Vercel sets `VERCEL=1`; CI systems set `CI`; or
 *   `PRISMA_GENERATE_STRICT=1`): `prisma generate` must succeed **and** the
 *   generated client must have been generated from the current
 *   `prisma/schema.prisma`. Otherwise the build fails, so a deployment can never
 *   ship a stale client that silently lacks newer models (e.g. `SystemAlert`).
 * - **Local/offline builds**: keep the long-standing tolerance — if the Prisma
 *   engines cannot be downloaded, print the existing "skipped" notice (plus a
 *   warning when the client is out of date) and continue, so `next build` still
 *   type-checks and compiles without network access.
 *
 * Uses only Node built-ins and the project's existing `prisma` CLI.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * True for deployment/CI builds, where a stale client must fail the build.
 * @param {Record<string, string | undefined>} [env]
 */
export function isStrictEnvironment(env = process.env) {
  return (
    env.VERCEL === "1" ||
    /^(1|true)$/i.test(String(env.CI ?? "").trim()) ||
    env.PRISMA_GENERATE_STRICT === "1"
  );
}

/**
 * Prisma rewrites comments when it copies the schema into the generated client,
 * so compare with comments removed and whitespace collapsed.
 */
export function normalizeSchema(source) {
  return String(source)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Did the generated client come from exactly this schema? */
export function generatedClientMatchesSchema(schemaSource, generatedSchemaSource) {
  if (typeof generatedSchemaSource !== "string" || generatedSchemaSource.length === 0) return false;
  return normalizeSchema(schemaSource) === normalizeSchema(generatedSchemaSource);
}

/**
 * Pure decision used by the CLI below (and the tests).
 * @returns {{ ok: boolean, level: "info" | "warn" | "error", message: string }}
 */
export function decide({ strict, generated, matches }) {
  if (generated && matches) {
    return { ok: true, level: "info", message: "[build] Prisma Client generated from the current schema." };
  }
  if (strict) {
    return {
      ok: false,
      level: "error",
      message: generated
        ? "[build] Prisma Client does not match prisma/schema.prisma after generation — refusing to deploy a stale client."
        : "[build] prisma generate failed in a deployment build — refusing to deploy a stale Prisma Client.",
    };
  }
  return {
    ok: true,
    level: "warn",
    message: generated
      ? "[build] warning: generated Prisma Client does not match prisma/schema.prisma."
      : matches
        ? "[build] prisma generate skipped (engines unavailable)"
        : "[build] prisma generate skipped (engines unavailable) — the local Prisma Client is out of date; database features added since the last generation will not work until `npx prisma generate` succeeds.",
  };
}

function readIfExists(file) {
  try {
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}

function runPrismaGenerate(root) {
  try {
    const require = createRequire(path.join(root, "package.json"));
    const manifestPath = require.resolve("prisma/package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.prisma;
    if (!bin) return false;
    const result = spawnSync(process.execPath, [path.join(path.dirname(manifestPath), bin), "generate"], {
      cwd: root,
      stdio: "inherit",
      env: process.env,
    });
    return result.status === 0;
  } catch {
    return false;
  }
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const strict = isStrictEnvironment();
  const generated = runPrismaGenerate(root);
  const schema = readIfExists(path.join(root, "prisma", "schema.prisma")) ?? "";
  const generatedSchema = readIfExists(path.join(root, "node_modules", ".prisma", "client", "schema.prisma"));
  const verdict = decide({ strict, generated, matches: generatedClientMatchesSchema(schema, generatedSchema) });

  // The project's lint rules allow only console.warn/console.error.
  if (verdict.level === "error") console.error(verdict.message);
  else console.warn(verdict.message);
  process.exit(verdict.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
