import { useState } from 'react';
import { ArrowDown, Bot, Code2, Database, Circle, Save } from 'lucide-react';
import { ENGINE2_STAGES, ENGINE2_POST_PROCESS, type EngineComponent } from '@/core/engine2/architecture';
import { EXTRACTION_RULES } from '@/core/engine2/classification';
import type { Engine2Data } from '@/lib/engine2';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { Scope } from '@/lib/scope';
import { parseAttachments, type Attachment } from '@/core/media';
import { GuidanceMediaEditor, GuidanceMediaList } from '@/components/app/guidance-media-editor';

function Fields({ title, values }: { title: string; values: string[] }) {
  return <div className="min-w-0"><h3 className="mb-2 text-sm font-bold text-muted-foreground">{title}</h3><ul className="list-disc space-y-1.5 ps-4 text-sm leading-relaxed">{values.map(v => <li className="break-words [overflow-wrap:anywhere]" key={v}>{v}</li>)}</ul></div>;
}

function PromptEditor({ component, prompt, attachments, scope, onSave, editable, saving }: { component: EngineComponent; prompt: string; attachments: Attachment[]; scope: Scope; onSave: (component: string, prompt: string, attachments: Attachment[]) => void; editable: boolean; saving: boolean }) {
  const [text, setText] = useState(prompt);
  const [media, setMedia] = useState(attachments);
  const [busy, setBusy] = useState(false);
  return <details className="border-t border-border pt-3"><summary className="cursor-pointer text-sm font-semibold">تعليمات AI · {component.title}</summary><div className="mt-3 space-y-3">
    <Textarea aria-label={`تعليمات ${component.title}`} value={text} onChange={e => setText(e.target.value)} disabled={!editable || saving} className="min-h-44 bg-field" />
    {editable && !saving ? <GuidanceMediaEditor scope={scope} label={`تعليمات ${component.title}`} value={media} onChange={setMedia} onBusy={setBusy} /> : <GuidanceMediaList value={media} />}
    <Button size="sm" disabled={!editable || saving || busy || (!text.trim() && !media.length) || (text === prompt && JSON.stringify(media) === JSON.stringify(attachments))} onClick={() => onSave(component.key, text, media)}><Save />حفظ التعليمات</Button>
  </div></details>;
}

export function Engine2Inspector({ data, scope, editable, saving, onSavePrompt }: { data: Engine2Data; scope: Scope; editable: boolean; saving: boolean; onSavePrompt: (component: string, prompt: string, attachments: Attachment[]) => void }) {
  const [selected, setSelected] = useState(1);
  const stage = selected === 0 ? { n: 0, title: 'بعد المرحلة 11 · التحقق والحفظ والتسليم', ai: false, philosophy: 'حدود تشغيل بالكود وليست مرحلة AI إضافية؛ إجراءات السجلات تنفذ في المرحلة 10. لا نعرض المقترح كأنه منفذ أو المسودة كأنها أرسلت.', inputs: ['صياغة المرحلة 11', 'نتائج التنفيذ والمعتمد', 'حالة المحادثة واختيار المحرك الحالي'], outputs: ['نتيجة محفوظة', 'حالة تسليم فعلية عند الإرسال'], components: ENGINE2_POST_PROCESS } : ENGINE2_STAGES.find(s => s.n === selected) ?? ENGINE2_STAGES[0];
  if (!stage) return null;
  return <div className="grid min-w-0 gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
    <nav aria-label="مراحل محرك الردود" className="min-w-0 lg:sticky lg:top-20 lg:self-start">
      <div className="mb-3 flex items-center gap-2 text-sm font-bold"><Circle className="size-3 text-turquoise" />استقبال رسالة العميل</div>
      <ol className="max-h-80 overflow-y-auto overscroll-contain pe-2 lg:max-h-[70dvh]">{ENGINE2_STAGES.map((s, i) => {
        const Icon = s.ai ? Bot : Code2;
        return <li key={s.n}>
          {i > 0 && <ArrowDown aria-hidden="true" className="mx-auto my-1 size-4 text-muted-foreground" />}
          <Button variant="ghost" aria-pressed={s.n === selected} onClick={() => setSelected(s.n)} className={cn('h-auto min-h-20 w-full justify-start gap-3 whitespace-normal rounded-lg border p-3 text-start', selected === s.n ? 'border-turquoise bg-accent' : 'border-border bg-card')}>
            <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md font-mono', s.ai ? 'bg-turquoise/10 text-brand' : 'bg-primary/20 text-gold-ink')}>{s.n}</span>
            <span className="min-w-0 flex-1"><span className="mb-1 block text-sm font-semibold">{s.title}</span><span className="flex flex-wrap items-center gap-2"><Icon className="size-3" /><span className="text-xs text-muted-foreground">{s.ai ? 'AI' : 'كود'} · {s.components.length} {s.components.length === 1 ? 'مكوّن' : 'مكونات'}</span></span></span>
          </Button>
        </li>;
      })}</ol>
      <Button variant="outline" aria-pressed={selected === 0} onClick={() => setSelected(0)} className="mt-3 h-auto w-full justify-start whitespace-normal py-3 text-start"><Code2 className="shrink-0 size-4" />بعد المرحلة 11 · التحقق والحفظ والتسليم</Button>
    </nav>
    <section aria-label="تفاصيل المرحلة" className="min-w-0 space-y-6">
      <header className="border-b border-border pb-4"><div className="mb-2 flex flex-wrap items-center gap-3"><span className="text-xs font-bold text-brand">{selected === 0 ? 'مسار التشغيل بعد الصياغة' : `المرحلة ${stage.n.toString().padStart(2, '0')}`}</span></div><h2 className="text-xl font-bold leading-relaxed">{stage.title}</h2></header>
      <div><h3 className="mb-2 text-sm font-bold text-brand">الفلسفة</h3><p className="text-sm leading-7">{stage.philosophy}</p></div>
      <div className="grid gap-5 border-y border-border py-4 sm:grid-cols-2"><Fields title="المدخلات" values={stage.inputs} /><Fields title="المخرجات" values={stage.outputs} /></div>
      <div><h3 className="mb-3 text-base font-bold">مكونات المرحلة {stage.n === 1 || stage.n === 3 ? '· تعمل بالتوازي' : ''}</h3>
        <div className={cn('grid gap-3', (stage.n === 1 || stage.n === 3) && 'sm:grid-cols-2')}>{stage.components.map(c => {
          const saved = data.prompts.find(p => p.component === c.key);
          return <article key={c.key} className="min-w-0 rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-start gap-2">{c.prompt ? <Bot className="mt-1 size-4 shrink-0 text-brand" /> : <Database className="mt-1 size-4 shrink-0 text-gold-ink" />}<h4 className="text-sm font-bold leading-6">{c.title}</h4></div>
            <p className="mb-4 text-sm leading-7">{c.how}</p>
            {EXTRACTION_RULES[c.key] && <div className="mb-4 border-s-2 border-border ps-3"><h5 className="text-sm font-bold">معايير الاستخراج الملزمة · تضاف للتعليمات المحفوظة</h5><p className="mt-2 text-sm leading-7">{EXTRACTION_RULES[c.key]}</p></div>}
            <div className="space-y-4"><Fields title="مدخلات المكوّن" values={c.inputs} /><Fields title="مخرجات المكوّن" values={c.outputs} /></div>
            {c.prompt && <div className="mt-4"><PromptEditor key={`${c.key}-${saved?.updated_at ?? 'default'}`} component={c} scope={scope} prompt={saved?.prompt ?? c.prompt} attachments={parseAttachments(saved?.attachments)} editable={editable} saving={saving} onSave={onSavePrompt} /></div>}
          </article>;
        })}</div>
      </div>
    </section>
  </div>;
}