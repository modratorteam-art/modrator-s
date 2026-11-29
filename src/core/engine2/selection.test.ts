import { describe, expect, it } from 'vitest';
import { nextEngine, selectedEngine, selectionMatches, draftSelectionMatches, type ActiveReplyEngine } from './selection';
describe('owner-requested mutually exclusive activation', () => {
  it('turning on the new engine turns off the current engine', () => expect(nextEngine('legacy', 'engine2', true)).toBe('engine2'));
  it('turning on the current engine turns off the new engine', () => expect(nextEngine('engine2', 'legacy', true)).toBe('legacy'));
  it.each(['legacy', 'engine2'] as const)('turning off %s allows both engines to be off', engine => expect(nextEngine(engine, engine, false)).toBe('off'));
  it('turning off an already inactive engine does not turn off the other', () => expect(nextEngine('engine2', 'legacy', false)).toBe('engine2'));
  it('never selects both engines after any sequence of on/off controls', () => {
    let current: ActiveReplyEngine = 'legacy';
    for (const engine of ['engine2', 'legacy', 'engine2', 'legacy'] as const) {
      current = nextEngine(current, engine, true);
      expect(['legacy','engine2'].filter(e => selectedEngine(current) === e)).toEqual([engine]);
      current = nextEngine(current, engine, false);
      expect(current).toBe('off');
    }
  });
  it('rejects an in-flight run after switching away and back', () => {
    expect(selectionMatches({ active_reply_engine: 'engine2', reply_engine_revision: 'new' }, 'engine2', 'old')).toBe(false);
    expect(selectionMatches({ active_reply_engine: 'engine2', reply_engine_revision: 'new' }, 'engine2', 'new')).toBe(true);
  });
  it('does not send the inactive engine’s saved reply', () => expect(draftSelectionMatches('engine','engine2:run',{ engine: 'engine2', revision: 'r' },{active_reply_engine:'legacy',reply_engine_revision:'r'})).toBe(false));
  it('does not send a reply after the same engine was closed and restarted', () => expect(draftSelectionMatches('engine','reply_engine',{engine:'legacy',revision:'old'},{active_reply_engine:'legacy',reply_engine_revision:'new'})).toBe(false));
  it('does not block an explicit human reply while both engines are off', () => expect(draftSelectionMatches('manual',null,[],{active_reply_engine:'off',reply_engine_revision:'r'})).toBe(true));
});