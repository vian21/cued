/**
 * MIDI export: a Standard MIDI File (format 1, one conductor track) with the
 * Set's output Tempo Map and a marker at each Song and each marked Section
 * item. Tick 0 is bar 1, the same instant the stems start, so a DAW that
 * imports the file lines its grid and markers up with the stems.
 *
 * Timing comes only from the Set projection. Beats are counted in each
 * segment's beat unit; MIDI counts quarter notes, so a beat of unit u is 4/u
 * quarters, and the tempo is written in microseconds per quarter.
 */
import type { SetDoc } from '../domain/set';
import type { SetProjection } from '../domain/setProjection';
import { getSection } from '../domain/song';
import { type TempoMap, type TempoSegment, beatUnitOf } from '../domain/tempo';
import { safeFileName } from './zip';

export const PPQ = 480;

/** The slowest tempo MIDI can store (24 bits of µs per quarter, about 3.6 bpm). */
const MAX_US_PER_QUARTER = 0xffffff;

/** Quarter notes from beat 0 to `beat` on the output Tempo Map. */
export function quartersAt(tempo: TempoMap, beat: number): number {
  let quarters = 0;
  const segs = tempo.segments;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    if (beat <= seg.startBeat) break;
    const end = Math.min(beat, segs[i + 1]?.startBeat ?? Infinity);
    quarters += ((end - seg.startBeat) * 4) / beatUnitOf(seg);
  }
  return quarters;
}

export const tickAt = (tempo: TempoMap, beat: number): number => Math.round(quartersAt(tempo, beat) * PPQ);

/** Microseconds per quarter note for a segment whose bpm counts its own beat unit. */
export function usPerQuarter(seg: TempoSegment): number {
  return Math.min(MAX_US_PER_QUARTER, Math.max(1, Math.round((60_000_000 * beatUnitOf(seg)) / (4 * seg.bpm))));
}

/**
 * The MIDI time signature for a segment's bar. A short bar of a fractional
 * length (a pickup cut mid-beat) is written in a finer note value, e.g. 1.5/4 as 3/8.
 */
export function midiMeter(seg: TempoSegment): { numerator: number; denominator: number } {
  let numerator = seg.beatsPerBar;
  let denominator = beatUnitOf(seg);
  while (!Number.isInteger(numerator) && denominator < 64) {
    numerator *= 2;
    denominator *= 2;
  }
  return { numerator: Math.max(1, Math.min(255, Math.round(numerator))), denominator };
}

interface MidiEvent {
  tick: number;
  data: number[];
}

const utf8 = (text: string) => [...new TextEncoder().encode(text)];

function vlq(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let v = value >>> 7; v > 0; v >>>= 7) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

const meta = (type: number, data: number[]): number[] => [0xff, type, ...vlq(data.length), ...data];

/** The marker names at each output beat, in timeline order: each Song's title and each marked Section item's name. */
export function midiMarkers(set: SetDoc, sp: SetProjection): Array<{ beat: number; name: string }> {
  const markers: Array<{ beat: number; name: string }> = [];
  for (const span of sp.songs) {
    const song = set.songs[span.songId]?.song;
    if (!song) continue;
    const seen = new Set<string>();
    const sections: Array<{ beat: number; name: string }> = [];
    for (const p of sp.placements) {
      if (p.songId !== span.songId || !p.itemId || !p.sectionId || seen.has(p.itemId)) continue;
      seen.add(p.itemId);
      const section = getSection(song, p.sectionId);
      if (section?.type != null) sections.push({ beat: p.outStartBeat, name: section.name });
    }
    // A Song that opens on a marked Section without pre-roll gets one marker for both.
    const first = sections[0];
    if (first && first.beat === span.startBeat) first.name = `${song.title} - ${first.name}`;
    else markers.push({ beat: span.startBeat, name: song.title });
    markers.push(...sections);
  }
  return markers;
}

/** File name inside the zip, e.g. "Sunday.mid". */
export const midiFileName = (title: string): string => `${safeFileName(title, 'Set')}.mid`;

/** The Set as a Standard MIDI File: tempo and time signature changes, markers, and an end at the end of the Set. */
export function writeMidi(set: SetDoc, sp: SetProjection): Uint8Array<ArrayBuffer> {
  const events: MidiEvent[] = [{ tick: 0, data: meta(0x03, utf8(set.title)) }];
  let prev: TempoSegment | null = null;
  for (const seg of sp.tempo.segments) {
    const tick = tickAt(sp.tempo, seg.startBeat);
    const meter = midiMeter(seg);
    const prevMeter = prev && midiMeter(prev);
    if (!prevMeter || prevMeter.numerator !== meter.numerator || prevMeter.denominator !== meter.denominator) {
      // Metronome click on each beat (24 MIDI clocks per quarter), 8 thirty-seconds per quarter.
      const clocks = Math.max(1, Math.round(96 / beatUnitOf(seg)));
      events.push({ tick, data: meta(0x58, [meter.numerator, Math.log2(meter.denominator), clocks, 8]) });
    }
    const us = usPerQuarter(seg);
    if (!prev || usPerQuarter(prev) !== us) events.push({ tick, data: meta(0x51, [(us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]) });
    prev = seg;
  }
  for (const m of midiMarkers(set, sp)) events.push({ tick: tickAt(sp.tempo, m.beat), data: meta(0x06, utf8(m.name)) });
  // Stable sort keeps meter and tempo ahead of a marker at the same tick.
  events.sort((a, b) => a.tick - b.tick);
  const endTick = Math.max(events[events.length - 1]!.tick, tickAt(sp.tempo, sp.totalBeats));
  events.push({ tick: endTick, data: meta(0x2f, []) });

  const track: number[] = [];
  let last = 0;
  for (const e of events) {
    track.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }

  const bytes = new Uint8Array(14 + 8 + track.length);
  const view = new DataView(bytes.buffer);
  bytes.set(utf8('MThd'), 0);
  view.setUint32(4, 6);
  view.setUint16(8, 1); // format 1
  view.setUint16(10, 1); // one track
  view.setUint16(12, PPQ);
  bytes.set(utf8('MTrk'), 14);
  view.setUint32(18, track.length);
  bytes.set(track, 22);
  return bytes;
}
