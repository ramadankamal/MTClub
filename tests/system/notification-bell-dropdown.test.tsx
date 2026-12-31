 // @vitest-environment jsdom
 import React from "react";
 import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
 import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
 import { NotificationBell } from "@/components/notification-bell";

 let sessionValue: any = { data: { user: { id: "u1", name: "Test" } } };
 vi.mock("next-auth/react", () => ({
   useSession: () => sessionValue,
 }));
 vi.mock("@/i18n/navigation", () => ({
   Link: ({ href, children, onClick, ...rest }: any) => <a href={href} onClick={onClick} {...rest}>{children}</a>,
   usePathname: () => "/en",
 }));
 vi.mock("next-intl", () => ({
   useTranslations: () => (key: string, vars?: Record<string, unknown>) => {
     const map: Record<string, string> = { bell: "Notifications", unread: `${vars?.count ?? 0} unread`, recent: "Recent notifications", viewAll: "View all", caughtUp: "You are all caught up.", markRead: "Mark read" };
     return map[key] ?? key;
   },
 }));
 vi.mock("@/lib/use-dismiss", () => ({ useDismiss: () => {} }));

 const notifications = [{ id: "r1", readAt: null, notification: { id: "n1", title: "First", message: "Hello", link: null, important: false, createdAt: new Date().toISOString() } }];

 describe("NotificationBell dropdown", () => {
   const EventSourceMock = vi.fn();
   let deferNextList = false;
   let releaseDeferredList: (() => void) | null = null;
   let pendingListResolve: (() => void) | null = null;

   beforeEach(() => {
     sessionValue = { data: { user: { id: "u1", name: "Test" } } };
     deferNextList = false;
     releaseDeferredList = null;
     pendingListResolve = null;
     vi.useFakeTimers({ shouldAdvanceTime: true });
     EventSourceMock.mockReset();
     vi.stubGlobal("EventSource", EventSourceMock as any);
     let unreadCount = 1;
     vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
       const u = String(url);
       const signal = (init as RequestInit | undefined)?.signal;
       const makeResponse = (body: unknown) => ({
         ok: true,
         json: async () => {
           if (signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });
           return body;
         },
       } as any);
       return new Promise((resolve, reject) => {
         if (signal?.aborted) {
           reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
           return;
         }
         const abort = () => {
           signal?.removeEventListener("abort", abort);
           reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
         };
         signal?.addEventListener("abort", abort);
         const respond = (body: unknown) => {
           signal?.removeEventListener("abort", abort);
           queueMicrotask(() => resolve(makeResponse(body)));
         };

         if (u.includes("/api/notifications?countOnly=true")) {
           respond({ unreadCount });
           return;
         }
         if (u.includes("/api/notifications?unread=true")) {
           const body = { unreadCount, notifications: [...notifications] };
           if (deferNextList) {
             deferNextList = false;
             pendingListResolve = () => respond(body);
             releaseDeferredList = () => { pendingListResolve?.(); pendingListResolve = null; };
             return;
           }
           respond(body);
           return;
         }
         if (u.includes("/api/notifications/") && (init as any)?.method === "PATCH") {
           unreadCount = 0;
           respond({ ok: true });
           return;
         }
         signal?.removeEventListener("abort", abort);
         resolve({ ok: false, json: async () => ({}) } as any);
       });
     }));
   });
   const originalVisibility = document.visibilityState;
   afterEach(() => {
     pendingListResolve = null;
     releaseDeferredList = null;
     vi.useRealTimers();
     cleanup();
     Object.defineProperty(document, "visibilityState", { value: originalVisibility, configurable: true });
     vi.unstubAllGlobals();
   });

   it("loads count on mount, no EventSource/polling, loads list on open, mark-read refreshes, and focus refresh is throttled/cleaned up", async () => {
     const { container, unmount } = render(<NotificationBell />);

     await waitFor(() => expect(screen.getByLabelText("Notifications, 1 unread")).toBeTruthy());
     expect(global.fetch).toHaveBeenCalledWith("/api/notifications?countOnly=true", expect.objectContaining({ cache: "no-store" }));
     expect(EventSourceMock).not.toHaveBeenCalled();
     const callsAfterMount = (global.fetch as any).mock.calls.length;
     await vi.advanceTimersByTimeAsync(35_000);
     expect((global.fetch as any).mock.calls.length).toBe(callsAfterMount);

     fireEvent.click(screen.getByLabelText("Notifications, 1 unread"));
     await waitFor(() => expect(screen.getByText("First")).toBeTruthy());
     expect(global.fetch).toHaveBeenCalledWith("/api/notifications?unread=true", expect.objectContaining({ cache: "no-store" }));
     expect(screen.getByRole("region", { name: "Recent notifications" })).toBeTruthy();
     expect(screen.getByText("View all")).toBeTruthy();
     const pop = container.querySelector(".notification-popover") as HTMLElement;
     expect(pop.style.insetInlineEnd).toBe("auto");
     expect(pop.style.insetInlineStart).toContain("px");

     fireEvent.click(screen.getByRole("button", { name: "Mark read: First" }));
     await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/notifications/n1", expect.objectContaining({ method: "PATCH" })));
     await waitFor(() => expect(screen.getByLabelText("Notifications")).toBeTruthy());
     expect(screen.queryByLabelText("Notifications, 0 unread")).toBeNull();
     expect(container.querySelector(".notification-count")).toBeNull();

     const listCallsBeforeFocus = (global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes("/api/notifications?unread=true")).length;
     // Mark-read refresh just happened; advance past the 3s fetch throttle so focus refresh can run.
     await vi.advanceTimersByTimeAsync(3100);
     Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
     window.dispatchEvent(new Event("focus"));
     await vi.advanceTimersByTimeAsync(450);
     await waitFor(() => {
       const listCalls = (global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes("/api/notifications?unread=true")).length;
       expect(listCalls).toBe(listCallsBeforeFocus + 1);
     });
     window.dispatchEvent(new Event("focus"));
     await vi.advanceTimersByTimeAsync(450);
     const listCallsAfterThrottle = (global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes("/api/notifications?unread=true")).length;
     expect(listCallsAfterThrottle).toBe(listCallsBeforeFocus + 1);

     unmount();
     const callsAtUnmount = (global.fetch as any).mock.calls.length;
     window.dispatchEvent(new Event("focus"));
     await vi.advanceTimersByTimeAsync(1000);
     expect((global.fetch as any).mock.calls.length).toBe(callsAtUnmount);
   });

   it("keeps in-flight list request when session object identity changes for same user", async () => {
     const { rerender } = render(<NotificationBell />);

     await waitFor(() => expect(screen.getByLabelText("Notifications, 1 unread")).toBeTruthy());
     const countCallsAfterMount = (global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes("countOnly=true")).length;

     deferNextList = true;
     fireEvent.click(screen.getByLabelText("Notifications, 1 unread"));

     await waitFor(() => expect((global.fetch as any).mock.calls.some((c: any[]) => String(c[0]).includes("/api/notifications?unread=true"))).toBe(true));
     expect(releaseDeferredList).toBeTypeOf("function");

     // Simulate next-auth returning a new session object reference for the same authenticated user.
     sessionValue = { data: { user: { id: "u1", name: "Test" } } };
     rerender(<NotificationBell />);

     // Same user identity must not trigger an extra mount-count refresh or abort the active list request.
     expect((global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).includes("countOnly=true")).length).toBe(countCallsAfterMount);

     releaseDeferredList?.();
     releaseDeferredList = null;

     await waitFor(() => expect(screen.getByText("First")).toBeTruthy());
     expect(screen.getByRole("region", { name: "Recent notifications" })).toBeTruthy();
     expect(global.fetch).toHaveBeenCalledWith("/api/notifications?unread=true", expect.objectContaining({ cache: "no-store" }));
   });
 });
