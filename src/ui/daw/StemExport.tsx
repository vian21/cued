/**
 * Export All Tracks as Audio Files: the export sheet, a progress panel while
 * the stems render, and the zip download. Stems start at bar 1 and run to the
 * end of the Set; muted Tracks are exported too when they are chosen. The zip
 * also holds a MIDI file with the Tempo Map and markers, from the same bar 1.
 */
import { useCallback, useRef, useState } from 'react';
import { audioContext } from '../../audio/context';
import type { PlaybackPlan } from '../../audio/plan';
import type { SetDoc } from '../../domain/set';
import type { SetProjection } from '../../domain/setProjection';
import { midiFileName, writeMidi } from '../../export/midi';
import { renderStems } from '../../export/stems';
import type { BitDepth } from '../../export/wav';
import { fileEntry } from '../../export/zip';
import type { PromptSpec } from '../Dialog';
import { mixOf, type ViewState } from './view';

const SAMPLE_RATES = [44100, 48000] as const;

export function useStemExport(params: {
  set: SetDoc;
  projection: SetProjection;
  /** The plan to the end of the Set. */
  plan: PlaybackPlan;
  recordings: ReadonlyMap<string, AudioBuffer>;
  missing: readonly string[];
  mix: ViewState['mix'];
  prompt: (spec: PromptSpec) => Promise<Record<string, string> | null>;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef(params);
  latest.current = params;

  const exportStems = useCallback(async () => {
    const { set, projection, plan, recordings, missing, mix, prompt } = latest.current;
    if (set.order.length === 0 || abort.current) return;
    if (missing.length) {
      const go = await prompt({ title: 'Missing Recordings', message: missing.join(', '), fields: [], submitLabel: 'Export Anyway' });
      if (!go) return;
    }
    const v = await prompt({
      title: 'Export All Tracks as Audio Files',
      submitLabel: 'Export',
      fields: [
        ...set.tracks.map((t, i) => ({ key: `track:${t.id}`, label: i === 0 ? 'Tracks:' : '', kind: 'checkbox' as const, value: true, text: t.name })),
        { key: 'rate', label: 'Sample Rate:', kind: 'select', value: '48000', options: SAMPLE_RATES.map((r) => ({ value: String(r), label: `${r / 1000} kHz` })) },
        { key: 'depth', label: 'Bit Depth:', kind: 'select', value: '24', options: [16, 24].map((b) => ({ value: String(b), label: `${b}-bit` })) },
        { key: 'mix', label: 'Mix:', kind: 'checkbox', value: true, text: 'Include Volume and Pan' },
      ],
      validate: (x) => (set.tracks.some((t) => x[`track:${t.id}`] === 'true') ? null : 'Choose at least one Track.'),
    });
    if (!v) return;
    const withMix = v['mix'] === 'true';
    const tracks = set.tracks
      .filter((t) => v[`track:${t.id}`] === 'true')
      .map((t) => {
        const m = mixOf(mix, t);
        return { id: t.id, name: t.name, volume: withMix ? m.volume : 1, pan: withMix ? m.pan : 0 };
      });

    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const zip = await renderStems({
        plan,
        tracks,
        recordings,
        loadSample: loadSample,
        options: { sampleRate: Number(v['rate']), bitDepth: Number(v['depth']) as BitDepth },
        extras: [fileEntry(midiFileName(set.title), writeMidi(set, projection))],
        onProgress: setProgress,
        signal: controller.signal,
      });
      download(zip, `${set.title} Stems.zip`);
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

  return { exportStems, exporting: progress !== null, element };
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

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
