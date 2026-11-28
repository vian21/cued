/** Loads public/samples/manifest.json (written by scripts/import-samples.mjs). */
import { useEffect, useState } from 'react';

export interface GuideLanguage {
  label: string;
  sections: Record<string, string>;
  counts: Record<string, string>;
  cues: Record<string, { label: string; file: string }>;
}

export interface SampleManifest {
  guides: Record<string, GuideLanguage>;
  clicks: Record<string, { label: string; accents?: string; quarter?: string; eighth?: string; sixteenth?: string }>;
  drones: Record<string, string>;
}

export const SAMPLES_BASE = `${import.meta.env.BASE_URL}samples/`;

let pending: Promise<SampleManifest | null> | null = null;

function loadManifest(): Promise<SampleManifest | null> {
  pending ??= fetch(`${SAMPLES_BASE}manifest.json`)
    .then((r) => (r.ok ? (r.json() as Promise<SampleManifest>) : null))
    .catch(() => null);
  return pending;
}

export function useSampleManifest(): SampleManifest | null {
  const [manifest, setManifest] = useState<SampleManifest | null>(null);
  useEffect(() => {
    let live = true;
    void loadManifest().then((m) => live && setManifest(m));
    return () => {
      live = false;
    };
  }, []);
  return manifest;
}

/** A library key as a name: "pre-chorus" → "Pre Chorus". */
export const prettifyKey = (key: string) => key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** What a placed cue says, as shown on a Guide Vocal Track. */
export function cueLabel(lang: GuideLanguage | undefined, kind: 'cue' | 'name' | 'count', key: string): string {
  if (kind === 'name') return prettifyKey(key);
  if (kind === 'count') return key;
  return lang?.cues[key]?.label ?? prettifyKey(key);
}

/** Guide Vocal samples dragged from the Browser carry this type, with `{ kind, key }` as JSON. */
export const CUE_MIME = 'application/x-cued-cue';
/** Click sounds dragged from the Browser carry this type, with the kit id. */
export const CLICK_MIME = 'application/x-cued-click';

export interface CueDrag {
  kind: 'cue' | 'name' | 'count';
  key: string;
}
