type SubsectionRef = { section_id: string; subsection_name: string; subsection_id: string };

/** Reuse only the same named subsection in the same section; never borrow a sibling's id. */
export function subsectionId(
  item: SubsectionRef,
  index: readonly SubsectionRef[],
  generate: () => string = () => `sub_${crypto.randomUUID().slice(0, 8)}`,
): string {
  const name = item.subsection_name.trim();
  if (!name) return "";
  const siblings = index.filter((entry) => entry.section_id === item.section_id);
  const known = siblings.find((entry) => entry.subsection_name.trim() === name && entry.subsection_id.trim());
  if (known) return known.subsection_id;
  const candidate = item.subsection_id.trim();
  if (candidate && !siblings.some((entry) => entry.subsection_id === candidate && entry.subsection_name.trim() !== name)) return candidate;
  let id = generate();
  while (siblings.some((entry) => entry.subsection_id === id)) id = generate();
  return id;
}