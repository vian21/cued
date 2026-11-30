/**
 * Audio exports, each a sheet, then a progress panel while it renders, then a
 * download:
 * - Export All Tracks as Audio Files: a zip of stems from bar 1 to the end of
 *   the Set. Muted Tracks are exported too when they are chosen.
 * - Export Project as Ableton Live Set: the same sheet, then a zip of the
 *   stems and `<Set>.als` beside them. Include Volume and Pan sets Live's
 *   faders and pans there, and the stems are rendered flat, so the mix stays
 *   adjustable in Live.
 * - Bounce: one WAV of the mix as preview plays it (mute and solo
 *   included), of the whole Set, one Song, or the Cycle area.
 */
import { useCallback, useRef, useState } from 'react';
import { audioContext } from '../../audio/context';
import type { CycleRange } from '../../audio/engine';
import type { LaneMix } from '../../audio/mix';
import type { PlaybackPlan } from '../../audio/plan';
import type { SetDoc } from '../../domain/set';
import type { SetProjection } from '../../domain/setProjection';
import { alsFileName, writeAls } from '../../export/als';
import { type BounceRange, bounceChannels, bounceFileName, bounceRange, renderBounce } from '../../export/bounce';
import { type ExportProblem, problemLabel } from '../../export/checks';
import { DEFAULT_STEM_PATTERN, STEM_NAME_PRESETS, safeFileName, setNameValues, stemFileNames, stemsZipName } from '../../export/fileNames';
import { type RenderOptions, wavBytes, wavFrames } from '../../export/render';
import { renderStems, stemRange } from '../../export/stems';
import type { BitDepth } from '../../export/wav';
import type { ZipInput } from '../../export/zip';
import type { Field, PromptSpec } from '../Dialog';
import { download } from '../files';

const SAMPLE_RATES = [44100, 48000] as const;

const FORMAT_FIELDS: Field[] = [
  { key: 'rate', label: 'Sample Rate:', kind: 'select', value: '48000', options: SAMPLE_RATES.map((r) => ({ value: String(r), label: `${r / 1000} kHz` })) },
  { key: 'depth', label: 'Bit Depth:', kind: 'select', value: '24', options: [16, 24].map((b) => ({ value: String(b), label: `${b}-bit` })) },
];
export type ExportKind = 'stems' | 'ableton';

const TITLES: Record<ExportKind, string> = {
  stems: 'Export All Tracks as Audio Files',
  ableton: 'Export Project as Ableton Live Set',
};

const formatOf = (v: Record<string, string>): RenderOptions => ({ sampleRate: Number(v['rate']), bitDepth: Number(v['depth']) as BitDepth });

export function useAudioExport(params: {
  set: SetDoc;
  projection: SetProjection;
  /** The plan to the end of the Set. */
  plan: PlaybackPlan;
  recordings: ReadonlyMap<string, AudioBuffer>;
  /** Pre-export checks (export/checks.ts), listed before the export sheet. */
  problems: readonly ExportProblem[];
  /** The preview mix by Track id. */
  mix: Readonly<Record<string, LaneMix>>;
  master: number;
  /** The Cycle area, on or off; null when there is none. */
  cycle: CycleRange | null;
  cycleOn: boolean;
  prompt: (spec: PromptSpec) => Promise<Record<string, string> | null>;
}) {
  const [progress, setProgress] = useState<{ title: string; done: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(params);
  latest.current = params;

  /** The Warning sheet when there are problems; false when the user cancels. */
  const confirm = async () => {
    const { set, problems, prompt } = latest.current;
    if (set.order.length === 0 || abort.current) return false;
    if (!problems.length) return true;
    return !!(await prompt({ title: 'Warning', list: problems.map(problemLabel), fields: [], submitLabel: 'Export Anyway' }));
  };

  const run = async (title: string, failTitle: string, fileName: string, render: (onProgress: (done: number) => void, signal: AbortSignal) => Promise<Blob>) => {
    const controller = new AbortController();
    abort.current = controller;
    setProgress({ title, done: 0 });
    try {
      download(await render((done) => setProgress({ title, done }), controller.signal), fileName);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        await latest.current.prompt({ title: failTitle, message: e instanceof Error ? e.message : String(e), fields: [], submitLabel: 'OK' });
      }
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const exportTracks = async (kind: ExportKind) => {
    if (!(await confirm())) return;
    const { set, projection, plan, recordings, mix, prompt } = latest.current;
    const values = setNameValues(set, new Date());
    const chosen = (x: Record<string, string>) => set.tracks.flatMap((t, i) => (x[`track:${t.id}`] === 'true' ? [{ track: t, number: i + 1 }] : []));
    const fileNames = (x: Record<string, string>) =>
      stemFileNames(
        x['pattern'] ?? '',
        chosen(x).map(({ track, number }) => ({ number, name: track.name })),
        values,
      );
    const v = await prompt({
      title: TITLES[kind],
      submitLabel: 'Export',
      wide: true,
      fields: [
        ...set.tracks.map((t, i) => ({ key: `track:${t.id}`, label: i === 0 ? 'Tracks:' : '', kind: 'checkbox' as const, value: true, text: t.name })),
        ...FORMAT_FIELDS,
        { key: 'mix', label: 'Mix:', kind: 'checkbox', value: true, text: 'Include Volume and Pan' },
        {
          key: 'preset',
          label: 'File Names:',
          kind: 'select',
          value: DEFAULT_STEM_PATTERN,
          wide: true,
          options: [...STEM_NAME_PRESETS.map((p) => ({ value: p.pattern, label: p.label })), { value: '', label: 'Custom' }],
        },
        { key: 'pattern', label: 'Pattern:', kind: 'text', value: DEFAULT_STEM_PATTERN },
        { key: 'example', label: '', kind: 'computed', compute: (x) => fileNames(x)[0] ?? '' },
      ],
      // A preset fills in the pattern; a pattern typed by hand shows its preset, or Custom.
      update: (next, prev) => {
        if (next['preset'] !== prev['preset'] && next['preset']) return { ...next, pattern: next['preset'] };
        if (next['pattern'] !== prev['pattern']) return { ...next, preset: STEM_NAME_PRESETS.find((p) => p.pattern === next['pattern'])?.pattern ?? '' };
        return next;
      },
      validate: (x) => (set.tracks.some((t) => x[`track:${t.id}`] === 'true') ? null : 'Choose at least one Track.'),
    });
    if (!v) return;
    const withMix = v['mix'] === 'true';
    const options = formatOf(v);
    const names = fileNames(v);
    const picked = chosen(v).map(({ track }, i) => {
      const m = mix[track.id];
      return { track, fileName: names[i]!, volume: withMix && m ? m.volume : 1, pan: withMix && m ? m.pan : 0 };
    });
    // A Live Set carries the mix on its faders, so its stems are flat.
    const tracks = picked.map(({ track, fileName, volume, pan }) => ({ trackId: track.id, fileName, ...(kind === 'stems' ? { volume, pan } : { volume: 1, pan: 0 }) }));
    const zipName = kind === 'stems' ? stemsZipName(set.title) : `${safeFileName(set.title, 'Untitled Set')} Project.zip`;
    await run('Exporting', 'Export Failed', zipName, async (onProgress, signal) => {
      const extras: ZipInput[] = [];
      if (kind === 'ableton') {
        const range = stemRange(plan);
        const stems = picked.map(({ track, fileName, volume, pan }) => ({
          name: track.name,
          kind: track.kind,
          fileName,
          frames: wavFrames(range, options.sampleRate),
          sampleRate: options.sampleRate,
          fileSize: wavBytes(range, options),
          volume,
          pan,
        }));
        extras.push({ name: alsFileName(set.title), data: await gzip(writeAls(set, projection, stems)) });
      }
      return renderStems({ plan, tracks, recordings, loadSample, options, extras, onProgress, signal });
    });
  };

  const exportStems = useCallback(() => exportTracks('stems'), []);
  const exportAbleton = useCallback(() => exportTracks('ableton'), []);

  const bounce = useCallback(async () => {
    if (!(await confirm())) return;
    const { set, projection, plan, recordings, mix, master, cycle, cycleOn, prompt } = latest.current;
    const songs = projection.songs.flatMap(({ songId }) => {
      const doc = set.songs[songId];
      return doc ? [{ songId, title: doc.song.title }] : [];
    });
    const v = await prompt({
      title: 'Bounce',
      submitLabel: 'Bounce',
      fields: [
        {
          key: 'range',
          label: 'Range:',
          kind: 'select',
          value: cycle && cycleOn ? 'cycle' : 'set',
          options: [
            { value: 'set', label: 'Entire Set' },
            ...songs.map((s) => ({ value: `song:${s.songId}`, label: s.title })),
            ...(cycle ? [{ value: 'cycle', label: 'Cycle' }] : []),
          ],
        },
        ...FORMAT_FIELDS,
      ],
    });
    if (!v) return;
    const choice = v['range'] ?? 'set';
    const song = choice.startsWith('song:') ? songs.find((s) => s.songId === choice.slice(5)) : undefined;
    const which: BounceRange = song ? { kind: 'song', songId: song.songId } : choice === 'cycle' ? { kind: 'cycle' } : { kind: 'set' };
    const range = bounceRange(plan, projection, which, cycle);
    const channels = bounceChannels(
      set.tracks.map((t) => t.id),
      mix,
    );
    await run('Bouncing', 'Bounce Failed', bounceFileName(song?.title ?? set.title), (onProgress, signal) =>
      renderBounce({ plan, channels, master, range, recordings, loadSample, options: formatOf(v), onProgress, signal }),
    );
  }, []);

  const element =
    progress === null ? null : (
      <div className="export-progress" role="dialog" aria-label={progress.title}>
        <div className="sheet">
          <h2>{progress.title}</h2>
          <progress value={progress.done} max={1} />
          <div className="row">
            <span>{Math.round(progress.done * 100)}%</span>
            <button type="button" className="btn" onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );

  return { exportStems, exportAbleton, bounce, exporting: progress !== null, element };
}

/** A Live Set is gzipped XML; the browser's CompressionStream does the gzip. */
function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

const samples = new Map<string, Promise<AudioBuffer | null>>();

function loadSample(url: string): Promise<AudioBuffer | null> {
  let pending = samples.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((bytes) => audioContext().decodeAudioData(bytes))
      .catch(() => null);
    samples.set(url, pending);
  }
  return pending;
}
