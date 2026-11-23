import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

/** Dropdown with checkable options. `renderExtra` lets an option carry its own action (e.g. rename). */
export function MultiSelect({ options, value, onChange, placeholder, emptyLabel, renderExtra }: {
  options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void;
  placeholder: string; emptyLabel?: string; renderExtra?: (o: { id: string; name: string }) => ReactNode;
}) {
  const names = options.filter((o) => value.includes(o.id)).map((o) => o.name);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" data-field-trigger className="w-full justify-between font-normal">
          <span className="truncate">{names.length ? names.join("، ") : placeholder}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent dir="rtl" align="start" className="max-h-72 w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1">
        {!options.length && <p className="p-2 text-sm text-muted-foreground">{emptyLabel ?? "لا توجد خيارات"}</p>}
        {options.map((o) => (
          <div key={o.id} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted">
            <label className="flex flex-1 cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={value.includes(o.id)} onCheckedChange={() => toggle(o.id)} />{o.name}
            </label>
            {renderExtra?.(o)}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
