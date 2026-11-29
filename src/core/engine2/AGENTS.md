# Independent reply engine
- Keep the eleven-stage pipeline independent from existing engines; reuse only verified record executors, because this architecture must not replace the live reply paths.
- The visual inspector reads architecture definitions and saved prompts only; standalone execution APIs and history UI are removed, while automatic run/step persistence stays intact because live replies depend on it.
- Route incoming events by the single persisted engine selector and fence action/delivery with its revision, because switching engines must invalidate older work instead of sending both replies.
- Read axes directly from ai_table and official status/draft from code_table.customer_records.conversation; fetch id/name index at stage 6 only, because related_index duplicated existing sources.
- Append extraction contracts to saved owner prompts and validate category membership, because classifications must reference scoped conditions without replacing owner instructions.