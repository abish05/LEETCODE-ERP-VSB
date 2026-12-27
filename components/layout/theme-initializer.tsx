"use client";

import { useEffect } from "react";

/**
 * Syncs the saved theme preference onto `<html>` on mount without rendering
 * any `<script>` element inside React 19 components.
 */
export function ThemeInitializer() {
  useEffect(() => {
    try {
      const saved = localStorage.getItem("leettrack-theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const shouldUseDark = saved === "dark" || (!saved && prefersDark);
      document.documentElement.classList.toggle("dark", shouldUseDark);
    } catch {
      // Ignore storage/matchMedia access errors.
    }
  }, []);

  return null;
}
