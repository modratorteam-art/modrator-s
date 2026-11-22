// Full-screen chat building blocks shared by real and test conversations.
// Layout is fixed to the viewport (no page scroll): header + scrolling messages + composer, so nothing shifts.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ImagePlus, Mic, Send, Square, X } from "lucide-react";
import { mediaUrlQuery, uploadChatMedia } from "@/lib/media";
import { parseAttachments, type Attachment } from "@/core/media";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

export function ChatScreen({ header, children, composer, scrollKey }: { header: ReactNode; children: ReactNode; composer: ReactNode; scrollKey: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  // Lock the page behind the chat so only the message list scrolls.
  useEffect(() => {
    const b = document.body.style.overflow, h = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => { document.body.style.overflow = b; document.documentElement.style.overflow = h; };
  }, []);

  // Follow the visible area (shrinks when the keyboard opens) and undo any page shift the browser makes.
  const [vh, setVh] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      setVh(vv.height);
      if (window.scrollY || vv.offsetTop) window.scrollTo(0, 0);
      const el = box.current;
      if (el && atBottom.current) el.scrollTop = el.scrollHeight;
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => { vv.removeEventListener("resize", sync); vv.removeEventListener("scroll", sync); };
  }, []);

  // Stick to the newest message only when the user is already at the bottom.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [scrollKey]);

  return (
    <div dir="rtl" style={vh ? { height: vh } : undefined} className="fixed inset-x-0 top-0 z-40 flex h-[100dvh] flex-col overflow-hidden bg-background">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3">{header}</header>
      <div
        ref={box}
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 [overflow-anchor:none]"
      >
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">{children}</div>
      </div>
      <div className="shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">{composer}</div>
    </div>
  );
}

/** Per-conversation auto-reply switch. */
export function AutoReplySwitch({ on, busy, onChange }: { on: boolean; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-xs">
      <span className="text-muted-foreground">الرد الآلي</span>
      <Switch checked={on} disabled={busy} onCheckedChange={onChange} aria-label="تشغيل أو إيقاف الرد الآلي لهذه المحادثة" />
    </label>
  );
}

function MediaItem({ a }: { a: Attachment }) {
  const q = useQuery(mediaUrlQuery(a.path));
  if (a.kind === "image")
    return (
      <div className="h-48 w-48 overflow-hidden rounded-lg bg-muted">
        {q.data ? (
          <a href={q.data} target="_blank" rel="noreferrer"><img src={q.data} alt={a.understood ?? "صورة"} className="h-full w-full object-cover" /></a>
        ) : <div className="flex h-full items-center justify-center text-xs text-muted-foreground">{q.error ? "تعذر فتح الصورة" : "…"}</div>}
      </div>
    );
  return (
    <div className="h-10 w-60">
      {q.data ? <audio controls preload="metadata" src={q.data} className="h-10 w-60" /> : <div className="flex h-10 items-center text-xs text-muted-foreground">{q.error ? "تعذر فتح الصوت" : "…"}</div>}
    </div>
  );
}

/** Attachments of one message + what the system understood from each. */
export function MessageMedia({ value }: { value: unknown }) {
  const atts = parseAttachments(value);
  if (!atts.length) return null;
  return (
    <div className="mb-1 space-y-1">
      {atts.map((a) => (
        <div key={a.path} className="space-y-1">
          <MediaItem a={a} />
          {a.understood !== undefined && (
            <p className="text-xs opacity-75">{a.understood ? (a.kind === "audio" ? `النص: ${a.understood}` : `الوصف: ${a.understood}`) : "لم يمكن فهم المرفق"}</p>
          )}
        </div>
      ))}
    </div>
  );
}

export function Composer({ workspaceId, conversationId, busy, placeholder = "اكتب رسالة…", onSend, enterSends = true }: {
  workspaceId: string; conversationId: string; busy: boolean; placeholder?: string; enterSends?: boolean;
  onSend: (text: string, attachments: Attachment[]) => Promise<unknown>;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<{ blob: Blob; url: string; kind: "image" | "audio" }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (blob: Blob, kind: "image" | "audio") => setFiles((f) => (f.length >= 4 ? f : [...f, { blob, url: URL.createObjectURL(blob), kind }]));

  async function toggleRecord() {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t));
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const blob = new Blob(chunks, { type: (r.mimeType || "audio/webm").split(";")[0] ?? "audio/webm" });
        if (blob.size) add(blob, "audio");
      };
      r.start();
      setRec(r);
    } catch {
      toast.error("تعذر الوصول إلى الميكروفون");
    }
  }

  async function submit() {
    const body = text.trim();
    if ((!body && !files.length) || busy || uploading || rec) return;
    // Clear the box right away so the sent text never lingers; restore it only if sending fails.
    const sentFiles = files;
    setUploading(true);
    setText("");
    // Close the on-screen keyboard right away so the chat is visible.
    area.current?.blur();
    setFiles([]);
    try {
      const atts: Attachment[] = [];
      for (const f of sentFiles) atts.push(await uploadChatMedia(workspaceId, conversationId, f.blob));
      await onSend(body, atts);
      sentFiles.forEach((f) => URL.revokeObjectURL(f.url));
    } catch (e) {
      setText((cur) => (cur ? cur : body));
      setFiles((cur) => (cur.length ? cur : sentFiles));
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  const disabled = busy || uploading;
  return (
    <div className="mx-auto w-full max-w-2xl p-2">
      {files.length > 0 && (
        <div className="mb-2 flex h-16 gap-2 overflow-x-auto">
          {files.map((f, i) => (
            <div key={f.url} className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border bg-muted">
              {f.kind === "image" ? <img src={f.url} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><Mic className="size-5" /></div>}
              <button type="button" aria-label="حذف المرفق" className="absolute left-0.5 top-0.5 rounded-full bg-card p-0.5"
                onClick={() => { URL.revokeObjectURL(f.url); setFiles((x) => x.filter((_, j) => j !== i)); }}><X className="size-3" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-1">
        <input ref={fileInput} type="file" accept="image/*,audio/*" multiple hidden onChange={(e) => {
          for (const f of Array.from(e.target.files ?? [])) add(f, f.type.startsWith("audio/") ? "audio" : "image");
          e.target.value = "";
        }} />
        <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0" aria-label="إرفاق صورة أو ملف صوتي" disabled={disabled} onClick={() => fileInput.current?.click()}><ImagePlus /></Button>
        <Button type="button" size="icon" variant={rec ? "destructive" : "ghost"} className="size-10 shrink-0" aria-label={rec ? "إيقاف التسجيل" : "تسجيل رسالة صوتية"} disabled={disabled} onClick={toggleRecord}>
          {rec ? <Square /> : <Mic />}
        </Button>
        <textarea ref={area} autoFocus rows={1} value={text} placeholder={rec ? "جارٍ التسجيل…" : placeholder} onChange={(e) => { setText(e.target.value); const el = e.currentTarget; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }}
          onKeyDown={(e) => { if (enterSends && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
          style={text ? undefined : { height: 40 }}
          className="max-h-40 min-h-10 min-w-0 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-base leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <Button type="button" size="icon" className="size-10 shrink-0" aria-label="إرسال" disabled={disabled || !!rec || (!text.trim() && !files.length)} onClick={() => void submit()}><Send /></Button>
      </div>
    </div>
  );
}
