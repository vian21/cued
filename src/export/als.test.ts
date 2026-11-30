import { describe, expect, it } from 'vitest';
import { type History, type HistoryAction, historyReducer, initialHistory } from '../domain/history';
import { idFactory } from '../domain/project';
import { type SetDoc, type TrackKind, createSet } from '../domain/set';
import { projectSet } from '../domain/setProjection';
import { type TempoMap, beatToSec, constantTempo } from '../domain/tempo';
import { type AlsStem, alsFileName, liveBeatAt, liveSegments, timeSignatureCode, writeAls } from './als';

const run = (actions: HistoryAction[]): History => actions.reduce(historyReducer, initialHistory(createSet('set', 'Sunday', idFactory('t'))));

const sixEight: TempoMap = { originSec: 0, segments: [{ startBeat: 0, bpm: 180, beatsPerBar: 6, beatUnit: 8 }] };

/** A Song of one Verse; a 1-bar pre-roll comes before it. */
const verseSong = (id: string, tempo: TempoMap, durationSec: number): HistoryAction[] => [
  { type: 'song/insert', songId: id, title: id, durationSec, tempo, source: { kind: 'demo' }, idSeed: id.toLowerCase() },
  { type: 'section/setType', songId: id, sectionId: `${id.toLowerCase()}.0`, sectionType: 'verse' },
];

const RATE = 48000;
const stem = (name: string, kind: TrackKind, sec: number, mix = { volume: 1, pan: 0 }): AlsStem => ({
  name,
  kind,
  fileName: `${name}.wav`,
  frames: sec * RATE,
  sampleRate: RATE,
  fileSize: 44 + sec * RATE * 4,
  ...mix,
});

// ---- A small XML reader, strict enough to catch what Live would refuse --------------------

interface Node {
  name: string;
  attrs: Record<string, string>;
  children: Node[];
}

const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d+);)/;

function parseXml(text: string): Node {
  expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  const body = text.slice(text.indexOf('?>') + 2).trim();
  const root: Node = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  const tag = /<(\/?)([A-Za-z_][\w.-]*)((?:\s+[\w.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  let match: RegExpExecArray | null;
  let at = 0;
  while ((match = tag.exec(body))) {
    at = tag.lastIndex;
    const [, close, name, attrText, selfClose, textContent] = match;
    if (textContent !== undefined) {
      expect(textContent.trim(), 'no text content').toBe('');
      continue;
    }
    if (close) {
      expect(stack.pop()!.name).toBe(name);
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, key, value] of attrText!.matchAll(/([\w.-]+)="([^"]*)"/g)) {
      expect(key! in attrs, `duplicate attribute ${key}`).toBe(false);
      expect(ENTITY.test(value!), `bad entity in ${value}`).toBe(false);
      attrs[key!] = value!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    }
    const node: Node = { name: name!, attrs, children: [] };
    stack[stack.length - 1]!.children.push(node);
    if (!selfClose) stack.push(node);
  }
  expect(at, 'parsed to the end').toBe(body.length);
  expect(stack.length, 'every element closed').toBe(1);
  expect(root.children.length).toBe(1);
  return root.children[0]!;
}

const all = (node: Node, name: string): Node[] => [...(node.name === name ? [node] : []), ...node.children.flatMap((c) => all(c, name))];
/** The node at a path of child names, e.g. "LiveSet/MainTrack". */
const at = (node: Node, path: string): Node => {
  let n = node;
  for (const part of path.split('/')) {
    const next = n.children.find((c) => c.name === part);
    if (!next) throw new Error(`no ${part} in ${n.name}`);
    n = next;
  }
  return n;
};
const value = (node: Node, path: string) => at(node, path).attrs['Value'];

function liveSet(set: SetDoc, stems: AlsStem[]): Node {
  return parseXml(writeAls(set, projectSet(set), stems));
}

/** Tempo and time signature automation on the Main track, as [time, value] pairs. */
function mainAutomation(root: Node) {
  const main = at(root, 'LiveSet/MainTrack');
  const tempoTarget = at(main, 'DeviceChain/Mixer/Tempo/AutomationTarget').attrs['Id'];
  const meterTarget = at(main, 'DeviceChain/Mixer/TimeSignature/AutomationTarget').attrs['Id'];
  const envelope = (target: string | undefined) => all(main, 'AutomationEnvelope').find((e) => value(e, 'EnvelopeTarget/PointeeId') === target)!;
  const events = (e: Node, name: string) => all(e, name).map((x) => [Number(x.attrs['Time']), Number(x.attrs['Value'])]);
  return {
    tempo: events(envelope(tempoTarget), 'FloatEvent'),
    meter: events(envelope(meterTarget), 'EnumEvent'),
    manualTempo: Number(value(main, 'DeviceChain/Mixer/Tempo/Manual')),
    manualMeter: Number(value(main, 'DeviceChain/Mixer/TimeSignature/Manual')),
  };
}

const locators = (root: Node) => all(at(root, 'LiveSet/Locators'), 'Locator').map((l) => [Number(value(l, 'Time')), value(l, 'Name')]);

const BEFORE = -63072000;

describe('Ableton Live Set export', () => {
  it('writes a Live 12 document with one audio track per stem, in order', () => {
    const set = run([...verseSong('A', constantTempo(120), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 20), stem('02 Click', 'metronome', 20)]);
    expect(root.name).toBe('Ableton');
    expect([root.attrs['MajorVersion'], root.attrs['MinorVersion']]).toEqual(['5', '12.0_12300']);
    const tracks = at(root, 'LiveSet/Tracks').children;
    expect(tracks.map((t) => [t.name, value(t, 'Name/EffectiveName')])).toEqual([
      ['AudioTrack', '01 Audio'],
      ['AudioTrack', '02 Click'],
    ]);
    expect(at(root, 'LiveSet/MainTrack').name).toBe('MainTrack');
  });

  it('places each stem from bar 1, unwarped, by a path relative to the .als', () => {
    const set = run([...verseSong('A', constantTempo(120), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 20)]);
    const clips = all(root, 'AudioClip');
    expect(clips).toHaveLength(1);
    const clip = clips[0]!;
    expect(clip.attrs['Time']).toBe('0');
    expect([value(clip, 'CurrentStart'), value(clip, 'CurrentEnd')]).toEqual(['0', '40']); // 20 s at 120
    expect([value(clip, 'Loop/LoopEnd'), value(clip, 'Loop/OutMarker'), value(clip, 'Loop/LoopOn')]).toEqual(['20', '20', 'false']); // seconds
    expect(value(clip, 'IsWarped')).toBe('false');
    expect(value(clip, 'GrooveSettings/GrooveId')).toBe('-1');
    const ref = at(clip, 'SampleRef');
    expect([value(ref, 'FileRef/RelativePathType'), value(ref, 'FileRef/RelativePath'), value(ref, 'FileRef/OriginalFileSize')]).toEqual([
      '1',
      '01 Audio.wav',
      String(44 + 20 * RATE * 4),
    ]);
    expect([value(ref, 'DefaultDuration'), value(ref, 'DefaultSampleRate')]).toEqual([String(20 * RATE), '48000']);
    // The clip sits on the Arrangement, not in a Session slot.
    expect(all(root, 'MainSequencer').flatMap((s) => all(at(s, 'Sample/ArrangerAutomation/Events'), 'AudioClip'))).toHaveLength(1);
  });

  it('sets the faders and pans it is given', () => {
    const set = run([...verseSong('A', constantTempo(120), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 20, { volume: 0.5, pan: -0.25 }), stem('02 Loud', 'guide', 20, { volume: 9, pan: 3 })]);
    const mixers = at(root, 'LiveSet/Tracks').children.map((t) => at(t, 'DeviceChain/Mixer'));
    expect(mixers.map((m) => [value(m, 'Volume/Manual'), value(m, 'Pan/Manual')])).toEqual([
      ['0.5', '-0.25'],
      ['1.99526238', '1'],
    ]);
  });

  it('writes tempo changes as steps on the Main track, with locators at each Song and Section', () => {
    // A: 1-bar pre-roll + 8 bars at 120 = 36 beats. B: 1-bar pre-roll + 4 bars at 60.
    const set = run([...verseSong('A', constantTempo(120), 16), ...verseSong('B', constantTempo(60), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 36)]);
    expect(mainAutomation(root)).toEqual({
      tempo: [
        [BEFORE, 120],
        [36, 120],
        [36, 60],
      ],
      meter: [[BEFORE, 201]],
      manualTempo: 120,
      manualMeter: 201,
    });
    expect(locators(root)).toEqual([
      [0, 'A'],
      [4, 'Verse'],
      [36, 'B'],
      [40, 'Verse'],
    ]);
    // 18 s at 120, then 18 s at 60.
    expect(value(all(root, 'AudioClip')[0]!, 'CurrentEnd')).toBe('54');
  });

  it('counts eighth-note beats as half quarters in 6/8 and changes meter at the next Song', () => {
    // A in 6/8 at 180 eighths (90 quarters): 6-beat pre-roll + 4 bars = 30 eighths = 15 quarters.
    const set = run([...verseSong('A', sixEight, 8), ...verseSong('B', constantTempo(120), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 30)]);
    const { tempo, meter } = mainAutomation(root);
    expect(tempo).toEqual([
      [BEFORE, 90],
      [15, 90],
      [15, 120],
    ]);
    expect(meter).toEqual([
      [BEFORE, timeSignatureCode(6, 8)],
      [15, 201],
    ]);
    expect(timeSignatureCode(6, 8)).toBe(302);
    expect(locators(root)).toEqual([
      [0, 'A'],
      [3, 'Verse'],
      [15, 'B'],
      [19, 'Verse'],
    ]);
  });

  it('keeps a long Gap in seconds exact by writing its bar in a longer note value', () => {
    // A 30 s bar of 4/4 would be 8 bpm, below Live's 20: it becomes 4/1 at 32 (16 quarters in 30 s).
    const set = run([
      ...verseSong('A', constantTempo(120), 16),
      ...verseSong('B', constantTempo(120), 16),
      { type: 'song/setGap', songId: 'B', gap: { unit: 'sec', value: 30 } },
    ]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 90)]);
    const { tempo, meter } = mainAutomation(root);
    expect(tempo).toEqual([
      [BEFORE, 120],
      [36, 120],
      [36, 32],
      [52, 32],
      [52, 120],
    ]);
    expect(meter).toEqual([
      [BEFORE, 201],
      [36, timeSignatureCode(4, 1)],
      [52, 201],
    ]);
    expect(locators(root).slice(2)).toEqual([
      [52, 'B'],
      [56, 'Verse'],
    ]);
  });

  it('keeps every bar as long as in Cued, whatever the meter and tempo', () => {
    const maps: TempoMap[] = [
      { originSec: 0, segments: [{ startBeat: 0, bpm: 60, beatsPerBar: 3, beatUnit: 16 }] },
      {
        originSec: 0,
        segments: [
          { startBeat: 0, bpm: 120, beatsPerBar: 4 },
          { startBeat: 4, bpm: 2, beatsPerBar: 4 },
          { startBeat: 8, bpm: 2400, beatsPerBar: 4 },
          { startBeat: 12, bpm: 95, beatsPerBar: 1.5 },
          { startBeat: 13.5, bpm: 140, beatsPerBar: 7, beatUnit: 8, grouping: '2+2+3' },
        ],
      },
    ];
    for (const map of maps) {
      const segs = liveSegments(map);
      for (const [i, s] of segs.entries()) {
        expect(s.bpm).toBeGreaterThanOrEqual(20);
        expect(s.bpm).toBeLessThanOrEqual(999);
        // Live's clock reaches each change at the same second as Cued's.
        const sec = segs.slice(0, i).reduce((t, p, j) => t + ((segs[j + 1]!.liveBeat - p.liveBeat) * 60) / p.bpm, 0);
        expect(sec).toBeCloseTo(beatToSec(map, s.beat), 9);
        // A bar on Live's grid is a bar in Cued.
        expect((s.numerator / s.denominator) * 4).toBeCloseTo(map.segments[i]!.beatsPerBar * s.scale, 9);
      }
    }
    expect(liveSegments(maps[0]!).map((s) => [s.numerator, s.denominator, s.bpm])).toEqual([[3, 8, 30]]);
    expect(liveSegments(maps[1]!).map((s) => [s.numerator, s.denominator])).toEqual([
      [4, 4],
      [16, 1],
      [4, 16],
      [3, 8],
      [7, 8],
    ]);
  });

  it('puts a warp marker at each tempo change, so the clip stays in time with Warp on', () => {
    const set = run([...verseSong('A', constantTempo(120), 16), ...verseSong('B', constantTempo(60), 16)]).present;
    const sp = projectSet(set);
    const segs = liveSegments(sp.tempo);
    const markers = all(parseXml(writeAls(set, sp, [stem('01 Audio', 'audio', 40)])), 'WarpMarker').map((m): [number, number] => [Number(m.attrs['SecTime']), Number(m.attrs['BeatTime'])]);
    expect(markers.slice(0, 3)).toEqual([
      [0, 0],
      [18, 36],
      [40, liveBeatAt(segs, 36 + 22)],
    ]);
    expect(markers[3]![1]).toBeCloseTo(markers[2]![1] + 1 / 32, 9);
    expect(markers[3]![0]).toBeCloseTo(40 + (1 / 32) * 1, 9); // 1/32 beat at 60 bpm
  });

  it('gives every list member an Id, never repeats a Pointee Id, and sets NextPointeeId above them all', () => {
    const set = run([...verseSong('A', sixEight, 8), ...verseSong('B', constantTempo(120), 16)]).present;
    const root = liveSet(set, [stem('01 Audio', 'audio', 30), stem('02 Click', 'metronome', 30), stem('03 Guide', 'guide', 30)]);
    const walk = (n: Node): Node[] => [n, ...n.children.flatMap(walk)];
    const nodes = walk(root);
    const pointees = nodes.filter((n) => /^(Pointee|AutomationTarget|\w*ModulationTarget)$/.test(n.name)).map((n) => n.attrs['Id']);
    expect(pointees.every((id) => id !== undefined && /^\d+$/.test(id))).toBe(true);
    expect(new Set(pointees).size).toBe(pointees.length);
    const ids = nodes.flatMap((n) => [n.attrs['Id'], n.name === 'PointeeId' ? n.attrs['Value'] : undefined]).filter((x) => x !== undefined).map(Number);
    expect(Number(value(root, 'LiveSet/NextPointeeId'))).toBeGreaterThan(Math.max(...ids));
    const LISTS = ['Tracks', 'Events', 'ClipSlotList', 'Scenes', 'WarpMarkers', 'TimeSignatures', 'Envelopes', 'Locators', 'AutomationLanes'];
    // Locators and AutomationLanes wrap a list of the same name.
    for (const list of nodes.filter((n) => LISTS.includes(n.name) && !n.children.some((c) => c.name === n.name))) {
      for (const member of list.children) {
        expect(member.attrs['Id'], `${member.name} in ${list.name}`).toBeDefined();
      }
    }
    // Every reference points at a target in the Set.
    const targets = new Set(pointees);
    for (const ref of all(root, 'PointeeId')) expect(targets.has(ref.attrs['Value'])).toBe(true);
  });

  it('escapes names', () => {
    const h = run([...verseSong('A', constantTempo(120), 16), { type: 'song/rename', songId: 'A', title: 'Rock & "Roll" <Live>' }]);
    const root = liveSet(h.present, [stem('Me & You', 'audio', 20)]);
    expect(locators(root)[0]![1]).toBe('Rock & "Roll" <Live>');
    expect(value(at(root, 'LiveSet/Tracks').children[0]!, 'Name/EffectiveName')).toBe('Me & You');
  });

  it('writes an empty Set at the Set tempo', () => {
    const set = createSet('s', 'Empty', idFactory('t'));
    const root = liveSet(set, []);
    expect(mainAutomation(root).tempo).toEqual([[BEFORE, 120]]);
    expect(locators(root)).toEqual([]);
  });

  it('names the file after the Set', () => {
    expect(alsFileName('Sunday: 9am')).toBe('Sunday- 9am.als');
    expect(alsFileName('  ')).toBe('Untitled Set.als');
  });
});
