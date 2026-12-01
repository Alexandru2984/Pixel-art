import { createContext, useContext } from "react";
import type { Session } from "./api";
export type AppState = {
  session: Session;
  loading: boolean;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
  theme: string;
  toggleTheme: () => void;
};
export const AppContext = createContext<AppState | null>(null);
export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("Missing app context");
  return value;
}
export function readLocal(key: string, fallback: string) {
  try {
    return localStorage.getItem("pixel-" + key) || fallback;
  } catch {
    return fallback;
  }
}
export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem("pixel-" + key, value);
    return true;
  } catch {
    return false;
  }
}
