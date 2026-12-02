/**
 * Record ids that are byte-format-compatible with Prisma's `@default(cuid())`.
 *
 * The recipe below was read directly out of `@prisma/client/runtime/client.js`
 * (Prisma 6.19.3) — the default registry maps `cuid()` to `generate([1])`,
 * i.e. **cuid v1**:
 *
 *   "c" + Date.now().toString(36)
 *       + pad4(counter.toString(36))
 *       + fingerprint            // 2-char pid digest + 2-char hostname digest
 *       + pad4(random) + pad4(random)
 *
 * Prisma's own validator for these ids is `/^c[a-z0-9]{20,32}$/` (`isCuid`).
 * The fingerprint differs per process/host, so ids minted here are
 * indistinguishable from ids Prisma generates on any other instance.
 *
 * Used by the registration API's generic duplicate response so a fabricated
 * id cannot be told apart from a real row id (review finding F1), and by the
 * isolated test database so unit tests see the same id shape as production.
 */
import { hostname } from "node:os";

const BASE36_BLOCK = 36 ** 4; // Prisma's counter/random domain (4 base36 chars)

function pad(value: string, length: number): string {
  // Same as Prisma's Xe(): left-pad with zeros, keep the last `length` chars.
  const padded = "000000000" + value;
  return padded.slice(padded.length - length);
}

/** Prisma's cuid v1 fingerprint: pid digest + hostname digest (2 chars each). */
const FINGERPRINT = (() => {
  const pid = pad(process.pid.toString(36), 2);
  const host = hostname();
  const digest = pad(
    host.split("").reduce((sum, char) => sum + char.charCodeAt(0), host.length + 36).toString(36),
    2,
  );
  return pid + digest;
})();

let counter = Math.floor(Math.random() * BASE36_BLOCK);

/** A fresh cuid-v1-format id, structurally identical to Prisma's output. */
export function newRecordId(): string {
  counter = (counter + 1) % BASE36_BLOCK;
  const block = () => pad(Math.floor(Math.random() * BASE36_BLOCK).toString(36), 4);
  return `c${Date.now().toString(36)}${pad(counter.toString(36), 4)}${FINGERPRINT}${block()}${block()}`;
}

/** Prisma's `isCuid()` — the exact validator it applies to `cuid()` ids. */
export const RECORD_ID_REGEX = /^c[a-z0-9]{20,32}$/;
