# Cued - Product and Architecture Plan

This is the single source of truth for scope and architecture. Terms are defined in [CONTEXT.md](../CONTEXT.md). Lasting decisions are recorded in [adr/](./adr/). Decisions below were confirmed with the client on 2026-11-26.

## Product

Cued is a desktop browser tool for worship leaders who prepare rehearsal material for music directors (MDs). Users are comfortable with bars, beats, BPM, key, and Count-Ins, so the UI can be a dense, keyboard-friendly editor.

**MVP success path**

1. Import an audio file. BPM, key, and time signature are detected, with confidence shown and manual correction available.
2. Open Cut Mode and place Cut Markers on a bar grid to define Sections.
3. Build the Song's Arrangement: order, repeats, Section Extensions, and Count-Ins.
4. Preview with Guide Tracks, mute/solo per lane, and Transposition.
5. Put Songs in a Setlist with gaps between them.
6. Export the Setlist for the MD as WAV stems plus an Ableton Live project.

Preparing one Song should take 5 to 10 minutes.

**Non-goals (MVP):** accounts, cloud sync, collaboration, live-performance playback, YouTube or streaming import (blocked by CORS without a server, see ADR 0001), online metadata lookup (AcousticBrainz has shut down), a native `.logicx` writer (undocumented binary format), and multiple Arrangements per Song.

## Domain rules

### Song structure
- Sections cover the Song with no gaps or overlaps, split by shared Cut Markers. Song start and Song end are fixed and cannot be dragged (ADR 0002).
- Cut Markers snap to bars. Holding a modifier key turns snapping off, for pickups or bad detection.
- A Section has a stable id, a Section Type, and an editable Section Name (defaults to the type; no automatic numbering).
- Each Arrangement Item points to one specific Section id and has a repeat count (ADR 0002).

### Section edits after arranging
Cued applies these rules automatically. Each edit can be undone, and a toast says what changed (for example "2 items updated · Undo"). There are no repair dialogs.
- **Move a marker:** Section ids stay the same; only lengths change.
- **Split a Section:** the left half keeps the id. Every Arrangement Item that pointed to it becomes left then right. An item repeated N times becomes N left/right pairs, because "A A B B" would change the music. A Section Extension moves to the last right half, and a Count-In override stays on the first left half.
- **Remove a marker (merge):** the merged Section keeps the left id. A left item followed directly by a right item becomes one item. Any other item that pointed to the right half now points to the merged Section. Merging right after a split restores the original Arrangement exactly.
- **Tempo correction:** Cut Markers keep their audio positions and are re-snapped to the nearest beat. A Section squeezed below one beat is merged, using the merge rule above.
- Cut Markers always sit on whole beats: bars by default, beats with Alt for pickups. If detection is wrong, the fix is to correct the Tempo Map, not to place cuts off the grid.

### Arrangement
- One Arrangement per Song.
- The Arrangement Items are what gets stored. The timeline is always computed from them by one function, the projection.
- A repeat count of N plays the Section N times back to back.
- A **Section Extension** belongs to an Arrangement Item. It adds a whole number of bars after the item's last repeat. During those bars the Audio lane is silent and the Guide Tracks keep playing.
- **Count-In:** by default one bar, playing over the last bar before each Arrangement Item. Each item can override it (0, 1, or 2 bars). The first item gets pre-roll bars, so the Song audio never gets cut off.

### Tempo
- The Tempo Map is a list of tempo segments, each starting at a bar with its own BPM and time signature. Most Songs have only one segment.
- Import detects one BPM. The user can add tempo changes at any bar. Preview and export support several segments.
- Automatic beat-by-beat tracking comes after the MVP.

### Setlist
- An ordered list of Songs. Each one points to its Song's Arrangement.
- The gap between Songs is set in seconds and rounded up to whole bars of the next Song's tempo.
- A Setlist exports as one continuous timeline. Each Song's tempo and markers apply within its own range.

### Guide Tracks
- One guide schedule (a list of timed Metronome, Drone, and Guide Vocal events) is built from the projection. Preview playback and export both read it, so their timing always matches.
- **Guide Vocal sample choice:** first an exact match on the Section Name ("Chorus 2"), then the Section Type ("Chorus"). If neither exists, the cue is silent (no TTS). The Section inspector shows which sample will play.
- **Language:** English or French, set per Song, with a project-wide default.
- **Dynamic Cues** ("All In", "Build", "Last Time", "Key Change Up"…) can be placed at any bar inside an Arrangement Item, so they move with it when it is reordered or repeated. They play on the Guide Vocal lane.
- **Metronome:** one click kit per project (8 kits). Uses the accent sample on the downbeat, the quarter sample on other beats, and optional eighth or sixteenth subdivisions.

### Transposition
- Transposition works in preview and in export. Audio is pitch-shifted without changing tempo, and the Drone uses the pad for the target key.

### Export
- **Output:** a zip containing (a) one full-length WAV stem per selected Track Lane, starting at bar 1, (b) an Ableton Live `.als` project with those stems, the tempo map, and Section locators, and (c) a Standard MIDI file with tempo and markers, for importing into Logic or any other DAW (ADR 0003).
- **Lane choice:** a checkbox for each Track Lane, all ticked by default. It is separate from preview mute/solo.
- **Before export, Cued checks for:** Songs with no Sections, Guide Vocal samples that are missing, and an estimated export size that is too large.

### Persistence and privacy
- IndexedDB autosaves projects; audio is stored as Blobs.
- `.cued` project files (a zip of the project JSON plus audio) carry projects between devices.
- Audio never leaves the device.

## Architecture

The app is a static React app built with Vite and TypeScript (ADR 0001). Business logic sits in a pure TypeScript domain core with no React, DOM, or Web Audio imports. Everything else is an adapter around that core.

```
src/
  domain/      pure rules + reducers. Unit-tested. No UI or browser imports.
    song.ts          Sections, Cut Markers, split/merge/move rules
    tempo.ts         Tempo Map: bars <-> seconds
    arrangement.ts   Arrangement Items, edits, auto-repair
    projection.ts    Arrangement -> timeline placements (single source of truth)
    guides.ts        projection -> guide schedule
    setlist.ts       Setlist -> concatenated timeline
    project.ts       root state, reducer, undo/redo history
  audio/       Web Audio adapters: decode, waveform peaks, preview engine, offline render, pitch shift
  analysis/    BPM/key/meter detection adapter (permissive licenses only, ADR 0004)
  export/      stems (WAV), Ableton .als writer, MIDI writer, zip packaging
  persistence/ IndexedDB autosave, .cued file read/write
  ui/          React components; holds only view state and calls domain actions
```

Rules:
- Only `domain/projection.ts` expands repeats and places Section Extensions. Every view, the preview, and every exporter read its output.
- The project state is plain, serializable data. Every edit goes through the reducer, which keeps undo/redo simple.
- Adapters depend on the domain. The domain depends on nothing.

## Guide assets

The client supplies these and holds a license to redistribute them. `npm run samples:import -- "<pack folder>"` copies them into `public/samples/` and writes `manifest.json`. Rerun it whenever the pack changes. The script rebuilds `public/samples/` from scratch, so never edit files there by hand.

| Asset | Status |
|---|---|
| Guide Vocal, English and French: Section names (including numbered ones like "Verse 1–6" and "Chorus 1–4"), counts 1–7 (French 1–6), Dynamic Cues | ✅ received 2026-11-26 |
| Metronome: 8 kits (accent / quarter / eighth / sixteenth) | ✅ received |
| Drone: 12 pads, C to B, loopable | ⏳ client to send. Put them in a `Drone Pads/` folder inside the pack, with the key at the end of each file name (`Pad C.wav`, `Pad F#.wav`, `Pad Bb.wav`), then rerun the import. A synthesized placeholder is used until then |
| Portuguese and Spanish guides | in the pack, not in the MVP |

## Delivery

Each iteration ends with a prototype the client can try and give feedback on.

1. ✅ **Song structure core + Cut Mode prototype** (2026-11-26): domain core with tests; import or demo Song, waveform on a bar grid, place/move/remove Cut Markers, name and type Sections, manual tempo setup, undo/redo, read-only Arrangement that follows the cuts.
2. **Arrangement**: Arrangement View blocks, reordering, repeats, extensions, Count-In settings, and undo/redo.
3. **Preview playback**: the guide schedule, Web Audio preview of all four lanes, mute/solo, and the playhead in the Timeline View.
4. **Analysis + tempo**: detect BPM, key, and meter, show confidence, correct manually, and add tempo changes.
5. **Export**: WAV stems, `.als`, MIDI, zip, and the pre-export checks. Check the result in Ableton and Logic.
6. **Setlists + persistence**: Setlist editor, gaps, IndexedDB autosave, `.cued` files.
7. **Transposition**: pick and test a pitch-shift library, then wire it into preview and export.

## Open questions

- Ableton version to target for the `.als` file? The client's sample pack includes a Live 9.7 set, which serves as a format reference. Live 11 and 12 open older sets.
- Typical Setlist size (number of Songs, minutes) for setting export memory limits?
- French counts stop at 6. Is that enough, or does a 7/4 Song need "7"?
