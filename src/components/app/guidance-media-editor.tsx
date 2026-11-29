import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, FileAudio, Mic, Square, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { mediaUrlQuery } from "@/lib/media";
import { uploadGuidanceMedia } from "@/lib/guidance";
import type { Scope } from "@/lib/scope";
import { MAX_GUIDANCE_MEDIA } from "@/core/guidance/media";
import { kindOf, MAX_MEDIA_BYTES, type Attachment } from "@/core/media";

function Preview({ a }: { a: Attachment }) {
  const q = useQuery(mediaUrlQuery(a.path));
  if (!q.data) return <div className={a.kind === "image" ? "flex aspect-square w-full items-center justify-center rounded-md border bg-muted/30 p-1 text-center text-[10px] text-muted-foreground" : "text-xs text-muted-foreground"}>{q.error ? "تعذر الفتح" : "جارٍ التحميل…"}</div>;
  return a.kind === "image" ? <a href={q.data} target="_blank" rel="noreferrer" title="عرض بالحجم الكامل"><img src={q.data} alt="صورة البطاقة" className="aspect-square w-full rounded-md border object-cover" /></a> : <audio controls src={q.data} className="h-10 w-full min-w-0" />;
}

/** Images as a compact thumbnail grid; voice notes below at a readable width. */
function MediaGrid({ value, tile }: { value: Attachment[]; tile: (a: Attachment) => React.ReactNode }) {
  const images = value.filter((a) => a.kind === "image"), others = value.filter((a) => a.kind !== "image");
  if (!value.length) return null;
  return <div className="mt-2 min-w-0 space-y-2">
    {images.length > 0 && <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6">{images.map((a) => <div className="relative min-w-0" key={a.path}>{tile(a)}</div>)}</div>}
    {others.length > 0 && <div className="grid min-w-0 gap-2 sm:grid-cols-2">{others.map((a) => <div className="relative min-w-0 rounded-md border bg-muted/30 p-2 pt-7" key={a.path}>{tile(a)}</div>)}</div>}
  </div>;
}

export function GuidanceMediaList({ value }: { value: Attachment[] }) {
  return <MediaGrid value={value} tile={(a) => <Preview a={a} />} />;
}

export function GuidanceMediaEditor({ scope, label, value, onChange, onBusy }: { scope: Scope; label: string; value: Attachment[]; onChange: (a: Attachment[]) => void; onBusy: (busy: boolean) => void }) {
  const images = useRef<HTMLInputElement>(null), audio = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const alive = useRef(true), current = useRef(value);
  current.current = value;
  const [uploading, setUploading] = useState(false), [recording, setRecording] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (recorder.current?.state === "recording") recorder.current.stop(); streamRef.current?.getTracks().forEach((t) => t.stop()); }; }, []);

  async function upload(files: Blob[]) {
    if (current.current.length + files.length > MAX_GUIDANCE_MEDIA) { toast.error("الحد الأقصى عشرة مرفقات لكل قسم"); return; }
    setUploading(true); onBusy(true);
    try {
      for (const f of files) {
        if (!f.size || f.size > MAX_MEDIA_BYTES || !kindOf(f.type)) throw new Error("اختر صورة أو صوتًا غير فارغ بحجم لا يتجاوز 16 ميجابايت");
      }
      for (const f of files) {
        const a = await uploadGuidanceMedia(scope, f);
        if (!alive.current) return;
        current.current = [...current.current, a]; onChange(current.current);
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر رفع المرفق"); }
    finally { if (alive.current) { setUploading(false); onBusy(false); } }
  }

  async function record() {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    onBusy(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("التسجيل غير متاح في هذا المتصفح");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = []; let size = 0;
      r.ondataavailable = (e) => { chunks.push(e.data); size += e.data.size; if (size > MAX_MEDIA_BYTES && r.state === "recording") r.stop(); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop()); recorder.current = null;
        if (!alive.current) return;
        setRecording(false);
        void upload([new Blob(chunks, { type: r.mimeType || "audio/webm" })]);
      };
      recorder.current = r; r.start(1000); setRecording(true);
    } catch (e) { streamRef.current?.getTracks().forEach((t) => t.stop()); onBusy(false); toast.error(e instanceof Error && e.message.includes("غير متاح") ? e.message : "تعذر الوصول للميكروفون؛ اسمح باستخدامه أو ارفع ملفًا صوتيًا"); }
  }
  const disabled = uploading || recording || value.length >= MAX_GUIDANCE_MEDIA;
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <input ref={images} type="file" multiple accept="image/*" hidden aria-label={`صور ${label}`} onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <input ref={audio} type="file" multiple accept="audio/*" hidden aria-label={`صوت ${label}`} onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <Button type="button" size="icon" variant="outline" className="size-11 rounded-xl border-tone-dont/20 bg-tone-dont/10 text-tone-dont" title="إضافة صور" aria-label={`إضافة صور إلى ${label}`} disabled={disabled} onClick={() => images.current?.click()}><ImagePlus /></Button>
      <Button type="button" size="icon" variant="outline" className="size-11 rounded-xl border-tone-title/20 bg-tone-title/10 text-tone-title" title="رفع صوت" aria-label={`رفع صوت إلى ${label}`} disabled={disabled} onClick={() => audio.current?.click()}><FileAudio /></Button>
      <Button type="button" size="icon" variant={recording ? "destructive" : "outline"} className={recording ? "size-11 rounded-xl" : "size-11 rounded-xl border-tone-extra/20 bg-tone-extra/10 text-tone-extra"} title={recording ? "إيقاف التسجيل" : "تسجيل صوت"} aria-label={`${recording ? "إيقاف التسجيل" : "تسجيل صوت"} في ${label}`} disabled={uploading || (!recording && value.length >= MAX_GUIDANCE_MEDIA)} onClick={() => void record()}>{recording ? <Square /> : <Mic />}</Button>
      {uploading && <Loader2 className="size-4 animate-spin" aria-label="جارٍ الرفع" />}
      {recording && <span className="text-xs text-destructive" role="status">جارٍ التسجيل…</span>}
    </div>
    <MediaGrid value={value} tile={(a) => <>
      <Preview a={a} />
      <button type="button" className={a.kind === "image" ? "absolute left-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-50" : "absolute left-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white"} title="حذف المرفق" aria-label={`حذف مرفق من ${label}`} disabled={uploading || recording} onClick={() => onChange(value.filter((x) => x.path !== a.path))}><X className="size-3" /></button>
    </>} />
  </div>;
}