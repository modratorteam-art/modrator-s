import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { useScope } from '@/lib/scope';
import { storePoliciesQuery, useStorePolicyActions } from '@/lib/store-policies';
import { AccordionBox } from './accordion-box';
import { ErrorState, Field, LoadingState } from './states';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
export function ResponseTone() {
  const s = useScope();
  const q = useQuery(storePoliciesQuery(s.workspaceId));
  const { saveTone } = useStorePolicyActions(s.workspaceId);
  const [tone, setTone] = useState('');
  useEffect(() => { setTone(q.data?.policies.tone ?? ''); }, [q.data?.policies.tone, s.workspaceId]);
  return <AccordionBox title="أسلوب ونبرة الرد">
    {q.isLoading ? <LoadingState rows={1} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> :
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); saveTone.mutate(tone, { onSuccess: () => toast.success('تم حفظ أسلوب الرد'), onError: e => toast.error(e.message) }); }}>
        <Field label="أسلوب ونبرة الرد"><Textarea aria-label="أسلوب ونبرة الرد" className="min-h-36" value={tone} maxLength={6000} disabled={s.role !== 'owner' && s.role !== 'admin'} onChange={e => setTone(e.target.value)} /></Field>
        {(s.role === 'owner' || s.role === 'admin') && <Button type="submit" disabled={saveTone.isPending}><Save className="size-4" />حفظ أسلوب الرد</Button>}
      </form>}
  </AccordionBox>;
}
