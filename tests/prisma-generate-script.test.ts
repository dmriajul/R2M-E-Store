/**
 * Build-time Prisma Client guard (scripts/prisma-generate.mjs).
 *
 * Pure-function tests only: invoking the CLI would run a real `prisma generate`
 * (network + writes into node_modules), which a unit test must not do.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  decide,
  generatedClientMatchesSchema,
  isStrictEnvironment,
  normalizeSchema,
} from "../scripts/prisma-generate.mjs";

const root = path.resolve(import.meta.dirname, "..");

test("strict mode: Vercel, CI and the explicit override are strict; local builds are not", () => {
  assert.equal(isStrictEnvironment({ VERCEL: "1" }), true);
  assert.equal(isStrictEnvironment({ CI: "1" }), true);
  assert.equal(isStrictEnvironment({ CI: "true" }), true);
  assert.equal(isStrictEnvironment({ CI: " TRUE " }), true);
  assert.equal(isStrictEnvironment({ PRISMA_GENERATE_STRICT: "1" }), true);
  assert.equal(isStrictEnvironment({}), false);
  assert.equal(isStrictEnvironment({ VERCEL: "0", CI: "false", PRISMA_GENERATE_STRICT: "0" }), false);
  assert.equal(isStrictEnvironment({ CI: "" }), false);
});

test("schema comparison ignores comments/whitespace but detects any model change", () => {
  const schema = [
    "/// Doc comment",
    "model SystemAlert {",
    "  id    String @id // trailing",
    "  count Int    @default(1)",
    "}",
  ].join("\n");
  const prismaCopy = "model SystemAlert {\n id String @id\n count Int @default(1)\n}\n";
  assert.equal(normalizeSchema(schema), normalizeSchema(prismaCopy));
  assert.equal(generatedClientMatchesSchema(schema, prismaCopy), true);

  // A client generated before the SystemAlert model is stale.
  assert.equal(generatedClientMatchesSchema(schema, "model Order {\n id String @id\n}\n"), false);
  // A changed field is stale too.
  assert.equal(generatedClientMatchesSchema(schema, prismaCopy.replace("@default(1)", "@default(0)")), false);
  // No generated client at all (missing file / unreadable).
  assert.equal(generatedClientMatchesSchema(schema, null), false);
  assert.equal(generatedClientMatchesSchema(schema, ""), false);
});

test("deployment builds fail closed when generation fails or the client is stale", () => {
  const failed = decide({ strict: true, generated: false, matches: false });
  assert.equal(failed.ok, false);
  assert.equal(failed.level, "error");
  assert.match(failed.message, /refusing to deploy/);

  // Generation "failed" but an old matching client exists: still refuse (cannot prove engines are present).
  assert.equal(decide({ strict: true, generated: false, matches: true }).ok, false);

  const stale = decide({ strict: true, generated: true, matches: false });
  assert.equal(stale.ok, false);
  assert.match(stale.message, /does not match/);

  assert.deepEqual(decide({ strict: true, generated: true, matches: true }).ok, true);
});

test("local builds keep the offline tolerance, with a warning when the client is stale", () => {
  const skipped = decide({ strict: false, generated: false, matches: true });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.message, "[build] prisma generate skipped (engines unavailable)");

  const staleSkipped = decide({ strict: false, generated: false, matches: false });
  assert.equal(staleSkipped.ok, true);
  assert.equal(staleSkipped.level, "warn");
  assert.match(staleSkipped.message, /out of date/);

  assert.equal(decide({ strict: false, generated: true, matches: true }).ok, true);
  assert.equal(decide({ strict: false, generated: true, matches: false }).ok, true);
});

test("npm run build runs the guard before next build (Vercel's buildCommand)", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts.build, "node scripts/prisma-generate.mjs && next build");
  const vercel = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")) as { buildCommand?: string };
  assert.equal(vercel.buildCommand, "npm run build");
});
