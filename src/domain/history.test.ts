import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from './history';
import { idFactory } from './project';
import { projectArrangement } from './projection';
import { createSet } from './set';
import { constantTempo } from './tempo';

const run = (actions: HistoryAction[], h: History = initialHistory(createSet('set', 'Sunday', idFactory('t')))) => actions.reduce(historyReducer, h);
const doc = (h: History) => h.present.songs['song']!;

describe('project reducer + history', () => {
  // The original prototype scenario: Verse, Chorus, Verse, Bridge, a repeated
  // Chorus, a Section Extension, then cut edits after arranging.
  const setup: HistoryAction[] = [
    { type: 'song/insert', songId: 'song', title: 'Demo', durationSec: 56, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'c' },
    { type: 'cut/add', songId: 'song', beat: 32, idSeed: 'a' },
    { type: 'cut/add', songId: 'song', beat: 64, idSeed: 'b' },
    { type: 'cut/add', songId: 'song', beat: 96, idSeed: 'd' },
  ];

  it('keeps the Arrangement in source order while the user cuts', () => {
    const h = run(setup);
    const { song, arrangement } = doc(h);
    expect(song.sections).toHaveLength(4);
    expect(arrangement.items.map((i) => i.sectionId)).toEqual(song.sections.map((s) => s.id));
    expect(h.notice).toMatchObject({ kind: 'sectionSplit', itemsUpdated: 1 });
  });

  it('survives cut edits after arranging and undoes them exactly', () => {
    let h = run(setup);
    const [verse, chorus] = doc(h).song.sections;
    h = run(
      [
        { type: 'section/setType', songId: 'song', sectionId: chorus!.id, sectionType: 'chorus' },
        { type: 'item/insert', songId: 'song', sectionId: chorus!.id, idSeed: 'e' },
        { type: 'item/update', songId: 'song', itemId: 'e.0', patch: { repeats: 2, extensionBars: 4 } },
      ],
      h,
    );
    const arranged = h.present;
    const beforeTotal = projectArrangement(doc(h).song, doc(h).arrangement).totalBeats;

    // Split the Chorus. Both uses of it become left/right pairs.
    h = run([{ type: 'cut/add', songId: 'song', beat: 48, idSeed: 'f' }], h);
    expect(h.notice).toEqual({ kind: 'sectionSplit', section: 'Chorus', itemsUpdated: 2 });
    const afterSplit = projectArrangement(doc(h).song, doc(h).arrangement);
    expect(afterSplit.totalBeats).toBe(beforeTotal);

    // Moving the Verse/Chorus cut only changes lengths.
    h = run([{ type: 'cut/move', songId: 'song', sectionId: chorus!.id, beat: 28 }], h);
    expect(doc(h).arrangement.items.length).toBe(afterSplit.placements.filter((p) => p.repeatIndex === 0 && p.kind === 'audio').length);

    // Undo both edits and get back exactly the arranged state.
    h = run([{ type: 'history/undo' }, { type: 'history/undo' }], h);
    expect(h.present).toBe(arranged);
    h = run([{ type: 'history/redo' }], h);
    expect(doc(h).song.sections).toHaveLength(5);
    expect(verse).toBeDefined();
  });

  it('records no history entry for an edit that changes nothing', () => {
    const h = run(setup);
    expect(run([{ type: 'cut/add', songId: 'song', beat: 32, idSeed: 'z' }], h)).toBe(h);
  });

  it('makes coalesced actions with the same key one undo step', () => {
    const tempo = (bpm: number) => ({ type: 'history/coalesce' as const, key: 'tap', action: { type: 'set/setTempo' as const, tempo: { bpm, beatsPerBar: 4 } } });
    const start = initialHistory(createSet('s', 'Set', idFactory('t')));
    const tapped = [tempo(100), tempo(110), tempo(118)].reduce(historyReducer, start);
    expect(tapped.present.tempo.bpm).toBe(118);
    expect(tapped.past).toHaveLength(1);
    expect(historyReducer(tapped, { type: 'history/undo' }).present).toBe(start.present);
    // A new key, or any other action in between, starts a new step.
    expect([tempo(90)].reduce(historyReducer, historyReducer(tapped, { type: 'set/rename', title: 'X' })).past).toHaveLength(3);
  });
});
