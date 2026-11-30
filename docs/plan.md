# Cued - Product and Architecture Plan

This is the single source of truth for scope and architecture. Terms are defined in [CONTEXT.md](../CONTEXT.md). Lasting decisions are recorded in [adr/](./adr/). Decisions below were confirmed with the client on 2026-11-26.

## Product

Cued is a desktop browser tool for worship leaders who prepare rehearsal material for music directors (MDs). Users are comfortable with bars, beats, BPM, key, and Count-Ins.

**It looks and works like Logic Pro, with fewer features.** Logic's behaviour, terms, and key commands are the reference. The colors come from the Graphite palette measured from Logic's main window, shared with the client's muvolution DAW.

| Logic area | In Cued |
|---|---|
| Start screen | New Set (name only), Recent Sets (open, rename, delete), Demo Set |
| Control bar | Close Set/Undo/Redo · Set name (double-click to rename) and save status · transport (Go to Beginning, Rewind, Forward, Stop, Play, Cycle) · LCD (bar.beat, time, tempo, signature and key of the Song at the playhead) · Count-in (1234) · Click · master volume · right panel |
| Tracks area menu bar | Edit / Track / Functions / View menus · Pointer and Scissors tools · Snap (Bar/Beat) · Catch · zoom |
| Global tracks | Songs and Arrangement (always shown), Tempo (a draggable line) and Signature (toggle with G) |
| Tracks | Audio (one), Click and Guide Vocal (one or more each), Drone (at most one), each with M, S, volume, and pan, plus its setting (click sound, language). New Track from the + or any right-click |
| Right panel | Two tabs: **Arrangement** (Ardour-style list of Songs and items with start/end, drag to reorder, ⌥-drag to copy) and **Browser** (Ableton-style searchable tree: Songs and Sections, Dynamic Cues, Guide Vocals, Click Sounds, Drone Keys) |
| Left out | Inspector, editors pane, Mixer, recording/takes, Smart Controls, automation, Flex, plugins, Loop browser, free text Markers |

Cutting works the Logic way: Scissors on an Audio region, or ⌘T at the playhead. Arrangement markers are dragged to reorder, ⌥-dragged to copy, and right-clicked for Section Type, Repeat, Section Extension, and Count-In. Dragging a marker's right edge moves the cut at the end of its Section. **Every area has a right-click menu** (Songs, Arrangement, Tempo, Signature, ruler, each lane, Track headers, both panel tabs), and the same command behaves the same wherever it is reached. Pinch (or ⌘/⌥-scroll) zooms around the pointer. Key commands: Space, Return, Home (start of the current Song), `,` `.`, C, K, ⇧K, G, B, T, Z, ⌘T, ⌘D, ⌘U, ⌘B, ⇧⌘E, ⇧⌘I, ⌫, ⌘Z/⇧⌘Z, ⌘←/→.

Tempo is edited on the Tempo track as in Logic: drag a point up or down (Shift for tenths) or sideways to another bar; double-click or right-click to add, edit, or remove a change. The Signature track sets beats per bar and the note value (quarter, eighth, sixteenth). Edits go to the Tempo Map of the Song heard there. A Song's key is set from a right-click on the Song or its Drone, or by dragging a key from the Browser; each Song has its own key.

**MVP success path**

1. Create a Set by name, then insert the Songs' audio files. BPM, key, and time signature are detected, with confidence shown and manual correction available.
2. Cut the recording into Sections with the Scissors tool or ⌘T, snapped to bars.
3. Build the Song's Arrangement: order, repeats, Section Extensions, and Count-Ins.
4. Preview with Guide Tracks, mute/solo per lane, and Transposition.
5. Order the Songs in the Set with Gaps between them.
6. Export the Set for the MD as WAV stems plus an Ableton Live project.

Preparing one Song should take 5 to 10 minutes.

**Non-goals (MVP):** accounts, cloud sync, collaboration, live-performance playback, YouTube or streaming import (blocked by CORS without a server, see ADR 0001), online metadata lookup (AcousticBrainz has shut down), a native `.logicx` writer (undocumented binary format), and multiple Arrangements per Song.

## Domain rules

### Song structure
- Sections cover the Song with no gaps or overlaps, split by shared Cut Markers (ADR 0002).
- Song start and Song end can be moved inside the recording (Set Song Start/End Here); Sections left outside are dropped with their items. Split Song Here makes two Songs over the same recording, cutting there first if needed; each keeps the items of its Sections.
- Cut Markers snap to bars. Holding a modifier key turns snapping off, for pickups or bad detection.
- A Section has a stable id, a Section Type, and an editable Section Name (defaults to the type; no automatic numbering).
- Each Arrangement Item points to one specific Section id and has a repeat count (ADR 0002).

### Section edits after arranging
Cued applies these rules automatically. Each edit can be undone, and a toast says what changed (for example "2 items updated · Undo"). There are no repair dialogs.
- **Move a marker:** Section ids stay the same; only lengths change.
- **Split a Section:** the left half keeps the id. Every Arrangement Item that pointed to it becomes left then right. An item repeated N times becomes N left/right pairs, because "A A B B" would change the music. A Section Extension moves to the last right half, and a Count-In override stays on the first left half.
- Dynamic Cues move with their item through splits and merges, and keep their place in the music.
- **Remove a marker (merge):** the merged Section keeps the left id. A left item followed directly by a right item becomes one item. Any other item that pointed to the right half now points to the merged Section. Merging right after a split restores the original Arrangement exactly.
- **Tempo correction:** Cut Markers keep their audio positions and are re-snapped to the nearest beat. A Section squeezed below one beat is merged, using the merge rule above.
- Cut Markers always sit on whole beats: bars by default, beats with Alt for pickups. If detection is wrong, the fix is to correct the Tempo Map, not to place cuts off the grid.

### Arrangement
- One Arrangement per Song.
- The Arrangement Items are what gets stored. The timeline is always computed from them by one function, the projection.
- A repeat count of N plays the Section N times back to back.
- A **Section Extension** belongs to an Arrangement Item. It adds a whole number of bars after the item's last repeat. During those bars the Audio lane is silent and the Guide Tracks keep playing.
- **Count-In:** by default one bar, counting to the item's first downbeat. Each item can override it (0, 1, or 2 bars). The first item gets pre-roll bars. A pickup at the start of the Song plays inside the last pre-roll bar, so bar lines stay whole, as in a DAW.
- **Cycle:** drag in the top of the ruler. It loops seamlessly in preview. ⌘U cycles the selected Section.

### Tempo
- The Tempo Map is a list of tempo segments, each starting at a bar with its own BPM and time signature (beats per bar and note value; BPM counts the note value). Most Songs have only one segment.
- Tempo is the tempo of the recording: changing it re-fits the bar grid to the audio; it never stretches the audio.
- Import detects one BPM. The user can add tempo changes at any bar. Preview and export support several segments.
- Automatic beat-by-beat tracking comes after the MVP.

### Set (ADR 0005)
- The Set is the document: Songs in order, each with a Gap before it, and the Tracks. A new Set needs only a name. It has its own tempo and meter, used by an empty Set and as the start of each new Song.
- A Song does not need a recording: New Song takes a name, a length in bars, a tempo, a meter, and a key. Without a recording, Sections keep their bars when the tempo changes, and the Song's length is free.
- Any kind of Track can be added more than once or deleted. Each recording plays on one Audio Track (the first unless moved; a deleted Track's recordings fall back to the first).
- A Gap is in bars (at the previous Song's last tempo) or in seconds (one bar whose tempo makes it last exactly that long), so bar lines stay whole. Guide Vocals and Drones are silent during a Gap; the Click keeps time through a Gap in bars and pauses for a Gap in seconds.
- The Set projection lays each Song's projection end to end; it is the only place the Set timeline is computed. A Set exports as one continuous timeline.

### Guide Tracks
- One guide schedule (a list of timed Metronome, Drone, and Guide Vocal events) is built from the projection. Preview playback and export both read it, so their timing always matches.
- **Guide Vocal sample choice:** first an exact match on the Section Name ("Chorus 2"), then the Section Type ("Chorus"). If neither exists, the cue is silent (no TTS). The Section inspector shows which sample will play.
- **Language:** English or French, set per Guide Vocal Track. Two Guide Tracks can play both languages.
- **Dynamic Cues** ("All In", "Build", "Last Time", "Key Change Up"…) can be placed at any bar inside an Arrangement Item, so they move with it when it is reordered or repeated. They play on the Guide Vocal lane. Spoken Section Names and counts can be placed the same way, by dragging them from the Browser to a bar.
- **Click:** one click sound per Click Track (8 kits). Uses the accent sample on the downbeat, the quarter sample on other beats (the next-shortest sample for kits without one), and optional eighth or sixteenth subdivisions. It clicks on every beat of the Set; an empty Set plays its empty bars with the click.
- **Playback count-in:** Off, 1, 2, or 4 bars, in the first Click Track's sound, heard even when the Click Tracks are muted.

### Transposition
- Transposition works in preview and in export. Audio is pitch-shifted without changing tempo, and the Drone uses the pad for the target key.

### Export
- **Output:** a zip containing (a) one full-length WAV stem per selected Track Lane, starting at bar 1, (b) an Ableton Live `.als` project with those stems, the tempo map, and Section locators, and (c) a Standard MIDI file with tempo and markers, for importing into Logic or any other DAW (ADR 0003).
- **Track choice:** a checkbox for each Track, all ticked by default. It is separate from preview mute/solo.
- **Before export, Cued checks for** (`src/export/checks.ts`, built 2026-11-27): Songs with no marked Sections and recordings that are not loaded. All problems are listed in one Warning sheet ("Song 2 · No Sections", "Song 1 · Missing Recording") with Cancel and Export Anyway; there is no sheet when there are none. The renderer refuses a stem over 4 GB, the most a WAV file can hold.
- **Stems (built 2026-11-27):** File ▸ Export All Tracks as Audio Files (⇧⌘E). One stereo WAV per chosen Track, 44.1 or 48 kHz, 16 or 24-bit, all from bar 1 to the end of the Set plus 2 s, with the Track's volume and pan unless turned off. Rendered in 30 s windows on an OfflineAudioContext from the same voices as preview (`src/audio/voices.ts`), stored in a zip written by zip.js (BSD-3-Clause), which switches to ZIP64 past 4 GB. File Names (built 2026-11-29, #22): a preset menu and a Pattern of tokens, like REAPER's render wildcards and Logic's naming pattern: {Number} (the Track's place in the Set), {Track}, {Set}, {Tempo}, {Key}, {Date}, {Time}; the default "{Set} - {Tempo} - {Key} - {Number} {Track}" gives "Demo Set - 120 bpm - A - 01 Click.wav". {Tempo} and {Key} are filled in only when every Song agrees (an empty Set uses its own), and a token that comes out empty drops its separator. Names are made safe on every OS (`src/export/fileNames.ts`, shared with `.cued` files) and unique within the zip; the zip is "<Set> Stems.zip". The sheet starts from the defaults each time, like its other options.
- **Ableton Live Set (built 2026-11-29):** File ▸ Export Project as ▸ Ableton Live Set (.als)… opens the stem sheet and downloads `<Set> Project.zip`: the stems plus `<Set>.als` (`src/export/als.ts`, a Live 12.3 document, so it needs Live 12.3 or later: Live refuses a Set from a later point release; its element layout follows als-generator, MIT). One audio track per stem with one unwarped clip from bar 1, referenced by a path relative to the `.als`; the output Tempo Map as tempo and time signature automation on the Main track, in quarter notes; a locator at each Song and marked Section item (`src/export/markers.ts`, shared by the exporters). Include Volume and Pan sets Live's faders and pans and leaves the stems flat. Live's tempo runs from 20 to 999 quarter-note bpm, so a bar outside that (a long or very short Gap in seconds) is written with its note value scaled, e.g. a 30 s Gap in 4/4 as one bar of 4/1 at 32, and lasts exactly as long. The browser's CompressionStream gzips the XML.
  - **Checked without Live (2026-11-30):** the exported Demo Set matches a Set saved by Live 12.3.2 (same `12.0_12300` schema, from pyableton) in 1,031 of its element paths, and its Locators match Live 10 to 12 saves. It passes als-generator's `check_als.py` gates (gzip, XML, Ids, NextPointeeId, Pointee Ids, list Ids, dangling references, device classes). dawtool, ableton-live-mcp's parser, and pyableton read its tracks, clips, mix, tempo, time signature, and locators correctly.
  - **Known limitations, until a Set is opened in Live:**
    - Needs Live 12.3 or later. To support 12.0 to 12.2, write the 12.0 schema (it differs in about 30 element paths) and pick the version at export.
    - Each clip's sample has an empty absolute `Path` and an `OriginalCrc` of 0; Live itself always writes both, and its CRC algorithm is undocumented (it is not `crc32 & 0xFFFF`, as als-generator says). Live should find the WAV by its relative path. If it asks for the files or rescans them, compute the CRC once the algorithm is known, or write `Path` as the file name.
    - `NoteAlgorithms` (Live 12's MIDI Tools state) is left out; Live 12 saves include it, als-generator leaves it out. If Live refuses the Set, its error names the element: add the default block from a Live 12.3 save.
    - To close these: open an export in Live 12.3+ and 13, then save it from Live and diff the two files; keep that saved Set as a test fixture.
- **Bounce (built 2026-11-29):** File ▸ Bounce (⌘B), like Logic's Bounce Project or Section. One stereo WAV of the mix as preview plays it: each Track's volume, pan, mute, and solo, and the master volume. Range: the Entire Set (bar 1 to the end plus 2 s, like the stems, `<Set title>.wav`), one Song (its pre-roll to its end plus 2 s, cut short where the next Song's pre-roll starts, `<Song title>.wav`), or exactly the Cycle area, offered when there is one and chosen when Cycle is on. 44.1 or 48 kHz, 16 or 24-bit. Same pre-export checks, 4 GB limit, progress panel, and Cancel as the stems; both render through `src/export/render.ts`.

### Persistence and privacy
- IndexedDB autosaves each Set about half a second after every change (the control bar shows Saved / Saving… / Not saved). The original audio files are stored as Blobs and decoded when the Set opens; window state (zoom, panels, mix) is saved per Set.
- `.cued` files carry Sets between browsers and computers: File ▸ Export Project as ▸ .cued downloads a stored zip of `set.json` (the format, its version, and the Set), `view.json` (the saved view), and `audio/<audioId>` for each recording the Set uses. Open… on the start screen, or dropping a `.cued` file on the window, opens it as a new Set (new Set and audio ids), so it never replaces a Set already on the computer.
- Audio never leaves the device.
- Offline: after one visit the app opens and plays with no network. A service worker (production builds only) precaches the app shell, caches the whole sample pack in the background (about 56 MB, so keys, click sounds, and cues can change at a venue), and picks up a new deploy on the next load; a new sample pack re-downloads only the files that changed.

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
    set.ts           Set, Songs in order, Gaps, Tracks
    setProjection.ts Set -> one timeline of every Song's projection
    project.ts       Set reducer; history.ts wraps it with undo/redo
  audio/       Web Audio adapters: decode, waveform peaks, preview engine, offline render, pitch shift
  analysis/    BPM/key/meter detection adapter (permissive licenses only, ADR 0004)
  export/      stems (WAV), Ableton .als writer, MIDI writer, zip packaging
  storage/     IndexedDB autosave (sets, audio, views); .cued files
  offline/     service worker (app shell + sample cache), built by scripts/serviceWorkerPlugin.ts
  ui/          React components; holds only view state and calls domain actions
```

Rules:
- Only `domain/projection.ts` expands repeats and places Section Extensions, and only `domain/setProjection.ts` lays Songs out on the Set timeline. Every view, the preview, and every exporter read their output.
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

1. ✅ **Song structure core + Cut Mode prototype** (2026-11-26).
2. ✅ **Logic-style window + Arrangement + preview** (2026-11-26): the whole window above. Reordering, copying, repeats, extensions, Count-Ins, Dynamic Cues, Markers, Cycle, Count-in, and guide playback for all four lanes (click, drone, voice) with M/S/volume/pan. This merged the original iterations 2 and 3.
3. ✅ **Sets, right-click menus, tempo line, panels** (2026-11-26): the Set is the document (New Set by name, Insert Audio File, drop files), Songs row with Gaps and Song boundaries (split, start, end), Tracks you can add, rename, reorder, and delete, a Logic-style Tempo line and Signature track with note values, right-click menus everywhere, pinch zoom, the Arrangement list and Browser tree tabs, and IndexedDB autosave. Free text Markers removed.
   - Follow-up (2026-11-27): Songs without a recording (New Song), any number of Audio, Drone, Click, and Guide Tracks, a click on every beat, Metronome and Count-in popovers, an LCD tempo you drag or type, Guide Vocal samples dragged to a bar, click sounds dragged to a Click Track, Browser folders closed in a new Set and remembered after, a dismissable empty-Set prompt, and UI copy rules in AGENTS.md.
   - Follow-up (2026-11-27): New Songs start unmarked (no automatic Section); New Section Here marks 8 bars; Arrangement markers resize from either edge; Song Settings sheet (double-click a Song) with a live duration; placed Guide samples drawn as clips to the end of their bar; tracks that accept a Browser item light up while it is dragged.
   - Follow-up (2026-11-27): in a Song without a recording a new Section starts where the unmarked stretch does (no empty space, so a Count-In falls in the last bar of the Section before); Section Settings sheet (double-click a Section) with name, type, bars, and duration; a Section edge against an unmarked stretch takes its space, and a Section's end in a Song without a recording moves the later Sections with it; Option-drag copies in the Arrangement list; Tracks reorder by dragging their header and resize (height per Track, header column width).
   - Follow-up (2026-11-27): a click sound per Song on each Click Track (right-click the Click lane, or drop a click sound on a Song); the Click Track header and Metronome popover follow the current Song; deleting a Song's only Section unmarks it instead of emptying the Song; selected regions show a white frame over the waveform; Section Settings names follow the type.
   - Follow-up (2026-11-27): every clip is selectable with the white frame (Count-In clips, Click and Drone regions, placed samples); Delete on a Count-In clip turns that Count-In off, Click and Drone regions cannot be deleted; clicking a Track header or lane selects the Track (lit header and lane); the Click lane menu shows one Click Sound entry, for the Song under the pointer or else the Track.
   - Follow-up (2026-11-27): tap tempo (TAP button, ⇧T) sets the tempo at the playhead from the third tap; a run of taps is one undo step (#1).
   - Follow-up (2026-11-27): an audio region drags up or down onto another Audio Track, on its own; Move Song to Track still moves the whole Song (#3).
   - Follow-up (2026-11-27): meters carry a Grouping (metr shorthand, e.g. 2+2+3) and per-beat Accents (accented, plain, off), edited in the Time Signature sheet with beat dots; the Click, Count-in, and stems follow them (#4).
   - Follow-up (2026-11-29): metr's parser is ported (tuplets such as 3:2+2, every pulse clicks); one Signature field (plain such as 7/8, or metr such as 2+2+3, never mixed) in the Time Signature, New Song, and Song Settings sheets; the Time Signature sheet adds Accents and opens from the LCD.
   - Follow-up (2026-11-27): the Set has its own key (like its tempo): an empty Set drones in it over its 32 empty bars, and new Songs (created or imported) start in it.
4. **Analysis + tempo**: detect BPM, key, and meter, show confidence, correct manually, and add tempo changes.
5. **Export**: WAV stems, `.als`, MIDI, zip, and the pre-export checks. Check the result in Ableton and Logic.
   - Stems and zip done (2026-11-27); `.als` done (2026-11-29; checked against Live-saved Sets and parsers on 2026-11-30, still to be opened in Live); MIDI (tempo + markers) and the remaining checks to come.
   - Bounce done (2026-11-29): File ▸ Bounce (⌘B), one WAV of the preview mix, of the Entire Set, one Song, or the Cycle area (#21).
6. **Portability**: `.cued` files to move Sets between computers.
   - Done (2026-11-27): File ▸ Export Project as ▸ .cued, Open… on the start screen, and dropping a `.cued` file on the window.
7. **Transposition**: pick and test a pitch-shift library, then wire it into preview and export.
8. **Languages** (#23): the UI in English and French with i18next and react-i18next (MIT). French browsers start in French, others in English; View ▸ Language switches at once and is remembered in this browser. Text lives in `src/i18n/en.ts` and `fr.ts` (same keys, checked by a test); the domain returns codes (`Notice`, `CuedError`, export problems) and `src/i18n/text.ts` words them. French terms are in CONTEXT.md.

## Open questions

- (Resolved) Ableton target: Live 12 and 13.
- Typical Set size (number of Songs, minutes) for setting export memory limits?
- French counts stop at 6. Is that enough, or does a 7/4 Song need "7"?
