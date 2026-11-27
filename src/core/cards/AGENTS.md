# Guidance-card processing
- Run stages 1–6 in order and mark the run done after stage 6 (the AI report stage was removed to save tokens/time); stages 2, 3 and 5 use scoped persisted prompts verbatim, without fallback prompts, so owner instructions remain authoritative.
- The merge page keeps human-text reprocessing separate from per-field executive report edits; report saves patch only the selected field or attachment list via scoped hooks, so manual changes never re-run AI or overwrite unrelated fields.
- Keep decision validation and read-back verification in the tested execution module, and persist actual per-decision results, so a proposed action is never presented as executed.
- New info lacking approved ids is created directly (known section reused by name, else system-generated ids) instead of becoming a review request, because owners must see processed info on the merge page.
- Subsection identifiers are resolved by the shared identifiers helper and enforced by an invoker-rights database trigger within workspace/system/section; reuse named siblings and register new batch entries immediately to prevent missing or competing identifiers.- On reprocessing, the origin entry is always added to the stage-4 match file (`buildMatchFile` originEntryId), because stage 3 can forget to request it and stage 5 then wrongly creates a duplicate.

- One guidance card yields exactly one information (`singleItem` folds extra stage-3 items into notes), because splitting a rule from its exception lost context.
