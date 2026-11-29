import { createFileRoute } from '@tanstack/react-router';
import { accountQuery } from '@/lib/account';
import { engine2SourcesQuery } from '@/lib/engine2-sources';
import { Engine2SourcesPage } from '@/components/app/engine2-sources';
export const Route = createFileRoute('/_authenticated/app/guidance2')({
  head: () => ({ meta: [
    { title: 'بطاقات التوجيه 2 — Modrator' }, { name: 'description', content: 'أسئلة العملاء وإجاباتها وضوابط استخدام المعلومات في محرك الردود المستقل.' },
    { property: 'og:title', content: 'بطاقات التوجيه 2 — Modrator' }, { property: 'og:description', content: 'بطاقات مرتبطة بضوابط الرد للمعمارية المستقلة ذات الإحدى عشرة مرحلة.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: async ({ context }) => { const a = await context.queryClient.ensureQueryData(accountQuery); if (a.activeWorkspace) await context.queryClient.ensureQueryData(engine2SourcesQuery({ workspaceId: a.activeWorkspace.id, system: a.activeSystem })); },
  component: () => <Engine2SourcesPage kind="card" />,
});