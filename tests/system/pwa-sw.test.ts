import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("service worker safety", () => {
  const sw = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");

  it("keeps push handlers", () => {
    expect(sw).toContain('addEventListener("push"');
    expect(sw).toContain('addEventListener("notificationclick"');
    expect(sw).toContain("showNotification");
  });

  it("never handles private/api/admin/auth routes and does not cache navigations", () => {
    expect(sw).toContain('startsWith("/api/")');
    expect(sw).toContain('startsWith("/admin")');
    expect(sw).toContain("isAuth");
    expect(sw).toContain('request.mode === "navigate"');
    expect(sw).toContain('cache: "no-store"');
    // navigation branch returns offline fallback only; no response caching
    expect(sw).toMatch(/if \(request\.mode === "navigate"\) \{[\s\S]*?cache: "no-store"[\s\S]*?return;\s*\}/);
    expect(sw).not.toMatch(/mode === "navigate"[\s\S]*?cache\.put\(/);
  });

  it("cleans old caches on activate and versions cache", () => {
    expect(sw).toContain("caches.keys()");
    expect(sw).toContain("caches.delete");
    expect(sw).toContain("mt-club-offline-v2");
  });
});
