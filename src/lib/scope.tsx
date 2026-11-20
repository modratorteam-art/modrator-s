// Active workspace + system for the signed-in user. Every data hook is keyed by this scope.
import { createContext, useContext } from "react";
import type { BusinessSystem } from "./systems";

export interface Scope {
  userId: string;
  workspaceId: string;
  system: BusinessSystem;
  role: string;
}

export const ScopeContext = createContext<Scope | null>(null);

export function useScope(): Scope {
  const s = useContext(ScopeContext);
  if (!s) throw new Error("useScope must be used inside the app layout");
  return s;
}

export const scopeKey = (s: Scope) => [s.workspaceId, s.system] as const;
