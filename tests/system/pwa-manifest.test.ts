import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("PWA manifest contract", () => {
  const manifestPath = path.resolve(process.cwd(), "public/manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  it("has required installability fields", () => {
    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("MT Club");
    expect(manifest.short_name).toBe("MT Club");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toMatch(/^#239ba5$/i);
    expect(manifest.background_color).toMatch(/^#f6f5f2$/i);
  });

  it("references existing icon files with valid purposes/sizes", () => {
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    const purposes = manifest.icons.map((i: { purpose: string }) => i.purpose);
    expect(purposes).toContain("any");
    expect(purposes).toContain("maskable");
    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      expect(fs.existsSync(path.resolve(process.cwd(), "public", icon.src.replace(/^\//, "")))).toBe(true);
      expect(icon.sizes).toMatch(/^\d+x\d+$/);
    }
  });
});
