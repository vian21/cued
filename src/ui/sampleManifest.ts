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
}

let pending: Promise<SampleManifest | null> | null = null;

function loadManifest(): Promise<SampleManifest | null> {
  pending ??= fetch(`${import.meta.env.BASE_URL}samples/manifest.json`)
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
