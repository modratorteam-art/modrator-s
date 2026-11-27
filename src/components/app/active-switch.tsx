import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useToggleActive, type ActiveSource } from "@/lib/active-toggle";
import type { Scope } from "@/lib/scope";

/** "نشط في ردود الذكاء" switch shown beside a record. */
export function ActiveSwitch({ scope, source, id, active, disabled }: { scope: Scope; source: ActiveSource; id: string; active: boolean; disabled?: boolean }) {
  const t = useToggleActive(scope, source);
  const on = t.isPending ? !!t.variables?.on : active;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}>
      <Switch checked={on} disabled={disabled || t.isPending} aria-label="نشط في ردود الذكاء"
        onCheckedChange={(v) => t.mutate({ id, on: v }, { onError: (e) => toast.error(e.message) })} />
      {on ? "نشط في الردود" : "متوقف"}
    </span>
  );
}
