// Accordion card for settings: closed by default, opens on header click.
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function AccordionBox({ title, children, id, className }: { title: string; children: ReactNode; id?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card id={id} className={cn("overflow-hidden p-0 shadow-sm", className)}>
      <button
        type="button"
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-muted/50"
      >
        <h2 className="font-semibold">{title}</h2>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="space-y-3 border-t px-4 py-4">{children}</div>}
    </Card>
  );
}
