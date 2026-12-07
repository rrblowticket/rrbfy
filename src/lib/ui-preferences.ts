"use client";

import { useSyncExternalStore } from "react";

export type ThemeMode = "dark" | "navy" | "light";
export type AccentColor = "blue" | "emerald" | "violet" | "amber" | "rose" | "cyan";

export type UiPreferences = {
  valuesHidden: boolean;
  theme: ThemeMode;
  accent: AccentColor;
};

const LS_HIDE_VALUES = "rrbfy:hide-values";
const LS_THEME = "rrbfy:theme";
const LS_ACCENT = "rrbfy:accent";

const VALID_THEMES: ThemeMode[] = ["dark", "navy", "light"];
const VALID_ACCENTS: AccentColor[] = ["blue", "emerald", "violet", "amber", "rose", "cyan"];

const SERVER_SNAPSHOT: UiPreferences = {
  valuesHidden: false,
  theme: "dark",
  accent: "blue",
};

let clientSnapshot: UiPreferences | null = null;
const listeners = new Set<() => void>();
let storageListenerAttached = false;

function readFromStorage(): UiPreferences {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const valuesHidden = localStorage.getItem(LS_HIDE_VALUES) === "true";
    const rawTheme = localStorage.getItem(LS_THEME) as ThemeMode | null;
    const rawAccent = localStorage.getItem(LS_ACCENT) as AccentColor | null;
    return {
      valuesHidden,
      theme: rawTheme && VALID_THEMES.includes(rawTheme) ? rawTheme : "dark",
      accent: rawAccent && VALID_ACCENTS.includes(rawAccent) ? rawAccent : "blue",
    };
  } catch {
    return { ...SERVER_SNAPSHOT };
  }
}

function getSnapshot(): UiPreferences {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (!clientSnapshot) {
    clientSnapshot = readFromStorage();
  }
  return clientSnapshot;
}

function getServerSnapshot(): UiPreferences {
  return SERVER_SNAPSHOT;
}

function emit() {
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== "undefined" && !storageListenerAttached) {
    storageListenerAttached = true;
    window.addEventListener("storage", (e) => {
      if (e.key === LS_HIDE_VALUES || e.key === LS_THEME || e.key === LS_ACCENT) {
        clientSnapshot = readFromStorage();
        emit();
      }
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

function updateSnapshot(patch: Partial<UiPreferences>) {
  const current = getSnapshot();
  const next: UiPreferences = { ...current, ...patch };
  clientSnapshot = next;
  try {
    localStorage.setItem(LS_HIDE_VALUES, String(next.valuesHidden));
    localStorage.setItem(LS_THEME, next.theme);
    localStorage.setItem(LS_ACCENT, next.accent);
  } catch {
    /* ignore storage errors */
  }
  emit();
}

export function setValuesHidden(hidden: boolean) {
  updateSnapshot({ valuesHidden: hidden });
}

export function toggleValuesHidden() {
  const current = getSnapshot();
  updateSnapshot({ valuesHidden: !current.valuesHidden });
}

export function setTheme(theme: ThemeMode) {
  updateSnapshot({ theme });
}

export function setAccent(accent: AccentColor) {
  updateSnapshot({ accent });
}

export function useUiPreferences() {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    valuesHidden: prefs.valuesHidden,
    theme: prefs.theme,
    accent: prefs.accent,
    toggleValuesHidden,
    setValuesHidden,
    setTheme,
    setAccent,
  };
}
