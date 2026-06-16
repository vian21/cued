# 0002 — Shared cut markers with contiguous section model

Cut Markers are shared boundaries between Sections. The end of one Section is exactly
the start of the next, forming a contiguous partition of the Song audio. There are no
gaps or overlaps between Sections. Each Section is defined by the region between two
consecutive Cut Markers (a 1:1 relationship between section and cut-region).

## Why

- **Matches DAW behavior**: Logic and Ableton both use contiguous regions on the timeline.
  Exporting to these formats is natural when the model mirrors theirs.
- **Simpler UX**: Users place one marker per boundary, not start/end pairs per section.
  Fewer clicks, less cognitive load.
- **No ambiguity**: There's no question about what happens in gaps or overlaps — they
  don't exist.
- **Clean playback**: When the arrangement plays Section A then Section B, the transition
  is seamless because their audio regions are adjacent in the source.

## Trade-offs

- **Cannot have overlapping sections**: If a user wanted a Section that spans verses
  1-2 as one unit, they'd need to create a new Cut at the combined range. This is
  mitigated by the fact that Sections are referenceable by type (all "Verse" cuts
  play when "Verse" is placed).
- **Section names map to multiple cuts**: A Section type like "Verse" may have
  multiple Cut regions in the source audio. The Arrangement Item "Verse" triggers all
  Verse-tagged Cuts in intrinsic order.

## Considered alternatives

- **Independent start/end per section**: Each Section owns its own start and end
  time, independent of other Sections. Allows overlaps and gaps. Rejected because
  gaps create silent jumps during playback and overlaps create confusion about
  which audio plays. DAW exports have no natural mapping for overlapping regions.
