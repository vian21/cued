# 0005: The Set is the document

Date: 2026-11-26. Status: accepted (client request).

## Context

Cued opened one Song at a time, and starting required choosing an audio file. The client prepares a whole service: several Songs played back to back, exported together for the music director. They asked for a normal DAW experience, where a new project needs only a name.

## Decision

- The document is a **Set**: Songs in order, a Gap before each, and the Tracks that play over all of them. New Set asks only for a name; Songs are added with Insert Audio File or by dropping files on the timeline.
- Each Song keeps its own recording, Sections, Tempo Map, key, and Arrangement. Undo/redo and autosave cover the whole Set.
- Tracks belong to the Set. Click and Guide Vocal Tracks can be added more than once, each with its own click sound or language; there is one Audio Track and at most one Drone (it follows each Song's key).
- `setProjection.ts` lays the Songs' projections end to end and joins their output Tempo Maps. A Gap in seconds becomes one bar whose tempo makes it last that long, so every bar line stays whole for export.
- Song start and end can be moved inside the recording, and a Song can be split in two over the same recording (`audioId` is shared), for medleys and recordings of a whole service.

## Consequences

- The separate Setlist feature is no longer needed; the Set is the setlist.
- A Song belongs to one Set. Reusing a Song in another Set means inserting its file again (copying Songs between Sets can come later).
- Export works on the Set: one stem per Track over the whole timeline.
