# Cued

A cue and guide creator for worship leaders to streamline communication with music directors
on section arrangements, guides, and DAW exports. Cued is a planning tool, not a live
performance engine — the exported project is used in a DAW during rehearsal.

## Language

### Core domain

**Song**:
An audio recording with associated metadata (BPM, key, time signature, sections, arrangements).
A Song can belong to many Setlists.
_Avoid_: Track, piece, file.

**Setlist**:
An ordered collection of Songs for a service or event. Songs play sequentially with a configurable
gap during preview. A Setlist exports as a single DAW project.
_Avoid_: Playlist, service plan.

**Arrangement**:
The ordered sequence of Sections that defines how a Song is structured. A Song can have multiple
Arrangements (e.g. "Full Band", "Acoustic"). Each Arrangement is a list of Arrangement Items.
_Avoid_: Structure, flow, plan.

**Arrangement Item**:
A placement of a Section in an Arrangement, with its own repeat count. The same Section can appear
multiple times in an Arrangement with different repeat counts (e.g. Verse (x2), Chorus (x1),
Verse (x1)).
_Avoid_: Block, row, entry.

**Section**:
A named structural unit of a Song (e.g. "Verse 1", "Chorus", "Bridge"). A Section is defined by
the region between two consecutive Cut Markers on the timeline. A Section has exactly one Cut
(start marker) and shares its end boundary with the next Section's start marker. Sections are
auto-numbered intrinsically (by their order in the original song): the first appearance of "Verse"
is "Verse 1", the second is "Verse 2", regardless of arrangement order.
_Avoid_: Part, segment, region.

**Cut Marker**:
A boundary point placed on the waveform timeline. Two consecutive Cut Markers define one Section.
Markers are shared: the end of one Section is the start of the next, forming a contiguous
partition of the audio. Cut Markers snap to the bar grid by default.
_Avoid_: Split point, slice, break.

**Blank Section**:
A placeholder Section with a user-defined number of bars but no audio. Used for planning sections
not present in the original recording (e.g. planned instrumental solos). Guides continue through
Blank Sections.

### Views

**Arrangement View**:
Horizontal block-based layout showing the Section sequence. Each block displays the Section name,
repeat count, duration in bars, and color coding by Section type (Verse=blue, Chorus=red, etc.).
Blocks can be dragged to reorder. Two-way synced with the Timeline View.

**Timeline View**:
Beat/bar-based detailed view showing the audio waveform, beat ruler, Section labels, Cut Markers,
playhead, and Track Lanes. Supports continuous zoom, drag-to-reorder, resize, split, and merge.

**Cut Mode**:
The mode entered automatically after a Song is loaded. The Cut tool is active by default.
User clicks at bar boundaries to place Cut Markers, defining Sections. Alternates with
Arrangement View and Timeline View via tabs.

### Tracks

**Track Lane**:
A visual and playback lane in the Timeline View. Four fixed lanes:
- **Audio**: The original Song audio or silence (if muted or during Blank Sections).
- **Metronome**: Sampled click sounds at the Song's BPM and time signature.
- **Drone**: Pre-recorded pad sample in the Song's key. Auto-switches key when transposed.
- **Guide Vocal**: Pre-recorded voice announcing Section name and count-in. Custom Section names
  produce silence (no TTS fallback).

Each Track Lane has independent mute/solo.

**Guide Track**:
Any non-audio Track Lane: Metronome, Drone, or Guide Vocal. Collectively called "guides."

**Count-In**:
The transitional bar(s) at the end of one Section that announces the next Section name and counts
into it. Embedded in the Guide Vocal track. Duration is configurable (1-2 bars) depending on tempo.
Pattern: "[Section Name]... 2, 3, 4" (or "1, 2, 3, 4" for 2-bar count-ins).

### Import & Analysis

**Import**:
The process of loading a Song into Cued via YouTube URL (experimental, yt-dlp WASM), file upload,
or starting blank. After audio is loaded: BPM, key, and time signature are auto-detected
(Essentia.js WASM), metadata is fetched from MusicBrainz/AcousticBrainz, beats are aligned
to the waveform, and the app enters Cut Mode.

**Tempo Map**:
For Songs with variable tempo (rubato, live recordings), beat positions are detected individually
forming a tempo automation rather than a single BPM value. The bar grid bends to match the audio.

**Transposition**:
Real-time pitch shifting of the Audio track lane via Web Audio API. Tempo is preserved.
Drone auto-follows the transposed key. Transposition is for preview only — exported audio
uses the original pitch.

## Relationships

- A **Setlist** contains an ordered list of **Songs** (many-to-many).
- A **Song** has one or more **Arrangements**.
- An **Arrangement** contains an ordered list of **Arrangement Items**.
- Each **Arrangement Item** references one **Section** with a repeat count.
- A **Section** is bounded by two consecutive **Cut Markers** (1:1 with the region between markers).
- A **Song** has exactly four **Track Lanes**: Audio, Metronome, Drone, Guide Vocal.
- The **Arrangement View** and **Timeline View** are two-way synced projections of the same Arrangement.
- **Arrangement Item** → repeats expand into → consecutive **Section** placements on the timeline.
- **Transposition** of a Song → auto-switches **Drone** key.
- **Export** → a **Setlist** becomes a single DAW project (.logicx or .als); each **Song** becomes
  labeled WAV stems.

## Example dialogue

> **Worship Leader:** "I imported 'How Great Thou Art' and cut it into Verse, Chorus, Bridge.
> For this Sunday I want Verse (x1), Chorus (x2), Verse (x1), Bridge (x1), Chorus (x2).
> Add a blank 8-bar instrumental before the last Chorus."
>
> **Cued:** Creates the Arrangement. Auto-numbers sections based on original song order.
> Places the Blank Section. Guide Vocal announces each section name with a count-in.
> Metronome and Drone run throughout, including the blank section.
>
> **Worship Leader:** "I want a 2-bar count-in for the first section only, 1-bar for the rest."
>
> **Cued:** Configures per-section count-in lengths in the Guide Vocal track.
>
> **Worship Leader:** "Transpose to D. Preview with drone only, mute the audio."
>
> **Cued:** Real-time transposes the audio. Drone auto-switches to D. Mutes the original audio.
> User hears drone + guide vocals + metronome against the rearranged section structure.
>
> **Worship Leader:** "Export as Logic Pro project."
>
> **Cued:** Generates a .logicx with audio regions placed per the arrangement (repeats expanded),
> tempo map, section markers, and track names/colors. Muted guide tracks are optionally included.

## Flagged ambiguities

- "Block" was used to mean **Arrangement Item** — resolved: Arrangement Item is the model entity,
  "block" is a UI term for how it's rendered in Arrangement View.
- "Track" was ambiguous between **Track Lane** (a visual/playback lane) and "audio track" (a DAW
  concept) — resolved: Track Lane for the app's lanes, "audio track" only in export context.
- "Guide" was used loosely for metronome, drone, and guide vocal — resolved: collectively called
  **Guide Tracks**, individually named as above.
