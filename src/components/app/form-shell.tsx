// Full-screen form shell + collapsible sections, shared by guidance, learning, offer and policy cards.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, ChevronDown, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Parent handle: open a section by its title, e.g. when a required part is still empty. */
export type FormSections = {
  open: (title: string) => void;
  register: (title: string, open: () => void) => () => void;
};

export function useFormSections(): FormSections {
  const ref = useRef(new Map<string, () => void>());
  return useMemo(() => {
    const map = ref.current;
    return {
      open: (title: string) => { map.get(title)?.(); },
      register: (title: string, fn: () => void) => {
        map.set(title, fn);
        return () => { if (map.get(title) === fn) map.delete(title); };
      },
    };
  }, []);
}

const SectionsCtx = createContext<FormSections | null>(null);

/** One scrolling sheet over the site's own background; all card chrome scrolls with it. */
export function FullScreenForm({ title, subtitle, onClose, footer, sections, children }: {
  title: string; subtitle?: string; onClose: () => void; footer?: ReactNode; sections?: FormSections; children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          dir="rtl"
          {...(subtitle ? {} : { "aria-describedby": undefined })}
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-form-backdrop bg-form-backdrop-gradient px-3 py-5 outline-none backdrop-blur-sm sm:px-6 sm:py-10 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:slide-in-from-bottom-2"
        >
          <div data-form-card className="form-canvas mx-auto w-full max-w-2xl overflow-hidden rounded-3xl border border-border bg-form-sheet shadow-card">
          <header className="px-4 pb-4 pt-5 sm:px-7 sm:pt-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <DialogPrimitive.Title className="font-display text-lg font-bold leading-relaxed text-foreground sm:text-xl">{title}</DialogPrimitive.Title>
                {subtitle && <DialogPrimitive.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">{subtitle}</DialogPrimitive.Description>}
              </div>
              <DialogPrimitive.Close asChild>
                <Button type="button" variant="ghost" size="icon" className="shrink-0" title="إغلاق" aria-label="إغلاق"><X className="size-4" /></Button>
              </DialogPrimitive.Close>
            </div>
          </header>
            <div className="px-4 pb-2 sm:px-7">
                <SectionsCtx.Provider value={sections ?? null}>{children}</SectionsCtx.Provider>
            </div>
                {/* Approval is part of the sheet, never pinned over its fields. */}
                {footer && (
                  <footer className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-5 sm:px-7 [&>button]:min-h-11">{footer}</footer>
                )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export type SectionTone = "title" | "do" | "dont" | "scope" | "extra" | "info";

const TONES: Record<SectionTone, { chip: string; head: string }> = {
  title: { chip: "bg-tone-title/12 text-tone-title", head: "bg-tone-title/5" },
  do: { chip: "bg-tone-do/12 text-tone-do", head: "bg-tone-do/5" },
  dont: { chip: "bg-tone-dont/12 text-tone-dont", head: "bg-tone-dont/5" },
  scope: { chip: "bg-tone-scope/12 text-tone-scope", head: "bg-tone-scope/5" },
  extra: { chip: "bg-tone-extra/15 text-tone-extra", head: "bg-tone-extra/6" },
  info: { chip: "bg-tone-info/10 text-tone-info", head: "bg-tone-info/5" },
};

/** Small label above a writing box inside a section. */
export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="block text-sm font-semibold text-foreground">{children}</span>;
}

/**
 * One part inside the form's card, closed by default: the user opens the part they are working on.
 * Parts start closed; `plain` parts (each card's base part) are not collapsible: a plain text heading at the top with their fields always shown.
 * No explanatory hints are shown under part titles.
 * No nested cards — sections are separated by quiet rules, with tinted icons.
 */
export function FormSection({ tone = "info", icon: Icon, title, required, optional, aside, filled, plain = false, children, className }: {
  tone?: SectionTone; icon: LucideIcon; title: string; required?: boolean; optional?: boolean;
  aside?: ReactNode; filled?: boolean; plain?: boolean; children: ReactNode; className?: string;
}) {
  const t = TONES[tone];
  const api = useContext(SectionsCtx);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null);

  // Parents open a section by title (missing required field) — then it scrolls into view.
  useEffect(() => api?.register(title, () => {
    setOpen(true);
    requestAnimationFrame(() => root.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }), [api, title]);

  if (plain) return (
    <section ref={root} className={cn("min-w-0 space-y-3 pb-5", className)}>
      <h3 className="text-[15px] font-bold text-foreground">{title}</h3>
      {children}
    </section>
  );

  return (
    <section
      ref={root}
      className={cn(
        "min-w-0",
        // Open parts become a white panel delimited by its own frame; closed ones stay a quiet row.
        open ? "my-2 rounded-2xl border border-field-border bg-card px-3 py-1 sm:px-4" : "border-t border-border/70",
        className,
      )}
    >
      <header className="flex flex-wrap items-start gap-2 py-4">
        <Button
          type="button"
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen((x) => !x)}
          className="h-auto min-w-0 flex-1 items-start justify-start gap-3 whitespace-normal rounded-lg p-0 text-start hover:bg-transparent hover:opacity-80"
        >
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", t.chip)}><Icon className="size-[18px]" /></span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold text-foreground">{title}</span>
              {required && <span className="inline-flex items-center rounded-md border border-tone-dont/40 px-2 py-0.5 text-[11px] font-medium text-tone-dont">إلزامي</span>}
              {optional && <span className="inline-flex items-center rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">اختياري</span>}
              {filled && <span className="inline-flex items-center gap-1 rounded-md border border-tone-do/40 px-2 py-0.5 text-[11px] font-medium text-tone-do"><Check className="size-3" />مُعبّأة</span>}
            </span>
          </span>
          <ChevronDown className={cn("mt-2 size-4 shrink-0 text-muted-foreground motion-safe:transition-transform", open && "rotate-180")} />
        </Button>
        {aside && <div className="shrink-0">{aside}</div>}
      </header>
      {open && <div className="min-w-0 space-y-4 pb-4">{children}</div>}
    </section>
  );
}
