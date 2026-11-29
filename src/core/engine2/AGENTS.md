# Approved automatic reply engine
- The eleven-stage pipeline is the only reply architecture; record writes use record-actions.server.ts and pure engine2/execution.ts, because no retired engine dependency may remain.
- The visual inspector reads architecture definitions and saved prompts only; standalone execution APIs and history UI are removed, while automatic run/step persistence stays intact because live replies depend on it.
- Incoming events run executeEngine2 only when enabled; fence actions/delivery with the persisted revision, because stopping and restarting must invalidate older work.
- Read axes directly from ai_table and official status/draft from code_table.customer_records.conversation; fetch id/name index at stage 6 only, because related_index duplicated existing sources.
- Append extraction contracts to saved owner prompts and validate category membership, because classifications must reference scoped conditions without replacing owner instructions.