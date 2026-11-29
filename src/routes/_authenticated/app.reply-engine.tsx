import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { accountQuery } from '@/lib/account';
import { useScope } from '@/lib/scope';
import { engine2Query, useEngine2Live } from '@/lib/engine2';
import { saveEngine2Prompt } from '@/lib/engine2.functions';
import { Engine2Inspector } from '@/components/app/engine2-inspector';
import { ReplyEngineToggle } from '@/components/app/reply-engine-toggle';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/app/states';
import type { Attachment } from '@/core/media';

export const Route = createFileRoute('/_authenticated/app/reply-engine')({
  head: () => ({ meta: [
    { title: 'محرك الردود الآلي — Modrator' },
    { name: 'description', content: 'معمارية الرد الآلي ذات الإحدى عشرة مرحلة ومكوناتها وتعليمات الذكاء الاصطناعي.' },
    { property: 'og:title', content: 'محرك الردود الآلي — Modrator' },
    { property: 'og:description', content: 'مخطط مراحل الرد الآلي ومكوناتها ومصادرها وتعليماتها.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace) await context.queryClient.ensureQueryData(engine2Query({ workspaceId: account.activeWorkspace.id, system: account.activeSystem }));
  },
  component: EnginePage,
});

function EnginePage() {
  const scope = useScope();
  const args = { workspaceId: scope.workspaceId, system: scope.system };
  const qc = useQueryClient();
  const { data, refetch, isFetching } = useSuspenseQuery(engine2Query(scope));
  const editable = ['owner', 'admin'].includes(scope.role);
  useEngine2Live(scope);
  const save = useServerFn(saveEngine2Prompt);
  const refresh = () => qc.invalidateQueries({ queryKey: ['engine2', scope.workspaceId, scope.system] });
  const prompts = useMutation({ mutationFn: (input: { component: string; prompt: string; attachments: Attachment[] }) => save({ data: { ...args, ...input } }), onSuccess: () => { void refresh(); toast.success('تم حفظ التعليمات'); }, onError: e => toast.error(e.message) });
  return <div dir="rtl" className="min-w-0 space-y-6">
    <PageHeader title="معمارية الرد الآلي" subtitle={`المعمارية المستقلة · 11 مرحلة · إصدار ${data.version}`} action={<Button size="icon" variant="outline" title="تحديث المخطط" aria-label="تحديث المخطط" onClick={() => void refetch()} disabled={isFetching}><RefreshCw className={isFetching ? 'motion-safe:animate-spin' : ''} /></Button>} />
    <ReplyEngineToggle engine="engine2" />
    <Engine2Inspector data={data} scope={scope} editable={editable} saving={prompts.isPending} onSavePrompt={(component, prompt, attachments) => prompts.mutate({ component, prompt, attachments })} />
  </div>;
}