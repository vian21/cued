import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from './history';
import { idFactory, minPlayedBars } from './project';
import { DEFAULT_SET_TEMPO, type Gap, type SetDoc, audioTrackOf, createSet, normalizeSet } from './set';
import { guideSchedule, setGuideSchedule } from './guides';
import { playedBars } from './projection';
import { itemAt, projectSet, songAt, sourceAt, sourceNear } from './setProjection';
import { beatToSec, constantTempo } from './tempo';

const run = (actions: HistoryAction[], h: History = initialHistory(createSet('set', 'Sunday', idFactory('t')))) => actions.reduce(historyReducer, h);

// Two Songs at 120 bpm (2 s per bar): A is 8 bars, B is 4 bars at 60 bpm. Each is one Verse, so each gets a 1-bar pre-roll.
const songs: HistoryAction[] = [
  { type: 'song/insert', songId: 'A', title: 'A', durationSec: 16, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'a' },
  { type: 'section/setType', songId: 'A', sectionId: 'a.0', sectionType: 'verse' },
  { type: 'song/insert', songId: 'B', title: 'B', durationSec: 16, tempo: constantTempo(60), source: { kind: 'demo' }, idSeed: 'b' },
  { type: 'section/setType', songId: 'B', sectionId: 'b.0', sectionType: 'verse' },
];

describe('Set', () => {
  it('starts with the standard Tracks and no Songs', () => {
    const set = createSet('s', '  ', idFactory('t'));
    expect(set.title).toBe('Untitled Set');
    expect(set.tracks.map((t) => t.kind)).toEqual(['audio', 'metronome', 'guide', 'drone']);
    expect(projectSet(set).totalBeats).toBe(0);
    expect(projectSet(set).tempo.segments[0]?.bpm).toBe(120);
  });

  it('plays Songs back to back, each with its own pre-roll and tempo', () => {
    const sp = projectSet(run(songs).present);
    // A: 1-bar pre-roll + 8 bars = 36 beats. B: 1-bar pre-roll + 4 bars = 20 beats.
    expect(sp.songs.map((s) => [s.songId, s.startBeat, s.endBeat])).toEqual([['A', 0, 36], ['B', 36, 56]]);
    expect(sp.tempo.segments.map((s) => [s.startBeat, s.bpm])).toEqual([[0, 120], [36, 60]]);
    expect(beatToSec(sp.tempo, 56)).toBe(18 + 20);
    expect(sourceAt(sp, 40)).toEqual({ songId: 'B', sourceBeat: 0 });
    expect(itemAt(sp, 41)).toMatchObject({ songId: 'B', atBeat: 1 });
  });

  it('adds a Gap in bars at the previous tempo, or in seconds as one bar', () => {
    let sp = projectSet(run([...songs, { type: 'song/setGap', songId: 'B', gap: { unit: 'bars', value: 2 } }]).present);
    expect(sp.songs[1]).toMatchObject({ gapStartBeat: 36, startBeat: 44 });
    expect(songAt(sp, 38)?.songId).toBe('B');
    expect(sourceNear(sp, 38)).toEqual({ songId: 'B', sourceBeat: 0 });

    sp = projectSet(run([...songs, { type: 'song/setGap', songId: 'B', gap: { unit: 'sec', value: 5 } }]).present);
    expect(sp.songs[1]!.startBeat).toBe(40);
    expect(beatToSec(sp.tempo, 40) - beatToSec(sp.tempo, 36)).toBeCloseTo(5);
  });

  it('places guides per Song, clicks through Gaps in bars, and pauses for Gaps in seconds', () => {
    const clicksOf = (gap: Gap) => {
      const set = run([...songs, { type: 'song/setGap', songId: 'B', gap }]).present;
      const sp = projectSet(set);
      const events = setGuideSchedule(set, sp);
      return { set, sp, events, clicks: events.filter((e) => e.lane === 'metronome').map((e) => (e as { outBeat: number }).outBeat) };
    };
    const bars = clicksOf({ unit: 'bars', value: 2 });
    expect(bars.clicks).toHaveLength(36 + 8 + 20);
    const guides = bars.events.filter((e) => e.lane === 'guide');
    expect(guides.some((e) => 'outBeat' in e && e.outBeat >= 36 && e.outBeat < 44)).toBe(false);
    const songA = guideSchedule(bars.set.songs['A']!.song, bars.sp.songs[0]!.local).filter((e) => e.lane === 'guide');
    expect(songA.length).toBe(guides.filter((e) => 'outBeat' in e && e.outBeat < 36).length);

    const sec = clicksOf({ unit: 'sec', value: 5 });
    expect(sec.clicks).toHaveLength(36 + 20);
    expect(sec.clicks.some((b) => b >= 36 && b < 40)).toBe(false);
  });

  it('reorders Songs, and adds or removes any kind of Track', () => {
    const h = run([...songs, { type: 'song/move', songId: 'B', toIndex: 0 }]);
    expect(h.present.order.map((e) => e.songId)).toEqual(['B', 'A']);
    const audio = h.present.tracks[0]!;
    expect(run([{ type: 'track/remove', trackId: audio.id }], h).present.tracks.some((t) => t.kind === 'audio')).toBe(false);
    for (const kind of ['audio', 'guide', 'drone'] as const) {
      const added = run([{ type: 'track/add', kind, idSeed: kind }], h);
      expect(added.present.tracks.filter((t) => t.kind === kind)).toHaveLength(2);
    }
  });

  it('moves a recording to another Audio Track', () => {
    const h = run([...songs, { type: 'track/add', kind: 'audio', idSeed: 'x' }]);
    const second = h.present.tracks[h.present.tracks.length - 1]!;
    const moved = run([{ type: 'song/setAudioTrack', songId: 'A', trackId: second.id }], h).present;
    expect(audioTrackOf(moved, moved.songs['A']!.song)).toBe(second.id);
    expect(audioTrackOf(moved, moved.songs['B']!.song)).toBe(h.present.tracks[0]!.id);
    // Only Audio Tracks take recordings.
    const click = h.present.tracks.find((t) => t.kind === 'metronome')!;
    expect(run([{ type: 'song/setAudioTrack', songId: 'A', trackId: click.id }], h)).toBe(h);
  });

  it('moves one region (Arrangement item) to another Audio Track', () => {
    const base = run([...songs, { type: 'track/add', kind: 'audio', idSeed: 'x' }]);
    const first = base.present.tracks[0]!.id;
    const second = base.present.tracks[base.present.tracks.length - 1]!.id;
    const [only] = base.present.songs['A']!.arrangement.items;
    const h = run([{ type: 'item/duplicate', songId: 'A', itemId: only!.id, toIndex: 1, idSeed: 'd' }], base);
    const [a0, a1] = h.present.songs['A']!.arrangement.items;
    const trackOf = (s: SetDoc, i: number) => audioTrackOf(s, s.songs['A']!.song, s.songs['A']!.arrangement.items[i]);

    const moved = run([{ type: 'item/setAudioTrack', songId: 'A', itemId: a1!.id, trackId: second }], h).present;
    expect([trackOf(moved, 0), trackOf(moved, 1)]).toEqual([first, second]);
    expect(audioTrackOf(moved, moved.songs['B']!.song)).toBe(first);
    // Back on the Song's Track, the item follows the Song again.
    const back = run([{ type: 'item/setAudioTrack', songId: 'A', itemId: a1!.id, trackId: first }], { ...h, present: moved }).present;
    expect(back.songs['A']!.arrangement.items[1]!.audioTrackId).toBeUndefined();
    // Moving the Song takes every item with it.
    const all = run([{ type: 'song/setAudioTrack', songId: 'A', trackId: first }], { ...h, present: moved }).present;
    expect([trackOf(all, 0), trackOf(all, 1)]).toEqual([first, first]);
    // Only Audio Tracks take audio; the item's current Track is a no-op.
    const click = h.present.tracks.find((t) => t.kind === 'metronome')!;
    expect(run([{ type: 'item/setAudioTrack', songId: 'A', itemId: a0!.id, trackId: click.id }], h)).toBe(h);
    expect(run([{ type: 'item/setAudioTrack', songId: 'A', itemId: a0!.id, trackId: first }], h)).toBe(h);
  });

  it('creates a Song without a recording, at the tempo given, that keeps its bars through tempo changes', () => {
    const h = run([{ type: 'song/create', songId: 'N', title: 'New', bars: 8, tempo: constantTempo(90, 3), key: 'G', idSeed: 'n' }]);
    const song = h.present.songs['N']!.song;
    expect(song).toMatchObject({ audioId: null, source: { kind: 'none' }, key: 'G', startBeat: 0, endBeat: 24 });
    // Nothing is marked yet: one unmarked Section, so no Count-In and no pre-roll.
    expect(song.sections).toEqual([{ id: 'n.0', startBeat: 0, type: null, name: '' }]);
    expect(projectSet(h.present).songs[0]).toMatchObject({ startBeat: 0, endBeat: 24 });
    expect(projectSet(h.present).countIns).toEqual([]);
    const cut = run([{ type: 'cut/add', songId: 'N', beat: 12, idSeed: 'c' }, { type: 'song/setTempo', songId: 'N', tempo: constantTempo(140, 3) }], h).present;
    expect(cut.songs['N']!.song.sections.map((s) => s.startBeat)).toEqual([0, 12]);
    // Its length is free: the end moves past where a recording would stop.
    const longer = run([{ type: 'song/trim', songId: 'N', edge: 'end', beat: 96, idSeed: 't' }], h).present.songs['N']!.song;
    expect(longer.endBeat).toBe(96);
  });

  it('marks a Section inside an unmarked stretch, cutting around it', () => {
    const h = run([{ type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' }]);
    const mark = (beat: number, sectionType: 'verse' | 'chorus', seed: string, songId = 'N'): HistoryAction => ({ type: 'section/mark', songId, beat, bars: 8, sectionType, idSeed: seed });
    // Without a recording, a new Section starts where the unmarked stretch does: no empty space before it.
    const verse = run([mark(16, 'verse', 'm')], h);
    expect(verse.present.songs['N']!.song.sections.map((x) => [x.startBeat, x.type, x.name])).toEqual([[0, 'verse', 'Verse'], [32, null, '']]);
    const chorus = run([mark(56, 'chorus', 'c')], verse).present;
    expect(chorus.songs['N']!.song.sections.map((x) => [x.startBeat, x.type])).toEqual([[0, 'verse'], [32, 'chorus']]);
    // The Chorus Count-In is the last bar of the Verse.
    expect(projectSet(chorus).countIns.map((c) => [c.outStartBeat, c.lengthBeats])).toEqual([[0, 4], [32, 4]]);
    // Marking is only for unmarked stretches.
    expect(run([mark(20, 'chorus', 'x')], verse).present).toStrictEqual(verse.present);
    // The whole history step undoes in one go.
    expect(historyReducer(verse, { type: 'history/undo' }).present).toBe(h.present);
    // With a recording, the Section starts where it was marked.
    const rec = run([{ type: 'song/insert', songId: 'R', title: 'R', durationSec: 40, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'r' }, mark(16, 'verse', 'v', 'R')]).present;
    expect(rec.songs['R']!.song.sections.map((x) => [x.startBeat, x.type])).toEqual([[0, null], [16, 'verse'], [48, null]]);
  });

  it('resizes a Section: later Sections move with it without a recording', () => {
    const h = run([
      { type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' },
      { type: 'section/mark', songId: 'N', beat: 0, bars: 4, sectionType: 'verse', idSeed: 'v' },
      { type: 'section/mark', songId: 'N', beat: 16, bars: 4, sectionType: 'chorus', idSeed: 'c' },
    ]);
    const song = () => h.present.songs['N']!.song;
    const [verse, chorus, tail] = song().sections;
    expect(song().sections.map((x) => x.startBeat)).toEqual([0, 16, 32]);
    const resize = (sectionId: string, edge: 'start' | 'end', beat: number): HistoryAction => ({ type: 'section/resize', songId: 'N', sectionId, edge, beat, idSeed: 'r' });
    // Longer Verse: the Chorus keeps its length and moves later, and so does the Song end.
    const longer = run([resize(verse!.id, 'end', 24)], h).present.songs['N']!.song;
    expect([longer.sections.map((x) => x.startBeat), longer.endBeat]).toEqual([[0, 24, 40], 72]);
    // The Chorus end against the unmarked tail takes its space, and absorbs it at its end.
    expect(run([resize(chorus!.id, 'end', 40)], h).present.songs['N']!.song.sections.map((x) => x.startBeat)).toEqual([0, 16, 40]);
    const absorbed = run([resize(chorus!.id, 'end', 64)], h).present.songs['N']!.song;
    expect([absorbed.sections.map((x) => [x.startBeat, x.type]), absorbed.endBeat]).toEqual([[[0, 'verse'], [16, 'chorus']], 64]);
    expect(absorbed.sections.some((x) => x.id === tail!.id)).toBe(false);
    // A start edge against an unmarked Section absorbs it, keeping this Section's type and name.
    const gap = run([resize(verse!.id, 'end', 12)], run([{ type: 'cut/add', songId: 'N', beat: 12, idSeed: 'g' }], h));
    expect(gap.present.songs['N']!.song.sections.map((x) => [x.startBeat, x.type])).toEqual([[0, 'verse'], [12, 'verse'], [16, 'chorus'], [32, null]]);
  });

  it('keeps a Song when its only Section is deleted: the Section is unmarked instead', () => {
    const h = run([
      { type: 'song/create', songId: 'N', title: 'New', bars: 8, tempo: constantTempo(100), key: null, idSeed: 'n' },
      { type: 'section/mark', songId: 'N', beat: 0, bars: 8, sectionType: 'verse', idSeed: 'v' },
    ]);
    const item = h.present.songs['N']!.arrangement.items[0]!;
    expect(h.present.songs['N']!.arrangement.items).toHaveLength(1);
    const repeated = run([{ type: 'item/update', songId: 'N', itemId: item.id, patch: { repeats: 4 } }], h);
    const deleted = run([{ type: 'item/remove', songId: 'N', itemId: item.id }], repeated).present.songs['N']!;
    expect(deleted.song.sections.map((x) => x.type)).toEqual([null]);
    expect(deleted.arrangement.items).toMatchObject([{ id: item.id, repeats: 1 }]);
    expect(projectSet(run([{ type: 'item/remove', songId: 'N', itemId: item.id }], repeated).present).songs[0]).toMatchObject({ startBeat: 0, endBeat: 32 });
    // Nothing left to delete in an unmarked Song.
    const again = run([{ type: 'item/remove', songId: 'N', itemId: item.id }], run([{ type: 'item/remove', songId: 'N', itemId: item.id }], repeated));
    expect(again.present.songs['N']!.arrangement.items).toHaveLength(1);
  });

  it('saves the Section settings in one undo step', () => {
    const h = run([
      { type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' },
      { type: 'section/mark', songId: 'N', beat: 0, bars: 4, sectionType: 'verse', idSeed: 'v' },
      { type: 'section/mark', songId: 'N', beat: 16, bars: 4, sectionType: 'chorus', idSeed: 'c' },
    ]);
    const verse = h.present.songs['N']!.song.sections[0]!;
    const edited = run([{ type: 'section/edit', songId: 'N', sectionId: verse.id, name: 'Verse 1', sectionType: 'pre-chorus', bars: 6, idSeed: 'e' }], h);
    expect(edited.present.songs['N']!.song.sections.map((x) => [x.startBeat, x.type, x.name])).toEqual([[0, 'pre-chorus', 'Verse 1'], [24, 'chorus', 'Chorus'], [40, null, '']]);
    expect(historyReducer(edited, { type: 'history/undo' }).present).toBe(h.present);
  });

  it('saves the Song settings in one undo step', () => {
    const h = run([{ type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' }]);
    const edited = run([{ type: 'song/edit', songId: 'N', title: 'Renamed', key: 'E', opening: { bpm: 72, beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' }, bars: 10, idSeed: 'e' }], h);
    const song = edited.present.songs['N']!.song;
    expect(song).toMatchObject({ title: 'Renamed', key: 'E', endBeat: 70 });
    expect(song.tempo.segments).toEqual([{ startBeat: 0, bpm: 72, beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' }]);
    expect(historyReducer(edited, { type: 'history/undo' }).present).toBe(h.present);
  });

  describe('the length of a Song without a recording', () => {
    // An 8-bar Intro and its copy (a Section of its own), then 8 unmarked bars.
    const blank = run([
      { type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' },
      { type: 'section/mark', songId: 'N', beat: 0, bars: 8, sectionType: 'intro', idSeed: 'm' },
    ]);
    const intro = blank.present.songs['N']!.arrangement.items[0]!.id;
    const h = run([{ type: 'item/duplicate', songId: 'N', itemId: intro, toIndex: 1, idSeed: 'd' }], blank);
    const played = (x: History) => playedBars(x.present.songs['N']!.song, x.present.songs['N']!.arrangement);
    const setLength = (bars: number, from = h) => run([{ type: 'song/setLength', songId: 'N', bars, idSeed: 'l' }], from);
    const sections = (x: History) => x.present.songs['N']!.song.sections.map((s) => [s.type, s.startBeat]);

    it('counts every repeat', () => {
      expect(played(h)).toBe(24);
    });

    it('grows and shrinks the unmarked bars at the end', () => {
      expect(played(setLength(30))).toBe(30);
      expect(setLength(30).present.songs['N']!.song.endBeat).toBe(120);
      expect(played(setLength(20))).toBe(20);
      expect(sections(setLength(20))).toEqual([['intro', 0], ['intro', 32], [null, 64]]);
    });

    it('drops the unmarked bars but never cuts a marked Section', () => {
      expect(sections(setLength(16))).toEqual([['intro', 0], ['intro', 32]]);
      expect(played(setLength(1))).toBe(16);
      expect(setLength(1).present.songs['N']!.arrangement.items).toHaveLength(2);
    });

    it('adds unmarked bars after a marked last item, never more of the Section', () => {
      const marked = setLength(16);
      const longer = setLength(20, marked);
      expect(sections(longer)).toEqual([['intro', 0], ['intro', 32], [null, 64]]);
      expect(longer.present.songs['N']!.arrangement.items.map((i) => i.extensionBars)).toEqual([0, 0, 0]);
      expect(played(longer)).toBe(20);
      expect(sections(setLength(16, longer))).toEqual([['intro', 0], ['intro', 32]]);
    });

    it('takes back the last item\'s extension first', () => {
      const marked = setLength(16);
      const last = marked.present.songs['N']!.arrangement.items[1]!.id;
      const extended = run([{ type: 'item/update', songId: 'N', itemId: last, patch: { extensionBars: 4 } }], marked);
      expect(played(extended)).toBe(20);
      expect(played(setLength(10, extended))).toBe(16);
    });

    it('needs the bars of every marked Section', () => {
      const min = (x: History) => minPlayedBars(x.present.songs['N']!.song, x.present.songs['N']!.arrangement);
      expect(min(h)).toBe(16);
      expect(min(setLength(40))).toBe(16);
      const unmarked = run([{ type: 'song/create', songId: 'N', title: 'New', bars: 16, tempo: constantTempo(100), key: null, idSeed: 'n' }]);
      expect(min(unmarked)).toBe(1);
    });
  });

  it('drones an empty Set in the Set key, and new Songs start in it', () => {
    const h = run([{ type: 'set/setKey', key: 'E' }]);
    const sp = projectSet(h.present);
    expect(setGuideSchedule(h.present, sp, 128).filter((e) => e.lane === 'drone')).toEqual([{ lane: 'drone', startBeat: 0, endBeat: 128, root: 'E' }]);
    // A recording starts in the Set key, so the Drone carries on over it.
    const withSong = run([{ type: 'song/insert', songId: 'A', title: 'A', durationSec: 16, tempo: constantTempo(120), source: { kind: 'demo' }, idSeed: 'a' }], h).present;
    expect(withSong.songs['A']!.song.key).toBe('E');
    const drones = setGuideSchedule(withSong, projectSet(withSong)).filter((e) => e.lane === 'drone');
    expect(drones).toEqual([{ lane: 'drone', startBeat: 0, endBeat: 32, root: 'E' }]);
    expect(normalizeSet({ ...h.present, key: undefined } as unknown as SetDoc).key).toBeNull();
  });

  it('keeps a Set tempo for an empty Set', () => {
    const h = run([{ type: 'set/setTempo', tempo: { bpm: 96, beatsPerBar: 6 } }]);
    expect(projectSet(h.present).tempo.segments[0]).toMatchObject({ bpm: 96, beatsPerBar: 6 });
    expect(normalizeSet({ ...h.present, tempo: undefined } as unknown as SetDoc).tempo).toEqual(DEFAULT_SET_TEMPO);
  });
});

describe('Song boundaries', () => {
  const cut: HistoryAction = { type: 'cut/add', songId: 'A', beat: 16, idSeed: 'c' };

  it('splits a Song in two over the same recording', () => {
    const h = run([...songs, cut, { type: 'song/split', songId: 'A', beat: 24, newSongId: 'A2', idSeed: 's' }]);
    const { order, songs: docs } = h.present;
    expect(order.map((e) => e.songId)).toEqual(['A', 'A2', 'B']);
    expect([docs['A']!.song.startBeat, docs['A']!.song.endBeat]).toEqual([0, 24]);
    expect([docs['A2']!.song.startBeat, docs['A2']!.song.endBeat]).toEqual([24, 32]);
    expect(docs['A2']!.song.audioId).toBe('A');
    expect(docs['A2']!.song.title).toBe('A (2)');
    // The cut at 24 was made first; each Song keeps the items for its Sections.
    expect(docs['A']!.arrangement.items).toHaveLength(2);
    expect(docs['A2']!.arrangement.items).toHaveLength(1);
    expect(run([{ type: 'history/undo' }], h).present).toStrictEqual(run([...songs, cut]).present);
  });

  it('moves the Song start and end, dropping Sections left outside', () => {
    let h = run([...songs, cut, { type: 'song/trim', songId: 'A', edge: 'start', beat: 20, idSeed: 't' }]);
    let a = h.present.songs['A']!;
    expect(a.song.startBeat).toBe(20);
    expect(a.song.sections.map((s) => s.startBeat)).toEqual([20]);
    expect(a.arrangement.items).toHaveLength(1);
    expect(h.notice).toEqual({ kind: 'songTrimmed', edge: 'start', itemsRemoved: 1 });

    h = run([{ type: 'song/trim', songId: 'A', edge: 'end', beat: 99, idSeed: 'u' }], h);
    expect(h.present.songs['A']!.song.endBeat).toBe(32); // clamped to the recording

    h = run([...songs, { type: 'song/trim', songId: 'A', edge: 'end', beat: 12, idSeed: 'v' }]);
    a = h.present.songs['A']!;
    expect([a.song.startBeat, a.song.endBeat]).toEqual([0, 12]);
  });
});
