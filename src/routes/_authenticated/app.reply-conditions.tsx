import { createFileRoute } from '@tanstack/react-router';
import { accountQuery } from '@/lib/account';
import { engine2SourcesQuery } from '@/lib/engine2-sources';
import { Engine2SourcesPage } from '@/components/app/engine2-sources';
export const Route = createFileRoute('/_authenticated/app/reply-conditions')({
  head: () => ({ meta: [
    { title: 'ضوابط وشروط الرد — Modrator' }, { name: 'description', content: 'ضوابط العميل والمنتج والطلب والمحادثة المستخدمة لاعتماد بطاقات التوجيه 2.' },
    { property: 'og:title', content: 'ضوابط وشروط الرد — Modrator' }, { property: 'og:description', content: 'إدارة الشروط المرتبطة بالمعلومات قبل اتخاذ القرار وصياغة رد العميل.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: async ({ context }) => { const a = await context.queryClient.ensureQueryData(accountQuery); if (a.activeWorkspace) await context.queryClient.ensureQueryData(engine2SourcesQuery({ workspaceId: a.activeWorkspace.id, system: a.activeSystem })); },
  component: () => <Engine2SourcesPage kind="condition" />,
});