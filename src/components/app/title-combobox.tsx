// Searchable title picker with "add new" — shared by guidance cards and manual learning cards.
import { useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";

export function TitleCombobox({ value, onChange, options, placeholder = "اختر عنوانًا أو أضف جديدًا" }: {
  value: string; onChange: (v: string) => void; options: string[]; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = Array.from(new Set(options.map((o) => o.trim()).filter(Boolean)));
  const typed = q.trim();
  const exists = list.some((o) => o === typed);
  const pick = (v: string) => { onChange(v); setOpen(false); setQ(""); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" className="w-full justify-between font-normal">
          <span className="truncate">{value || <span className="text-muted-foreground">{placeholder}</span>}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent dir="rtl" align="start" className="w-[var(--radix-popover-trigger-width)] p-0">
        <Command>
          <CommandInput value={q} onValueChange={setQ} placeholder="ابحث أو اكتب عنوانًا جديدًا…" />
          <CommandList>
            <CommandEmpty>لا يوجد عنوان مطابق</CommandEmpty>
            {typed && !exists && (
              <CommandGroup>
                <CommandItem value={`__new__${typed}`} onSelect={() => pick(typed)}><Plus className="size-4" />إضافة عنوان جديد: «{typed}»</CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading="العناوين الحالية">
              {list.map((o) => (
                <CommandItem key={o} value={o} onSelect={() => pick(o)}>
                  <Check className={`size-4 ${o === value ? "opacity-100" : "opacity-0"}`} />{o}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
