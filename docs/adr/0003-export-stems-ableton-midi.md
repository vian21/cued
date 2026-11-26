# 0003 - Export as WAV stems, an Ableton project, and a MIDI file (no .logicx)

## Decision

An export is a zip that contains:
- one full-length WAV stem for each selected Track Lane, all starting at bar 1,
- an Ableton Live `.als` project that places those stems and includes the tempo map and Section locators,
- a Standard MIDI file with the tempo map and Section markers.

## Why

- The `.als` format is gzipped XML. Others have documented it well enough that the browser can generate it.
- Logic's `.logicx` stores its project data in an undocumented binary file. Writing that file means reverse-engineering it, and it could break with any Logic update.
- Stems plus a MIDI file work in every DAW, Logic included. The MD drops the stems at bar 1 and imports the MIDI file for tempo and markers.

## Consequences

- Logic users take one extra import step. If MDs push back on that, a Final Cut Pro XML export (which Logic imports with markers and tempo) is the next thing to evaluate.
- Every exporter reads the same projection and guide schedule. None of them recomputes timing on its own.
