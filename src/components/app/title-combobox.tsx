// Searchable title picker with "add new" — shared by guidance cards and manual learning cards.
// The typing box lives inline in the form (no floating popover): on phones a popover flipped
// above the field and hid its own search box behind the keyboard/top bar.
import { useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export function TitleCombobox({ value, onChange, options, placeholder = "ابحث أو اكتب عنوانًا جديدًا…" }: {
  value: string; onChange: (v: string) => void; options: string[]; placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [q, setQ] = useState("");
  const list = Array.from(new Set(options.map((o) => o.trim()).filter(Boolean)));
  const typed = q.trim();
  const exists = list.some((o) => o === typed);
  const shown = typed && typed !== value.trim() ? list.filter((o) => o.includes(typed)) : list;
  const commit = (v: string) => { if (v !== value) onChange(v); };
  const pick = (v: string) => { commit(v); setQ(v); setFocused(false); (document.activeElement as HTMLElement | null)?.blur(); };
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="عنوان البطاقة"
          className="ps-9"
          placeholder={placeholder}
          value={focused ? q : value}
          onFocus={(e) => {
            setQ(value); setFocused(true);
            const el = e.currentTarget;
            setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
          }}
          onChange={(e) => setQ(e.target.value)}
          onBlur={() => { setFocused(false); commit(q.trim()); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); pick(typed); } }}
        />
      </div>
      {focused && (typed && !exists || shown.length > 0) && (
        <div role="listbox" className="max-h-56 overflow-y-auto rounded-md border border-border bg-popover p-1 text-sm shadow-sm">
          {typed && !exists && (
            <button type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(typed)}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-start text-foreground hover:bg-accent">
              <Plus className="size-4 shrink-0" />إضافة عنوان جديد: «{typed}»
            </button>
          )}
          {shown.length > 0 && <p className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground">العناوين الحالية</p>}
          {shown.map((o) => (
            <button key={o} type="button" role="option" aria-selected={o === value} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-start text-foreground hover:bg-accent">
              <Check className={`size-4 shrink-0 ${o === value ? "opacity-100" : "opacity-0"}`} />{o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
