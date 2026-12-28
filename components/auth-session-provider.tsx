"use client";

import { SessionProvider } from "next-auth/react";

export function AuthSessionProvider({ children }: { children: React.ReactNode }) {
  // Session validity is enforced server-side on protected pages/APIs (DB-backed checks).
  // Disabling focus refetch avoids redundant /api/auth/session invocations on every tab focus.
  return <SessionProvider refetchOnWindowFocus={false} refetchInterval={0}>{children}</SessionProvider>;
}
