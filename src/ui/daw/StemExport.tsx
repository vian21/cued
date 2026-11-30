/**
 * Export All Tracks as Audio Files, and Export Project as Ableton Live Set:
 * the export sheet, a progress panel while the stems render, and the zip
 * download. Stems start at bar 1 and run to the end of the Set; muted Tracks
 * are exported too when they are chosen.
 *
 * The Ableton Live Set zip holds the same stems and `<Set>.als` beside them.
 * There, Include Volume and Pan sets Live's faders and pans, and the stems are
 * rendered flat, so the mix stays adjustable in Live.
 */
import { useCallback, useRef, useState } from 'react';
import { audioContext } from '../../audio/context';
import type { PlaybackPlan } from '../../audio/plan';
import type { SetDoc } from '../../domain/set';
import type { SetProjection } from '../../domain/setProjection';
import { alsFileName, writeAls } from '../../export/als';
import { type ExportProblem, problemLabel } from '../../export/checks';
import { DEFAULT_STEM_PATTERN, STEM_NAME_PRESETS, safeFileName, setNameValues, stemFileNames, stemsZipName } from '../../export/fileNames';
import { renderStems, stemBytes, stemFrames } from '../../export/stems';
import type { BitDepth } from '../../export/wav';
import type { ZipInput } from '../../export/zip';
import type { PromptSpec } from '../Dialog';
import { download } from '../files';
import { mixOf, type ViewState } from './view';

const SAMPLE_RATES = [44100, 48000] as const;

export type ExportKind = 'stems' | 'ableton';

const TITLES: Record<ExportKind, string> = {
  stems: 'Export All Tracks as Audio Files',
  ableton: 'Export Project as Ableton Live Set',
};

export function useStemExport(params: {
  set: SetDoc;
  projection: SetProjection;
  /** The plan to the end of the Set. */
  plan: PlaybackPlan;
  recordings: ReadonlyMap<string, AudioBuffer>;
  /** Pre-export checks (export/checks.ts), listed before the export sheet. */
  problems: readonly ExportProblem[];
  mix: ViewState['mix'];
  prompt: (spec: PromptSpec) => Promise<Record<string, string> | null>;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(params);
  latest.current = params;

  const run = useCallback(async (kind: ExportKind) => {
    const { set, projection, plan, recordings, problems, mix, prompt } = latest.current;
    if (set.order.length === 0 || abort.current) return;
    if (problems.length) {
      const go = await prompt({ title: 'Warning', list: problems.map(problemLabel), fields: [], submitLabel: 'Export Anyway' });
      if (!go) return;
    }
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
        { key: 'rate', label: 'Sample Rate:', kind: 'select', value: '48000', options: SAMPLE_RATES.map((r) => ({ value: String(r), label: `${r / 1000} kHz` })) },
        { key: 'depth', label: 'Bit Depth:', kind: 'select', value: '24', options: [16, 24].map((b) => ({ value: String(b), label: `${b}-bit` })) },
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
    const options = { sampleRate: Number(v['rate']), bitDepth: Number(v['depth']) as BitDepth };
    const names = fileNames(v);
    const picked = chosen(v).map(({ track }, i) => {
      const m = mixOf(mix, track);
      return { track, fileName: names[i]!, volume: withMix ? m.volume : 1, pan: withMix ? m.pan : 0 };
    });
    // A Live Set carries the mix on its faders, so its stems are flat.
    const tracks = picked.map(({ track, fileName, volume, pan }) => ({ id: track.id, fileName, ...(kind === 'stems' ? { volume, pan } : { volume: 1, pan: 0 }) }));

    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const extras: ZipInput[] = [];
      if (kind === 'ableton') {
        const stems = picked.map(({ track, fileName, volume, pan }) => ({
          name: track.name,
          kind: track.kind,
          fileName,
          frames: stemFrames(plan, options),
          sampleRate: options.sampleRate,
          fileSize: stemBytes(plan, options),
          volume,
          pan,
        }));
        extras.push({ name: alsFileName(set.title), data: await gzip(writeAls(set, projection, stems)) });
      }
      const zip = await renderStems({
        plan,
        tracks,
        recordings,
        loadSample: loadSample,
        options,
        extras,
        onProgress: setProgress,
        signal: controller.signal,
      });
      download(zip, kind === 'stems' ? stemsZipName(set.title) : `${safeFileName(set.title, 'Untitled Set')} Project.zip`);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        await prompt({ title: 'Export Failed', message: e instanceof Error ? e.message : String(e), fields: [], submitLabel: 'OK' });
      }
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }, []);

  const element =
    progress === null ? null : (
      <div className="export-progress" role="dialog" aria-label="Exporting">
        <div className="sheet">
          <h2>Exporting</h2>
          <progress value={progress} max={1} />
          <div className="row">
            <span>{Math.round(progress * 100)}%</span>
            <button type="button" className="btn" onClick={() => abort.current?.abort()}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    );

  const exportStems = useCallback(() => run('stems'), [run]);
  const exportAbleton = useCallback(() => run('ableton'), [run]);
  return { exportStems, exportAbleton, exporting: progress !== null, element };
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
