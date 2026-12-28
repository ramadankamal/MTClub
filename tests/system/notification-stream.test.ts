import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  isAccountLinkingComplete: vi.fn(),
  countUnreadForUser: vi.fn(),
}));

vi.mock("@/lib/api-error-handler", () => ({ withApiErrorHandling: (fn: unknown) => fn }));
vi.mock("@/lib/auth-guards", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isAccountLinkingComplete: mocks.isAccountLinkingComplete,
}));
vi.mock("@/lib/notification-delivery", () => ({ countUnreadForUser: mocks.countUnreadForUser }));

import { GET } from "@/app/api/notifications/stream/route";

describe("notifications stream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for unauthenticated or inactive users", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await (GET as any)(new Request("http://localhost/api/notifications/stream"));
    expect(res.status).toBe(401);
  });

  it("returns 403 when account linking is incomplete", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", isActive: true, mustChangePassword: false });
    mocks.isAccountLinkingComplete.mockReturnValue(false);
    const res = await (GET as any)(new Request("http://localhost/api/notifications/stream"));
    expect(res.status).toBe(403);
  });

  it("returns an event-stream response with unread count payload", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", isActive: true, mustChangePassword: false });
    mocks.isAccountLinkingComplete.mockReturnValue(true);
    mocks.countUnreadForUser.mockResolvedValue(3);

    const res = await (GET as any)(new Request("http://localhost/api/notifications/stream"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const reader = res.body?.getReader();
    expect(reader).toBeTruthy();
    const { value } = await reader!.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("event: refresh");
    expect(text).toContain('data: {"unreadCount":3}');
    await reader!.cancel();
  });

  it("emits a safe fallback payload when unread count lookup fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", isActive: true, mustChangePassword: false });
    mocks.isAccountLinkingComplete.mockReturnValue(true);
    mocks.countUnreadForUser.mockRejectedValue(new Error("db down"));

    const res = await (GET as any)(new Request("http://localhost/api/notifications/stream"));
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("event: refresh");
    expect(text).toContain("data: {}");
    await reader.cancel();
    errSpy.mockRestore();
  });

  it("handles GET requests without a body (no request parsing)", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "u1", isActive: true, mustChangePassword: false });
    mocks.isAccountLinkingComplete.mockReturnValue(true);
    mocks.countUnreadForUser.mockResolvedValue(0);
    const res = await (GET as any)(); // no request arg
    expect(res.status).toBe(200);
  });
});
