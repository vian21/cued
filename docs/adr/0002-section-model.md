# 0002 - Contiguous Sections, and Arrangement Items that point to Sections

## Decision

1. **Shared Cut Markers.** Each Cut Marker is the boundary between two Sections. One Section ends exactly where the next one starts, so the Sections cover the Song audio with no gaps or overlaps. Song start and Song end are fixed boundaries.
2. **Arrangement Items point to one Section.** An Arrangement Item refers to one specific Section by its stable id. It never refers to a Section Type that expands to every matching Section. Section Type is used only for the default name, the color, and the Guide Vocal sample.

## Why

- **Matches the DAW**: Logic and Ableton lay out regions back to back. The export maps directly onto that.
- **Fewer clicks**: the user places one marker per boundary instead of a start and an end for each Section.
- **No ambiguity**: gaps and overlaps cannot exist, so playback between adjacent Sections has no jumps.
- **Predictable**: choosing "Chorus" places the exact Chorus the worship leader picked. Nothing expands behind the scenes, so preview and export always agree.

## Trade-offs

- Overlapping Sections are not possible. To treat "Verse 1 + Verse 2" as one unit, the user removes the Cut Marker between them.
- Marker edits after arranging can affect Arrangement Items. How Cued handles that is in [plan.md](../plan.md#section-edits-after-arranging).

## Considered alternatives

- **A separate start and end for each Section.** Rejected: gaps cause silent jumps, overlaps make it unclear which audio plays, and neither maps cleanly to DAW regions.
- **Arrangement Items that point to a Section Type** ("Verse" plays every Verse in recorded order). Rejected: the expansion is hidden from the user and becomes unpredictable once a Section is renamed or split.
