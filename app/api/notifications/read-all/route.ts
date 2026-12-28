import { withApiErrorHandling } from "@/lib/api-error-handler";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth-guards";

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" } as const;
const jsonPrivate = <T>(body: T, init?: ResponseInit): NextResponse<T> =>
  NextResponse.json(body, { ...init, headers: { ...PRIVATE_NO_STORE, ...(init?.headers ?? {}) } });

async function POSTInternal() {
  const access = await requirePermission("notifications.manage.own");
  if ("error" in access) return jsonPrivate({ error: access.error }, { status: access.status });
  await prisma.notificationRecipient.updateMany({
    where: { userId: access.user.id, readAt: null, deliveredAt: { not: null } },
    data: { readAt: new Date() },
  });
  return jsonPrivate({ ok: true });
}

export const POST = withApiErrorHandling(POSTInternal, "/api/notifications/read-all");
