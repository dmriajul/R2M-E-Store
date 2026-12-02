import { after } from "next/server";

/**
 * Runs `task` after the response is sent when called inside a Next.js request
 * scope (the production path). Direct route invocation — the unit-test
 * harness — has no request scope, so `after()` throws; there we fall back to a
 * detached async run so the task still executes (and its own logging still
 * applies) instead of failing the request. Delivery never changes the HTTP
 * response either way.
 */
export function deferAfter(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task().catch(() => {
      /* tasks log their own failures; nothing to surface here */
    });
  }
}
