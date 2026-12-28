"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice() {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
}

export function PwaInstallButton() {
  const language = useLocale() as "en" | "ar";
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncInstalled = () => {
      const standalone = isStandalone();
      setInstalled(standalone);
      if (standalone) {
        deferredPromptRef.current = null;
        setMessage("");
      }
    };

    syncInstalled();

    const onBeforeInstallPrompt = (event: Event) => {
      // Chromium pattern: prevent automatic consumption, store event, and
      // trigger the native prompt later from an explicit user click.
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      if (!isStandalone()) setMessage("");
    };

    const onInstalled = () => {
      deferredPromptRef.current = null;
      setInstalled(true);
      setMessage("");
    };

    const displayMode = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => syncInstalled();

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    displayMode.addEventListener?.("change", onDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      displayMode.removeEventListener?.("change", onDisplayModeChange);
    };
  }, []);

  const label = language === "ar" ? "تثبيت التطبيق" : "Install App";

  const unavailableMessage = useMemo(() => {
    if (language === "ar") {
      if (isIosDevice()) return "على iPhone/iPad: اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية». Safari لا يدعم نافذة التثبيت التلقائية.";
      return "التثبيت غير متاح حالياً. قد يكون التطبيق مثبتاً بالفعل، أو أن المتصفح لا يدعم التثبيت، أو أن شروط PWA غير مكتملة.";
    }
    if (isIosDevice()) return "On iPhone/iPad: tap Share, then “Add to Home Screen”. Safari does not support the automatic install prompt.";
    return "Installation isn’t available right now. The app may already be installed, this browser may not support installation, or PWA install criteria aren’t met.";
  }, [language]);

  const onClick = useCallback(async () => {
    if (installed || isStandalone()) {
      setInstalled(true);
      setMessage("");
      return;
    }

    const deferredPrompt = deferredPromptRef.current;
    if (!deferredPrompt) {
      setMessage(unavailableMessage);
      return;
    }

    setMessage("");
    try {
      // Must be invoked directly from the user-click handler.
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      // The deferred prompt cannot be reused after consumption.
      deferredPromptRef.current = null;
      if (choice.outcome === "accepted") {
        setInstalled(true);
      }
      // dismissed: keep button visible; a future beforeinstallprompt may fire again.
    } catch {
      deferredPromptRef.current = null;
      setMessage(unavailableMessage);
    }
  }, [installed, unavailableMessage]);

  if (installed) return null;

  return (
    <div className="pwa-install">
      <button
        type="button"
        className="button button-secondary pwa-install-button"
        onClick={() => void onClick()}
        aria-label={label}
        title={label}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <path d="M12 3v12" />
          <path d="M7 11l5 5 5-5" />
          <path d="M5 19h14" />
        </svg>
        <span className="pwa-install-label">{label}</span>
      </button>
      {message ? <p className="pwa-install-message" role="status" aria-live="polite">{message}</p> : null}
    </div>
  );
}

