// Account data access (profile, workspaces). UI must use these hooks, not query tables directly.
// Each workspace has one fixed business system, chosen at creation; the active system follows the active workspace.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resolveSystem, type BusinessSystem } from "./systems";

const AVATAR_BUCKET = "avatars";
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export interface WorkspaceRef {
  id: string;
  name: string;
  role: string;
  system: BusinessSystem;
}

export interface AccountState {
  userId: string;
  email: string | null;
  displayName: string | null;
  avatarPath: string | null;
  avatarUrl: string | null;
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
      supabase
        .from("profiles")
        .select("display_name, avatar_path, updated_at, active_workspace_id")
        .eq("id", u.user.id)
        .maybeSingle(),
      supabase
        .from("workspace_members")
        .select("role, workspaces(id, name, system)")
        .eq("user_id", u.user.id)
        .eq("status", "active"),
    ]);
    if (pe) throw new Error(pe.message);
    if (me) throw new Error(me.message);
    const workspaces = (members ?? [])
      .filter((m) => m.workspaces)
      .map((m) => ({
        id: m.workspaces!.id,
        name: m.workspaces!.name,
        role: m.role,
        system: resolveSystem(m.workspaces!.system),
      }));
    const activeWorkspace =
      workspaces.find((w) => w.id === profile?.active_workspace_id) ?? workspaces[0] ?? null;
    const avatarUrl = profile?.avatar_path
      ? `${supabase.storage.from(AVATAR_BUCKET).getPublicUrl(profile.avatar_path).data.publicUrl}?v=${encodeURIComponent(profile.updated_at)}`
      : null;
    return {
      userId: u.user.id,
      email: u.user.email ?? null,
      displayName: profile?.display_name ?? null,
      avatarPath: profile?.avatar_path ?? null,
      avatarUrl,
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
      const { data, error } = await supabase.rpc("create_workspace", {
        _name: name,
        _system: system,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useUploadAvatar(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      if (!AVATAR_MIME_TYPES.has(file.type)) throw new Error("اختر صورة بصيغة JPG أو PNG أو WEBP");
      if (file.size > MAX_AVATAR_BYTES) throw new Error("حجم الصورة يجب ألا يتجاوز 2 ميجابايت");
      const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
      const path = `${userId}/${crypto.randomUUID()}.${extension}`;
      const upload = await supabase.storage.from(AVATAR_BUCKET).upload(path, file, {
        contentType: file.type,
        cacheControl: "31536000",
        upsert: false,
      });
      if (upload.error) throw new Error(`تعذر رفع الصورة: ${upload.error.message}`);
      const update = await supabase.from("profiles").update({ avatar_path: path }).eq("id", userId);
      if (update.error) {
        await supabase.storage.from(AVATAR_BUCKET).remove([path]);
        throw new Error(`تعذر حفظ الصورة: ${update.error.message}`);
      }
      return path;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["account"] }),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (password: string) => {
      if (password.length < 6) throw new Error("كلمة السر يجب أن تكون 6 أحرف على الأقل");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);
    },
  });
}
