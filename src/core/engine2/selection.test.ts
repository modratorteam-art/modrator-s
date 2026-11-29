import { describe, expect, it } from 'vitest';
import { nextEngine, selectedEngine, selectionMatches, draftSelectionMatches } from './selection';
describe('single automatic reply engine', () => {
  it('defaults only to the approved eleven-stage engine', () => expect(selectedEngine(null)).toBe('engine2'));
  it('activates the only engine', () => expect(nextEngine('off', 'engine2', true)).toBe('engine2'));
  it('can stop automatic replies', () => expect(nextEngine('engine2', 'engine2', false)).toBe('off'));
  it('fails closed on any unsupported engine value', () => expect(selectedEngine('retired')).toBe('off'));
  it('rejects older work after stopping and restarting', () => {
    expect(selectionMatches({ active_reply_engine: 'engine2', reply_engine_revision: 'new' }, 'engine2', 'old')).toBe(false);
    expect(selectionMatches({ active_reply_engine: 'engine2', reply_engine_revision: 'new' }, 'engine2', 'new')).toBe(true);
  });
  it('does not send automatic replies while stopped', () => expect(draftSelectionMatches('engine','engine2:run',{ engine: 'engine2', revision: 'r' },{active_reply_engine:'off',reply_engine_revision:'r'})).toBe(false));
  it('rejects saved drafts from any retired source', () => expect(draftSelectionMatches('engine','retired',{engine:'retired',revision:'r'},{active_reply_engine:'engine2',reply_engine_revision:'r'})).toBe(false));
  it('requires a matching run revision for delivery', () => expect(draftSelectionMatches('engine','engine2:run',{engine:'engine2',revision:'old'},{active_reply_engine:'engine2',reply_engine_revision:'new'})).toBe(false));
  it('does not block explicit human replies while stopped', () => expect(draftSelectionMatches('manual',null,[],{active_reply_engine:'off',reply_engine_revision:'r'})).toBe(true));
});
