import { expect, it } from 'vitest';
import { guidance2Schema, verifyConditionScope } from './sources';
const ownId = '00000000-0000-4000-8000-000000000001';
it('requires at least one linked reply condition', () => expect(() => guidance2Schema.parse({customer_trigger:'سؤال',reply_text:'رد',condition_ids:[]})).toThrow());
it('rejects a condition outside the scoped database results', () => expect(() => verifyConditionScope([ownId], [{id:'other'}])).toThrow());
it('keeps only unique linked conditions', () => expect(guidance2Schema.parse({customer_trigger:'سؤال',reply_text:'رد',condition_ids:[ownId,ownId]}).condition_ids).toEqual([ownId]));