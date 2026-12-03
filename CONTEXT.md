# Cued

Cued is a cue and guide creator for worship leaders. They use it to plan Section arrangements, guide tracks, and DAW exports for rehearsal. Cued is a planning tool, not a live performance engine: the music director plays the exported project in a DAW.

This file is the glossary. Use these terms in code, UI copy, and docs. Product scope and architecture are in [docs/plan.md](docs/plan.md). Decisions are recorded in [docs/adr/](docs/adr/).

## Language

### Core Domain

**Song**:
One song in a Set, with musical metadata (BPM, key, time signature, Tempo Map), its Sections, and an Arrangement. A Song may have a recording, or none: a Song without one is created with a name and a length in bars, for arranging and singing along. Its length is the bars its Arrangement plays, repeats included; changing it (in Song Settings, or by dragging the Song's end) adds or removes unmarked bars at the end of the Arrangement, and never lengthens or cuts a marked Section.
_Avoid_: Track, piece, file.

**Set**:
The document a user creates, saves, and opens: an ordered list of Songs for a service or event, played back to back on one timeline with a Gap before each Song, plus the Tracks that play over all of them. A new Set needs only a name; Songs are added with New Song or by inserting audio files. The Set has its own tempo, used by an empty Set and as the start of each new Song.
_Avoid_: Project, Setlist, playlist, service plan.

**Gap**:
Silence before a Song in a Set, in bars (at the previous Song's last tempo) or seconds. Guide Vocals and Drones are silent during a Gap. The Click keeps time through a Gap in bars and pauses for a Gap in seconds.

**Arrangement**:
The ordered list of Arrangement Items that defines how a Song is played in rehearsal.
_Avoid_: Structure, flow, plan.

**Arrangement Item**:
One placement of a specific Section in an Arrangement, with a repeat count. In a Song with a recording, the same Section can be placed more than once and repeated, replaying the same audio. In a Song without one, a copy or a repeat (Repeat, Duplicate, Option-drag) gets a new Section of its own, with the same type, name, and length, and its bars go where the item goes, so the Song's bars stay in Arrangement order (the Drone playing there stretches over the new bars); the two share nothing, so each can change on its own (a Chorus, then the Chorus with a key change). A Song always keeps at least one: deleting its only item unmarks that Section instead, so the Song stays in the Set.
_Avoid_: Block, row, entry.

**Section**:
A stretch of a Song between two consecutive Cut Markers. Each Section has a Section Type and a Section Name, and keeps a stable identity across marker edits. A new Song is one **unmarked** Section (no type, no name, no marker, no Count-In); the user marks Sections in it with New Section Here, and resizes them by dragging a marker's edges or in Section Settings. In a Song without a recording there is no empty space between Sections: a new Section starts where the unmarked stretch does, and making a Section longer or shorter moves the Sections after it.
_Avoid_: Part, segment, region.

**Section Type**:
The musical category of a Section, such as Intro, Verse, Pre Chorus, Chorus, Bridge, Instrumental, Vamp, Tag, Ending, Outro, Key Change Up, or Key Change Down (21 types; they match the Guide Vocal samples). It sets the default Section Name and the color, and it is the fallback for choosing a Guide Vocal sample. A Key Change Section is the stretch where the band modulates; the Drone Regions say which key the pad plays on each side of it.
_Avoid_: Section label, cue type.

**Section Name**:
The name users see on a Section. It defaults to the Section Type. Users may change it, for example to "Chorus 1". Cued does not number Sections automatically.
_Avoid_: Label, title.

**Cut Marker**:
A boundary point on the waveform. The Cut Markers split the Song audio into consecutive regions with no gaps or overlaps. Cut Markers snap to bars by default.

**Song Boundary**:
The Song start and Song end inside its recording. They can be moved (Set Song Start Here, Set Song End Here) to trim count-offs or applause; Sections left outside are dropped. Split Song Here turns one recording into two Songs, for a medley or a recording of a whole service.
_Avoid_: Split point, slice, break.

**Section Extension**:
Extra bars added after a Section's audio when the rehearsal needs that Section to run longer than the recording. The Audio lane is silent during the extension, but the Guide Tracks keep playing.
_Avoid_: Blank Section, empty section.

### Views

**Scissors**:
The tool that cuts an Audio region, which places a Cut Marker in its Section. ⌘T does the same at the playhead.

**Tracks Area**:
The main window, modeled on Logic Pro. Global tracks sit at the top (Songs, Arrangement, Tempo, Signature), then the ruler, then one lane per Track. It always shows the arranged Set.

**Songs Row**:
The top global track: one block per Song with its key, tempo, and Gap. Songs are reordered, renamed, split, and trimmed here.

**Arrangement Track**:
The global track that shows one arrangement marker per Arrangement Item. Users reorder, copy, and configure Arrangement Items here.

**Arrangement List**:
The right panel's first tab, like Ardour's Arrangement sidebar: every Song with its Arrangement Items and their start and end bars. Items are dragged to reorder, Option-dragged to copy.

**Browser**:
The right panel's second tab, like Ableton's browser: one searchable tree of Songs and their Sections, Dynamic Cues, Guide Vocal samples, Click Sounds, and Drone Keys.

### Tracks

**Track**:
A named lane of the Set for display, playback, and export (one stem each). Each Track has its own mute, solo, volume, and pan. A new Set has one of each kind; any kind can be added more than once (for example an English and a French guide) or deleted:
- **Audio**: Song recordings. Each recording plays on one Audio Track (the first, unless moved), and a single region (Arrangement item) can be moved to another Audio Track on its own; a deleted Track's audio moves back to its Song's Track, or the first one. It is silent while muted and during a Section Extension.
- **Click**: a metronome with its own click sound, following the Tempo Map and time signature, on every beat of the Set. A Song can have its own click sound on a Click Track; the other Songs use the Track's. The Track's controls show the sound at the current Song (the selected one, else the one at the playhead).
- **Drone**: a pad in each Song's key (or the transposed key), played over the Song's Drone Regions. An empty Set drones in the Set's own key over its empty bars; every new Song starts in the Set's key, so the Drone carries on over it.
- **Guide Vocal**: recorded spoken cues in its own language (English or French). They announce Section Names, Count-Ins, and Dynamic Cues. The sample is chosen by exact Section Name first ("Chorus 2"), then by Section Type ("Chorus"). If neither exists, the cue is silent. There is no text-to-speech.

**Drone Region**:
A stretch of a Song where the Drone plays, in the Song's key or a key of its own. A Song starts with one Drone Region over the whole Song. A key dropped from the Browser starts a region where it lands, filling the Song to the next Drone or the Song end, whatever the Sections; dropped inside a Drone, it is a key change from there. Regions are resized by their edges (an edge dragged into the next region trims it, or removes it when it covers all of it), and deleted to leave bars with no Drone. They sit in the recording like Sections, so they follow the Arrangement through repeats and reorders, and a region that reaches the Song end follows it when the Song gets longer. Changing a region's key never changes the Song's key or the audio pitch.

**Grouping**:
How a bar is built. The time signature is typed either plain (`4/4`, `7/8`) or in the metr shorthand with no bottom number, where metr works out the signature: `3+2` is 5/8, `3*2+2` is 3+3+2, `[3+2]*2`, and tuplets such as `3:2+2` (a triplet in the time of 2, then 2: 2/4 with 5 pulses). Never a mix of the two. Part of the meter at a tempo change. Without one, a bar is one group of whole beats.

**Accent**:
How the Click plays a pulse of the bar: accented (the downbeat sound), plain, or off. The Click plays every pulse, tuplet pulses included. By default the first pulse of each group is accented. Set per meter by clicking the dots in the Time Signature sheet.

**Guide Track**:
Any Track except Audio: Click, Drone, or Guide Vocal.
_Avoid_: Guide.

**Dynamic Cue**:
A spoken performance instruction such as "All In", "Build", "Last Time", or "Key Change Up". It is placed at a bar inside an Arrangement Item and plays on the Guide Vocal lane.
_Avoid_: Cue (by itself), instruction.

**Placed Guide Sample**:
A Dynamic Cue, spoken Section Name, or count dragged from the Browser to a bar of a Guide Vocal Track. Like a Dynamic Cue, it belongs to the Arrangement Item it lands in and moves with it.

**Count-In**:
A Guide Vocal cue that announces the next Section and counts into it, for example "Chorus... 2, 3, 4". It plays over the last one or two bars before that Section. Before the first Section it plays over added pre-roll bars. It counts every beat of the bar: "Verse... 2, 3" in 3/4, "Verse... 2, 3, 4, 5, 6" in 6/8. A Key Change Up or Key Change Down Dynamic Cue counts in like a 2-bar Count-In: its name in its bar, then "1, 2, 3, 4" in the next.

**Playback Count-in**:
Click bars (1, 2, or 4) before playback starts, like Logic's count-in. It is heard even when the Click Tracks are muted. Not to be confused with the spoken Count-In.

### Import, Analysis, and Export

**Import**:
Inserting an audio file into a Set (Insert Audio File…, or dropping files on the timeline). Each file becomes a new Song with one Section.

**Tempo Map**:
The detected or edited beat positions of a Song: tempo segments, each with a BPM and a time signature (beats per bar and a note value such as 6/8). It can describe a constant BPM or a changing tempo. The Tempo track draws it as a line whose points drag to change the tempo.

**Transposition**:
A key change, chosen by the user, that shifts the pitch of the Audio and Drone lanes without changing tempo.

**Export**:
Turning the expanded Arrangement timing into DAW-ready files: one audio stem per Track, a Tempo Map, and Section markers.

**Bounce**:
One stereo WAV of the Set's mix as preview plays it (each Track's volume, pan, mute, and solo, and the master volume), of the whole Set, one Song, or the Cycle area. Unlike stems, it follows preview mute and solo.

## French UI Terms

The UI is in English or French (View ▸ Language). French follows Logic Pro and Ableton Live in French, in sentence case, with a no-break space before “:” and “?”. Use these terms for the domain nouns everywhere in `src/i18n/fr.ts`:

| English | Français |
|---|---|
| Set | set |
| Song | chanson |
| Section | section |
| Section Type | type de section |
| Section Name | nom de section |
| Arrangement | arrangement |
| Arrangement Item | élément d’arrangement |
| Arrangement List | liste d’arrangement |
| Section Extension | extension de section |
| Gap | pause |
| Track | piste |
| Audio / Click / Guide Vocal / Drone Track | piste audio / de clic / de voix guide / de drone |
| Guide Track | piste guide |
| Dynamic Cue | indication dynamique |
| Count-In (spoken) and Playback Count-in | décompte |
| Click, Metronome | clic, métronome |
| Tempo Map | carte de tempo |
| Time signature | signature rythmique |
| Key | tonalité |
| Transposition | transposition |
| Bar, beat | mesure, temps |
| Playhead | tête de lecture |
| Cycle | cycle |
| Snap | magnétisme |
| Browser | navigateur |
| Scissors | ciseaux |
| Export, stems | exporter, pistes (fichiers audio) |
| Bounce | bounce |

Section Types: Intro, Couplet, Pré-refrain, Refrain (Chorus), Post-refrain, Ritournelle (Refrain), Pont, Interlude, Instrumental, Solo, Breakdown, Turnaround, Vamp, Tag, A cappella, Rap, Exhortation, Fin (Ending), Outro, Modulation montante (Key Change Up), Modulation descendante (Key Change Down).

Only the UI is translated. What the user stored in a Set is data and keeps its language: Song titles, Section Names, Track names. A new Section is named after its Section Type in English, because Section Names pick Guide Vocal samples, whose names are English in every language pack; a new Track is named in the UI language. A Guide Vocal Track's language is its own setting, separate from the UI language. Sample, cue, and click sound names come from the sample pack, key names stay letters (C, F#m), and shortcuts stay as Logic shows them.

## Relationships

- A **Set** holds an ordered list of **Songs** and a list of **Tracks**. A Song belongs to one Set.
- A **Song** has one **Arrangement** in the MVP.
- An **Arrangement** holds an ordered list of **Arrangement Items**. Each one points to one **Section** and has a repeat count.
- A **Section** sits between two consecutive boundaries (Cut Markers, Song start, or Song end).
- Repeats in an **Arrangement Item** become back-to-back copies of its Section in the timeline. The timeline is always computed from the Arrangement; it is never stored.
- The **Arrangement Track**, the **Arrangement List**, and the Tracks show the same arranged Set.
- **Transposition** changes the **Drone** key along with the Audio pitch.
- A **Song** has zero or more **Drone Regions**; they never overlap.

## Resolved Ambiguities

- An arrangement marker is how an **Arrangement Item** is drawn on the Arrangement Track. It is not a separate model entity.
- "Track" means a **Track** of the Set. Exported audio files are stems.
- Free text Markers were removed (2026-11-26): the Songs Row and the Arrangement Track carry the structure.
- "Guide" means a **Guide Track**.
- "Blank Section" was replaced by **Section Extension**. There is no Section without audio.
- An **Arrangement Item** points to one specific Section, never to a Section Type. See ADR 0002.
