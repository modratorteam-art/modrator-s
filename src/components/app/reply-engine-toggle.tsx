import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Power } from 'lucide-react';
import { toast } from 'sonner';
import { useScope } from '@/lib/scope';
import { replyEngineSelectionQuery } from '@/lib/reply-engine-selection';
import { setReplyEngineSelection } from '@/lib/reply-engine-selection.functions';
import { Switch } from '@/components/ui/switch';

export function ReplyEngineToggle() {
  const scope = useScope();
  const qc = useQueryClient();
  const q = useQuery(replyEngineSelectionQuery(scope));
  const set = useServerFn(setReplyEngineSelection);
  const mutation = useMutation({ mutationFn: (enabled: boolean) => set({ data: { workspaceId: scope.workspaceId, system: scope.system, enabled } }), onSuccess: async () => {
    await qc.invalidateQueries({ queryKey: ['reply-engine-selection', scope.workspaceId, scope.system] });
    await qc.invalidateQueries({ queryKey: ['settings', scope.workspaceId, scope.system] });
    toast.success('تم حفظ حالة المحرك');
  }, onError: e => toast.error(e.message) });
  const active = q.data?.active_reply_engine === 'engine2';
  return <div className="flex flex-wrap items-center gap-3 border-y border-border py-4">
    <Power className={active ? 'size-5 text-success' : 'size-5 text-muted-foreground'} />
    <label htmlFor="automatic-reply-engine" className="text-sm font-bold">{q.error ? 'تعذر قراءة حالة المحرك' : q.isLoading ? 'جارٍ قراءة الحالة…' : active ? 'المحرك نشط' : 'المحرك متوقف'}</label>
    <Switch id="automatic-reply-engine" aria-label="تشغيل وإيقاف محرك الرد الآلي" checked={active} disabled={q.isLoading || !!q.error || mutation.isPending || !['owner', 'admin'].includes(scope.role)} onCheckedChange={enabled => mutation.mutate(enabled)} />
  </div>;
}