"use client";

import { Link, usePathname } from "@/i18n/navigation";
import { Bell } from "lucide-react";
import { useSession } from "next-auth/react";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useDismiss } from "@/lib/use-dismiss";

type InboxItem = {
  id: string;
  readAt: string | null;
  notification: { id: string; title: string; message: string; link: string | null; important: boolean; createdAt: string };
};

export function NotificationBell() {
  const t = useTranslations("site.notifications");
  const { data: session } = useSession();
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef<AbortController | null>(null);
  const lastFetchAtRef = useRef(0);
  const close = useCallback(() => setOpen(false), []);
  useDismiss({ enabled: open, onDismiss: close, refs: [wrapRef] });

  const updatePopoverPosition = useCallback(() => {
    const wrap = wrapRef.current;
    const pop = popRef.current;
    if (!wrap || !pop) return;
    const wrapRect = wrap.getBoundingClientRect();
    const popWidth = pop.offsetWidth;
    const vw = window.innerWidth;
    const pad = 8;
    const isRtl = getComputedStyle(wrap).direction === "rtl";
    let left = isRtl ? wrapRect.left : wrapRect.right - popWidth;
    const maxLeft = vw - pad - popWidth;
    if (left < pad) left = pad;
    if (left > maxLeft) left = Math.max(pad, maxLeft);
    pop.style.insetInlineStart = `${left - wrapRect.left}px`;
    pop.style.insetInlineEnd = "auto";
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePopoverPosition();
    window.addEventListener("resize", updatePopoverPosition);
    window.addEventListener("scroll", updatePopoverPosition, true);
    return () => {
      window.removeEventListener("resize", updatePopoverPosition);
      window.removeEventListener("scroll", updatePopoverPosition, true);
    };
  }, [open, updatePopoverPosition, items.length]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      inFlightRef.current?.abort();
    };
  }, []);

  const refresh = useCallback(async (options?: { force?: boolean; mode?: "count" | "list" }) => {
    if (!session?.user) return;
    const mode = options?.mode ?? "list";
    const now = Date.now();
    if (!options?.force && now - lastFetchAtRef.current < 3000) return;
    inFlightRef.current?.abort();
    const controller = new AbortController();
    inFlightRef.current = controller;
    lastFetchAtRef.current = now;
    try {
      const endpoint = mode === "count"
        ? "/api/notifications?countOnly=true"
        : "/api/notifications?unread=true";
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (!response.ok || !mountedRef.current) return;
      const result = await response.json();
      if (controller.signal.aborted || !mountedRef.current) return;
      if (typeof result?.unreadCount === "number") setUnreadCount(result.unreadCount);
      if (mode === "list" && Array.isArray(result?.notifications)) setItems(result.notifications.slice(0, 5));
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "AbortError") return;
      // Silent: next user action or focus refresh can retry.
    } finally {
      if (inFlightRef.current === controller) inFlightRef.current = null;
    }
  }, [session?.user]);

  useEffect(() => {
    if (!session?.user) return;
    void refresh({ force: true, mode: "count" });
  }, [session?.user, refresh]);

  useEffect(() => {
    if (!session?.user) return;
    let focusTimer: number | undefined;
    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        void refresh({ mode: open ? "list" : "count" });
      }, 400);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [session?.user, refresh, open]);

  async function markRead(id: string) {
    if (!session?.user) return;
    const response = await fetch(`/api/notifications/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read" }),
    });
    if (response.ok) await refresh({ force: true, mode: "list" });
  }

  if (!session?.user) return null;
  return (
    <div className="notification-bell-wrap" ref={wrapRef}>
      <button className="notification-button" type="button" aria-label={`${t("bell")}${unreadCount ? `, ${t("unread", { count: unreadCount })}` : ""}`} aria-expanded={open} onClick={() => { const willOpen = !open; setOpen(willOpen); if (willOpen) void refresh({ force: true, mode: "list" }); }}>
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && <div ref={popRef} className="notification-popover" role="region" aria-label={t("recent")}>
        <div className="notification-popover-heading"><strong>{t("bell")}</strong><Link href="/notifications" onClick={() => setOpen(false)}>{t("viewAll")}</Link></div>
        {items.length ? items.map((item) => (
          <div className="notification-preview" key={item.id}>
            <div><strong>{item.notification.important && <span aria-label="Important">★ </span>}{item.notification.title}</strong><p>{item.notification.message}</p></div>
            <button type="button" aria-label={`${t("markRead")}: ${item.notification.title}`} onClick={() => void markRead(item.notification.id)}>{t("markRead")}</button>
          </div>
        )) : <p className="empty-note">{t("caughtUp")}</p>}
      </div>}
    </div>
  );
}
