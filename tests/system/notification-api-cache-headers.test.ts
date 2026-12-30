import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  countUnreadForUser: vi.fn(),
  insertNotificationRecipients: vi.fn(),
  dispatchPushNotification: vi.fn(),
  writeAuditLog: vi.fn(),
  isNotificationType: vi.fn(() => true),
  isClubCommitteeId: vi.fn(() => true),
  prisma: {
    notification: { findMany: vi.fn(), create: vi.fn() },
    notificationRecipient: { findMany: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
    notificationPreference: { findMany: vi.fn(), upsert: vi.fn() },
  },
}));

vi.mock("@/lib/api-error-handler", () => ({ withApiErrorHandling: (fn: unknown) => fn }));
vi.mock("@/lib/auth-guards", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/notification-delivery", () => ({
  countUnreadForUser: mocks.countUnreadForUser,
  dispatchPushNotification: mocks.dispatchPushNotification,
  insertNotificationRecipients: mocks.insertNotificationRecipients,
  isNotificationType: mocks.isNotificationType,
}));
vi.mock("@/lib/audit", () => ({ writeAuditLog: mocks.writeAuditLog }));
vi.mock("@/lib/committees", () => ({ isClubCommitteeId: mocks.isClubCommitteeId }));
vi.mock("@/lib/schemas", () => ({
  notificationSchema: { safeParse: vi.fn(() => ({ success: true, data: { type: "ANNOUNCEMENT", title: "T", message: "M", link: null, important: false, audienceMode: "ALL_ACTIVE" } })) },
  notificationPreferenceSchema: { safeParse: vi.fn((v: unknown) => ({ success: true, data: v })) },
}));

import { GET as listGET, POST as createPOST } from "@/app/api/notifications/route";
import { PATCH as markPATCH } from "@/app/api/notifications/[id]/route";
import { POST as readAllPOST } from "@/app/api/notifications/read-all/route";
import { GET as prefsGET, PATCH as prefsPATCH } from "@/app/api/notifications/preferences/route";

const NO_STORE = "private, no-store";

describe("notification JSON API cache headers (Phase 7)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isNotificationType.mockReturnValue(true);
    mocks.isClubCommitteeId.mockReturnValue(true);
  });

  it("GET /api/notifications returns private,no-store for auth failure and countOnly success", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ error: "Authentication required.", status: 401 });
    const unauth = await (listGET as any)(new Request("http://localhost/api/notifications?countOnly=true"));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe(NO_STORE);

    mocks.requirePermission.mockResolvedValueOnce({ user: { id: "u1" } });
    mocks.countUnreadForUser.mockResolvedValueOnce(2);
    const ok = await (listGET as any)(new Request("http://localhost/api/notifications?countOnly=true"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe(NO_STORE);
    await expect(ok.json()).resolves.toMatchObject({ unreadCount: 2 });
  });

  it("GET /api/notifications list success is scoped and private,no-store", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ user: { id: "u1" } });
    mocks.prisma.notificationPreference.findMany.mockResolvedValueOnce([]);
    mocks.prisma.notificationRecipient.findMany.mockResolvedValueOnce([
      { readAt: null, notification: { id: "n1", type: "ANNOUNCEMENT", title: "Hi", message: "M", link: null, important: false, createdAt: new Date("2026-01-01T00:00:00Z") } },
    ]);
    mocks.countUnreadForUser.mockResolvedValueOnce(1);
    const res = await (listGET as any)(new Request("http://localhost/api/notifications?unread=true"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(NO_STORE);
    expect(mocks.prisma.notificationRecipient.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", deliveredAt: { not: null }, readAt: null } }));
    const body = await res.json();
    expect(body.unreadCount).toBe(1);
    expect(body.notifications?.[0]?.notification?.title).toBe("Hi");
  });

  it("POST /api/notifications returns private,no-store for validation failure and forbidden audience", async () => {
    const { notificationSchema } = await import("@/lib/schemas");
    mocks.requirePermission.mockResolvedValueOnce({ user: { id: "admin1" } });
    (notificationSchema.safeParse as any).mockReturnValueOnce({ success: false, error: { flatten: () => ({}) } });
    const bad = await (createPOST as any)(new Request("http://localhost/api/notifications", { method: "POST", body: JSON.stringify({}) }));
    expect(bad.status).toBe(400);
    expect(bad.headers.get("cache-control")).toBe(NO_STORE);

    mocks.requirePermission.mockResolvedValueOnce({ user: { id: "admin1" } });
    (notificationSchema.safeParse as any).mockReturnValueOnce({ success: true, data: { type: "ANNOUNCEMENT", title: "T", message: "M", link: null, important: false, audienceMode: "PERMISSION", audiencePermissionKey: "events.manage" } });
    mocks.requirePermission.mockResolvedValueOnce({ error: "Permission denied.", status: 403 }); // notifications.send.anyAudience
    const forbidden = await (createPOST as any)(new Request("http://localhost/api/notifications", { method: "POST", body: JSON.stringify({}) }));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("cache-control")).toBe(NO_STORE);
  });

  it("PATCH /api/notifications/[id] returns private,no-store for invalid action, not found, and success", async () => {
    mocks.requirePermission.mockResolvedValue({ user: { id: "u1" } });
    const bad = await (markPATCH as any)(new Request("http://localhost/api/notifications/n1", { method: "PATCH", body: JSON.stringify({ action: "nope" }) }), { params: Promise.resolve({ id: "n1" }) });
    expect(bad.status).toBe(400);
    expect(bad.headers.get("cache-control")).toBe(NO_STORE);

    mocks.prisma.notificationRecipient.updateMany.mockResolvedValueOnce({ count: 0 });
    const missing = await (markPATCH as any)(new Request("http://localhost/api/notifications/n1", { method: "PATCH", body: JSON.stringify({ action: "read" }) }), { params: Promise.resolve({ id: "n1" }) });
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe(NO_STORE);

    mocks.prisma.notificationRecipient.updateMany.mockResolvedValueOnce({ count: 1 });
    const ok = await (markPATCH as any)(new Request("http://localhost/api/notifications/n1", { method: "PATCH", body: JSON.stringify({ action: "read" }) }), { params: Promise.resolve({ id: "n1" }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe(NO_STORE);
    expect(mocks.prisma.notificationRecipient.updateMany).toHaveBeenLastCalledWith({ where: { notificationId: "n1", userId: "u1", deliveredAt: { not: null } }, data: { readAt: expect.any(Date) } });
  });

  it("POST /api/notifications/read-all returns private,no-store for auth failure and success", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ error: "Authentication required.", status: 401 });
    const unauth = await (readAllPOST as any)();
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe(NO_STORE);

    mocks.requirePermission.mockResolvedValueOnce({ user: { id: "u1" } });
    mocks.prisma.notificationRecipient.updateMany.mockResolvedValueOnce({ count: 3 });
    const ok = await (readAllPOST as any)();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe(NO_STORE);
    expect(mocks.prisma.notificationRecipient.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", readAt: null, deliveredAt: { not: null } }, data: { readAt: expect.any(Date) } });
  });

  it("preferences GET/PATCH return private,no-store for auth failure and success/validation", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ error: "Forbidden", status: 403 });
    const forbidden = await (prefsGET as any)();
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("cache-control")).toBe(NO_STORE);

    mocks.requirePermission.mockResolvedValue({ user: { id: "u1" } });
    mocks.prisma.notificationPreference.findMany.mockResolvedValueOnce([]);
    const ok = await (prefsGET as any)();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe(NO_STORE);

    const { notificationPreferenceSchema } = await import("@/lib/schemas");
    (notificationPreferenceSchema.safeParse as any).mockReturnValueOnce({ success: false, error: { flatten: () => ({}) } });
    const bad = await (prefsPATCH as any)(new Request("http://localhost/api/notifications/preferences", { method: "PATCH", body: JSON.stringify({}) }));
    expect(bad.status).toBe(400);
    expect(bad.headers.get("cache-control")).toBe(NO_STORE);

    (notificationPreferenceSchema.safeParse as any).mockReturnValueOnce({ success: true, data: { type: "ANNOUNCEMENT", inApp: true, push: false } });
    mocks.prisma.notificationPreference.upsert.mockResolvedValueOnce({});
    const saved = await (prefsPATCH as any)(new Request("http://localhost/api/notifications/preferences", { method: "PATCH", body: JSON.stringify({ type: "ANNOUNCEMENT", inApp: true, push: false }) }));
    expect(saved.status).toBe(200);
    expect(saved.headers.get("cache-control")).toBe(NO_STORE);
    expect(mocks.prisma.notificationPreference.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_type: { userId: "u1", type: "ANNOUNCEMENT" } } }));
  });
});
