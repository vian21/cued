# Cued

Cued is a cue and guide creator for worship leaders. They use it to plan Section arrangements, guide tracks, and DAW exports for rehearsal. Cued is a planning tool, not a live performance engine: the music director plays the exported project in a DAW.

This file is the glossary. Use these terms in code, UI copy, and docs. Product scope and architecture are in [docs/plan.md](docs/plan.md). Decisions are recorded in [docs/adr/](docs/adr/).

## Language

### Core Domain

**Song**:
An audio recording with musical metadata (BPM, key, time signature, Tempo Map), its Sections, and an Arrangement.
_Avoid_: Track, piece, file.

**Setlist**:
An ordered collection of Songs for a service or event, with a gap between consecutive Songs.
_Avoid_: Playlist, service plan.

**Arrangement**:
The ordered list of Arrangement Items that defines how a Song is played in rehearsal.
_Avoid_: Structure, flow, plan.

**Arrangement Item**:
One placement of a specific Section in an Arrangement, with a repeat count. The same Section can be placed more than once.
_Avoid_: Block (a "block" is only how an Arrangement Item looks in the Arrangement View), row, entry.

**Section**:
A region of Song audio between two consecutive Cut Markers. Each Section has a Section Type and a Section Name, and keeps a stable identity across marker edits.
_Avoid_: Part, segment, region.

**Section Type**:
The musical category of a Section, such as Intro, Verse, Pre Chorus, Chorus, Bridge, Instrumental, Vamp, Tag, Ending, or Outro (19 types; they match the Guide Vocal samples). It sets the default Section Name and the color, and it is the fallback for choosing a Guide Vocal sample.
_Avoid_: Section label, cue type.

**Section Name**:
The name users see on a Section. It defaults to the Section Type. Users may change it, for example to "Chorus 1". Cued does not number Sections automatically.
_Avoid_: Label, title.

**Cut Marker**:
A boundary point on the waveform. The Cut Markers split the Song audio into consecutive regions with no gaps or overlaps. Song start and Song end are fixed boundaries. Cut Markers snap to bars by default.
_Avoid_: Split point, slice, break.

**Section Extension**:
Extra bars added after a Section's audio when the rehearsal needs that Section to run longer than the recording. The Audio lane is silent during the extension, but the Guide Tracks keep playing.
_Avoid_: Blank Section, empty section.

### Views

**Cut Mode**:
The mode opened after Import. The Cut tool is active, and the user places Cut Markers to define Sections.

**Arrangement View**:
A horizontal row of blocks, one per Arrangement Item. Each block shows the Section Name, repeat count, length in bars, and Section Type color. The user changes order and repeat counts here.

**Timeline View**:
A bar-and-beat view of the waveform, beat ruler, Cut Markers, playhead, Section Names, and Track Lanes. The user makes precise timing edits here.

### Tracks

**Track Lane**:
A lane for display and playback in the Timeline View. Each lane has its own mute and solo. There are four fixed lanes:
- **Audio**: the Song audio. It is silent while muted and during a Section Extension.
- **Metronome**: a click that follows the Tempo Map and time signature.
- **Drone**: a pad sample in the Song's key (or in the transposed key).
- **Guide Vocal**: recorded spoken cues in English or French. They announce Section Names, Count-Ins, and Dynamic Cues. The sample is chosen by exact Section Name first ("Chorus 2"), then by Section Type ("Chorus"). If neither exists, the cue is silent. There is no text-to-speech.

**Guide Track**:
Any Track Lane except Audio: Metronome, Drone, or Guide Vocal.
_Avoid_: Guide.

**Dynamic Cue**:
A spoken performance instruction such as "All In", "Build", "Last Time", or "Key Change Up". It is placed at a bar inside an Arrangement Item and plays on the Guide Vocal lane.
_Avoid_: Cue (by itself), instruction.

**Count-In**:
A Guide Vocal cue that announces the next Section and counts into it, for example "Chorus... 2, 3, 4". It plays over the last one or two bars before that Section. Before the first Section it plays over added pre-roll bars.

### Import, Analysis, and Export

**Import**:
Loading a Song from an audio file, or starting a blank Song. Import gives a Song draft, which then opens in Cut Mode.

**Tempo Map**:
The detected or edited beat positions of a Song. It can describe a constant BPM or a changing tempo.

**Transposition**:
A key change, chosen by the user, that shifts the pitch of the Audio and Drone lanes without changing tempo.

**Export**:
Turning the expanded Arrangement timing into DAW-ready files: audio rendered from the Track Lanes, a Tempo Map, and Section markers.

## Relationships

- A **Setlist** holds an ordered list of **Songs**. A Song can belong to many Setlists.
- A **Song** has one **Arrangement** in the MVP.
- An **Arrangement** holds an ordered list of **Arrangement Items**. Each one points to one **Section** and has a repeat count.
- A **Section** sits between two consecutive boundaries (Cut Markers, Song start, or Song end).
- Repeats in an **Arrangement Item** become back-to-back copies of its Section in the timeline. The timeline is always computed from the Arrangement; it is never stored.
- The **Arrangement View** and the **Timeline View** both display the same Arrangement.
- **Transposition** changes the **Drone** key along with the Audio pitch.

## Resolved Ambiguities

- "Block" means how an **Arrangement Item** is drawn in the Arrangement View. It is not a model entity.
- "Track" means a **Track Lane** inside Cued. "Audio track" is used only for exported DAW tracks.
- "Guide" means a **Guide Track**.
- "Blank Section" was replaced by **Section Extension**. There is no Section without audio.
- An **Arrangement Item** points to one specific Section, never to a Section Type. See ADR 0002.
