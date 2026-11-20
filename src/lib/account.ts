// Account data access (profile, workspaces). UI must use these hooks, not query tables directly.
// Each workspace has one fixed business system, chosen at creation; the active system follows the active workspace.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveSystem, type BusinessSystem } from "./systems";

export interface WorkspaceRef { id: string; name: string; role: string; system: BusinessSystem }

export interface AccountState {
  userId: string;
  email: string | null;
  displayName: string | null;
  activeSystem: BusinessSystem;
  activeWorkspace: WorkspaceRef | null;
  workspaces: WorkspaceRef[];
}

export const accountQuery = queryOptions({
  queryKey: ["account"],
  queryFn: async (): Promise<AccountState> => {
    const { data: u, error: ue } = await supabase.auth.getUser();
    if (ue || !u.user) throw new Error("لم يتم تسجيل الدخول");
    const [{ data: profile, error: pe }, { data: members, error: me }] = await Promise.all([
      supabase.from("profiles").select("display_name, active_workspace_id").eq("id", u.user.id).maybeSingle(),
      supabase.from("workspace_members").select("role, workspaces(id, name, system)").eq("user_id", u.user.id).eq("status", "active"),
    ]);
    if (pe) throw new Error(pe.message);
    if (me) throw new Error(me.message);
    const workspaces = (members ?? [])
      .filter((m) => m.workspaces)
      .map((m) => ({ id: m.workspaces!.id, name: m.workspaces!.name, role: m.role, system: resolveSystem(m.workspaces!.system) }));
    const activeWorkspace = workspaces.find((w) => w.id === profile?.active_workspace_id) ?? workspaces[0] ?? null;
    return {
      userId: u.user.id,
      email: u.user.email ?? null,
      displayName: profile?.display_name ?? null,
      activeSystem: activeWorkspace?.system ?? "services",
      activeWorkspace,
      workspaces,
    };
  },
});

export function useSetActiveWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (workspaceId: string) => {
      const { error } = await supabase.rpc("set_active_workspace", { _ws: workspaceId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, system }: { name: string; system: BusinessSystem }) => {
      const { data, error } = await supabase.rpc("create_workspace", { _name: name, _system: system });
      if (error) throw new Error(error.message);
      return data as string;
    },
    onSuccess: () => qc.invalidateQueries(),
  });
}
