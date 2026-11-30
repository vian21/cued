/**
 * Domain values worded for the UI, in the current language: toast notices,
 * export problems, errors, Gaps, and Section Type labels.
 */
import type { Notice } from '../domain/project';
import type { SectionType } from '../domain/sectionTypes';
import type { Gap, TrackKind } from '../domain/set';
import { CuedError } from '../errors';
import type { ExportProblem } from '../export/checks';
import { formatNumber, t } from './index';

export function noticeText(n: Notice): string {
  const join = (...parts: Array<string | null>) => parts.filter((p) => p !== null).join(' · ');
  const updated = (count: number) => (count > 0 ? t('notice.itemsUpdated', { count }) : null);
  switch (n.kind) {
    case 'songRemoved':
      return t('notice.songRemoved', { song: n.song });
    case 'trackDeleted':
      return t('notice.trackDeleted', { track: n.track });
    case 'sectionSplit':
      return join(t('notice.sectionSplit', { section: n.section ?? t('notice.section') }), updated(n.itemsUpdated));
    case 'sectionsMerged':
      return join(t('notice.sectionsMerged', { section: n.section ?? t('notice.section') }), updated(n.itemsUpdated));
    case 'mergedByTempo':
      return join(t('notice.mergedByTempo', { count: n.sections }), t('notice.itemsUpdatedShort', { count: n.itemsUpdated }));
    case 'songTrimmed':
      return join(
        n.edge === 'start' ? t('notice.songStartMoved') : t('notice.songEndMoved'),
        n.itemsRemoved > 0 ? t('notice.itemsRemoved', { count: n.itemsRemoved }) : null,
      );
    case 'songSplit':
      return t('notice.songSplit', { song: n.song });
    case 'arrangementReset':
      return t('notice.arrangementReset');
    case 'undone':
      return t('notice.undone');
    case 'redone':
      return t('notice.redone');
  }
}

/** A problem as a short value for the export Warning sheet: "Song 2 · No Sections". */
export function problemText(p: ExportProblem): string {
  return p.kind === 'missingRecording' ? t('export.missingRecording', { song: p.song }) : t('export.noSections', { song: p.song });
}

/** What went wrong, for a sheet: our own errors in the UI language, others (from the browser) as they come. */
export function errorText(e: unknown): string {
  if (e instanceof CuedError) {
    const { code } = e;
    return code === 'damaged' ? t('error.damaged', { name: e.values['name'] ?? '' }) : t(`error.${code}`);
  }
  return e instanceof Error ? e.message : String(e);
}

export function gapText(gap: Gap): string {
  if (gap.value === 0) return t('gap.none');
  return gap.unit === 'bars' ? t('gap.bars', { count: gap.value }) : t('gap.seconds', { value: formatNumber(gap.value, 1) });
}

export function sectionTypeLabel(type: SectionType): string {
  return t(`sectionType.${type}`);
}

/** The names new Tracks get, in the UI language. Once created, a name is the user's data. */
export function trackNames(): Record<TrackKind, string> {
  return { audio: t('trackName.audio'), metronome: t('trackName.metronome'), guide: t('trackName.guide'), drone: t('trackName.drone') };
}
