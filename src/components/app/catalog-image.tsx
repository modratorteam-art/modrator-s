import { useRef, useState, type DragEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Camera, ImageOff, ImagePlus, Loader2, Star, X } from "lucide-react";
import { catalogImageUrlQuery, uploadCatalogImage } from "@/lib/catalog-images";
import { CATALOG_IMAGE_MIMES, MAX_CATALOG_IMAGES, moveImage, remainingImageSlots } from "@/core/catalog-image";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shows a product picture from a stored value: legacy URL directly, storage path via a short-lived link. */
export function CatalogImage({ value, alt, className }: { value: string | null | undefined; alt: string; className?: string }) {
  const q = useQuery({ ...catalogImageUrlQuery(value ?? ""), enabled: !!value });
  const [broken, setBroken] = useState(false);
  if (!value) return <div className={cn("rounded-lg bg-muted", className)} aria-hidden />;
  if (q.isLoading) return <div className={cn("animate-pulse rounded-lg bg-muted", className)} aria-label="جارٍ تحميل الصورة" />;
  if (q.error || !q.data || broken)
    return <div className={cn("flex items-center justify-center rounded-lg bg-muted text-muted-foreground", className)} title="تعذر عرض الصورة"><ImageOff className="h-5 w-5" /></div>;
  return <img src={q.data} alt={alt} className={cn("rounded-lg object-cover", className)} onError={() => setBroken(true)} loading="lazy" />;
}

const ACCEPT = CATALOG_IMAGE_MIMES.join(",");

type Pending = { id: string; preview: string };
type ListUpdate = string[] | ((cur: string[]) => string[]);

/** Pictures picker for the product form: several files at once, drag & drop, or phone camera; cover, reorder and remove. */
export function CatalogImagesField({ workspaceId, value, onChange, onRemove, onBusyChange }: {
  workspaceId: string; value: string[]; onChange: (next: ListUpdate) => void;
  onRemove?: (path: string) => void; onBusyChange?: (busy: boolean) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const busy = pending.length > 0;
  const free = remainingImageSlots(value.length, pending.length);

  async function add(list: FileList | File[] | null | undefined) {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (camRef.current) camRef.current.value = "";
    if (!files.length) return;
    const errs: string[] = [];
    const take = files.slice(0, free);
    if (files.length > take.length) errs.push(`الحد الأقصى ${MAX_CATALOG_IMAGES} صورة للمنتج — تم تجاهل ${files.length - take.length} صورة.`);
    if (!take.length) { setErrors(errs); return; }
    const batch = take.map((f) => ({ id: crypto.randomUUID(), preview: URL.createObjectURL(f), file: f }));
    setErrors([]);
    setPending((p) => [...p, ...batch.map(({ id, preview }) => ({ id, preview }))]);
    onBusyChange?.(true);
    const results = await Promise.allSettled(batch.map((b) => uploadCatalogImage(workspaceId, b.file)));
    const ok: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled") ok.push(r.value);
      else errs.push(`${batch[i]!.file.name}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    });
    if (ok.length) onChange((cur) => [...cur, ...ok]);
    batch.forEach((b) => URL.revokeObjectURL(b.preview));
    setPending((p) => { const rest = p.filter((x) => !batch.some((b) => b.id === x.id)); if (!rest.length) onBusyChange?.(false); return rest; });
    setErrors(errs);
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void add(e.dataTransfer.files); };
  const remove = (i: number) => { const path = value[i]; onChange((cur) => cur.filter((_, k) => k !== i)); if (path) onRemove?.(path); };
  const move = (i: number, to: number) => onChange((cur) => moveImage(cur, i, to));

  return (
    <div className="space-y-2">
      <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void add(e.target.files)} aria-label="اختيار صور من الجهاز" />
      <input ref={camRef} type="file" accept={ACCEPT} capture="environment" className="hidden" onChange={(e) => void add(e.target.files)} aria-label="التقاط صورة بالكاميرا" />

      {(value.length > 0 || pending.length > 0) && (
        <ul className="grid grid-cols-3 gap-2" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
          {value.map((path, i) => (
            <li key={path} className="group relative aspect-square overflow-hidden rounded-lg border">
              <CatalogImage value={path} alt={`صورة المنتج ${i + 1}`} className="h-full w-full rounded-none" />
              {i === 0 && <span className="absolute right-1 top-1 rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold text-brand-foreground">الرئيسية</span>}
              <button type="button" onClick={() => remove(i)} disabled={busy} aria-label={`حذف الصورة ${i + 1}`}
                className="absolute left-1 top-1 rounded-full bg-background/90 p-1 text-destructive shadow disabled:opacity-50"><X className="h-3.5 w-3.5" /></button>
              <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1">
                <button type="button" onClick={() => move(i, i - 1)} disabled={busy || i === 0} aria-label="تحريك للأمام"
                  className="rounded-full bg-background/90 p-1 shadow disabled:opacity-30"><ArrowRight className="h-3.5 w-3.5" /></button>
                {i !== 0 && (
                  <button type="button" onClick={() => move(i, 0)} disabled={busy} aria-label="اجعلها الصورة الرئيسية" title="اجعلها الرئيسية"
                    className="rounded-full bg-background/90 p-1 shadow disabled:opacity-30"><Star className="h-3.5 w-3.5" /></button>
                )}
                <button type="button" onClick={() => move(i, i + 1)} disabled={busy || i === value.length - 1} aria-label="تحريك للخلف"
                  className="rounded-full bg-background/90 p-1 shadow disabled:opacity-30"><ArrowLeft className="h-3.5 w-3.5" /></button>
              </div>
            </li>
          ))}
          {pending.map((p) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg border">
              <img src={p.preview} alt="معاينة الصورة" className="h-full w-full object-cover" />
              <div className="absolute inset-0 flex items-center justify-center bg-background/70"><Loader2 className="h-5 w-5 animate-spin" aria-label="جارٍ الرفع" /></div>
            </li>
          ))}
          {free > 0 && (
            <li>
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="إضافة صور"
                className={cn("flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-xs text-muted-foreground transition-colors",
                  drag ? "border-brand bg-brand/10 text-brand" : "hover:bg-muted/50")}>
                <ImagePlus className="h-5 w-5" /> إضافة
              </button>
            </li>
          )}
        </ul>
      )}

      {value.length === 0 && pending.length === 0 && (
        <div role="button" tabIndex={0} onClick={() => fileRef.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileRef.current?.click(); }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={cn("flex h-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-center text-sm text-muted-foreground transition-colors",
            drag ? "border-brand bg-brand/10 text-brand" : "hover:bg-muted/50")}>
          <ImagePlus className="h-6 w-6" />
          <span className="font-medium text-foreground">اسحب الصور هنا أو اضغط للاختيار</span>
          <span className="text-xs">يمكنك اختيار عدة صور مرة واحدة — JPG أو PNG أو WEBP، حتى 5 ميجابايت للصورة</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={free === 0} onClick={() => fileRef.current?.click()}><ImagePlus className="h-4 w-4" /> من الجهاز</Button>
        <Button type="button" size="sm" variant="outline" disabled={free === 0} onClick={() => camRef.current?.click()}><Camera className="h-4 w-4" /> التقاط بالكاميرا</Button>
        <span className="text-xs text-muted-foreground">{value.length} / {MAX_CATALOG_IMAGES} صورة</span>
      </div>
      {busy && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> جارٍ رفع {pending.length} صورة…</p>}
      {errors.map((m, i) => <p key={i} role="alert" className="text-sm text-destructive">{m}</p>)}
    </div>
  );
}

/** Product page gallery: large picture with selectable thumbnails. */
export function CatalogGallery({ images, alt }: { images: string[]; alt: string }) {
  const [i, setI] = useState(0);
  if (!images.length) return null;
  const cur = Math.min(i, images.length - 1);
  return (
    <div className="space-y-2">
      <CatalogImage value={images[cur]} alt={`${alt} — صورة ${cur + 1}`} className="h-56 w-full object-contain" />
      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {images.map((p, k) => (
            <button key={p} type="button" onClick={() => setI(k)} aria-label={`عرض الصورة ${k + 1}`} aria-pressed={k === cur}
              className={cn("shrink-0 rounded-lg border-2", k === cur ? "border-brand" : "border-transparent")}>
              <CatalogImage value={p} alt="" className="h-14 w-14" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One picture for a variant: upload, preview, replace or remove. Reports the new relative path (or null). */
export function VariantImageField({ workspaceId, value, onChange, disabled }: { workspaceId: string; value: string | null | undefined; onChange: (path: string | null) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function pick(file: File | undefined) {
    if (ref.current) ref.current.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try { onChange(await uploadCatalogImage(workspaceId, file)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value ? <CatalogImage value={value} alt="صورة المتغير" className="h-16 w-16" /> : null}
      <input ref={ref} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      <Button type="button" size="sm" variant="outline" disabled={disabled || busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
        {value ? "استبدال الصورة" : "إضافة صورة"}
      </Button>
      {value && <Button type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => onChange(null)}><X className="h-4 w-4" />حذف الصورة</Button>}
      {error && <p className="w-full text-xs text-destructive">{error}</p>}
    </div>
  );
}
