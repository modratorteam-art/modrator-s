// Pure: a short human-readable sentence describing a merge-info entry, used when no human text was saved.
type Info = { info_name?: string | null; info_value?: string | null; use_when?: string | null; do_not_use_when?: string | null; usage_conditions?: string | null; use_with_whom?: string | null };
export function humanSummary(i: Info): string {
  const parts = [`${(i.info_name ?? "").trim()}: ${(i.info_value ?? "").trim()}`.replace(/^:\s*|:\s*$/g, "")];
  if (i.use_when?.trim()) parts.push(`بتتقال لما ${i.use_when.trim()}`);
  if (i.do_not_use_when?.trim()) parts.push(`ومتتقالش لما ${i.do_not_use_when.trim()}`);
  if (i.usage_conditions?.trim()) parts.push(`بشرط ${i.usage_conditions.trim()}`);
  if (i.use_with_whom?.trim()) parts.push(`مع ${i.use_with_whom.trim()}`);
  return parts.filter(Boolean).join("، ");
}
/** Text sent to the card pipeline when the owner rewrites one entry's human text. */
export function reprocessText(i: { info_name: string; info_id: string; section_name: string }, text: string): string {
  return `تعديل على المعلومة الموجودة «${i.info_name}» (المعرّف ${i.info_id}) في قسم «${i.section_name}». الوصف الجديد لها:\n${text.trim()}`;
}
