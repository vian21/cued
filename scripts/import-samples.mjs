#!/usr/bin/env node
/**
 * Copies the client's guide and click sample pack into public/samples with
 * predictable names, and writes public/samples/manifest.json.
 *
 *   npm run samples:import -- "/path/to/Click and Guide Samples"
 *
 * Expected layout (matches the pack as delivered):
 *   <Language> Guides/Song Sections/<prefix> - <Name>.wav   e.g. "English Female - Chorus 2.wav"
 *   <Language> Guides/Dynamic Cues/<prefix> - <Name>.wav    e.g. "French Guide -  Build.wav"
 *   Click Tracks/New Click -  <Kit>-<variant>.wav           e.g. "New Click -  Classic-accents.wav"
 *   Drone Pads/<anything> <Key>.<wav|mp3|m4a|aif>           e.g. "Pad C.mp3", "Pad F#.wav", "Pad Bb.wav"
 *     One pad per key (12 files). The key is read from the end of the file name.
 *     Each pad is reduced to a DRONE_EXCERPT_SEC excerpt of its sustain (AAC, via
 *     macOS afconvert). The Drone player crossfade-loops it, so long pads stay light.
 *
 * Only the categories found in the given folder are rebuilt (guides, clicks,
 * drones); the rest of public/samples is kept. So a pack with just a
 * "Drone Pads" folder updates only the drones.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const LANGUAGES = [
  { code: 'en', label: 'English', folder: 'English Guides' },
  { code: 'fr', label: 'Français', folder: 'French Guides' },
];

const packDir = process.argv[2];
if (!packDir || !existsSync(packDir)) {
  console.error('Usage: npm run samples:import -- "<path to sample pack>"');
  process.exit(1);
}

const outDir = resolve('public/samples');
const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
manifest.guides ??= {};
manifest.clicks ??= {};
manifest.drones ??= {};
const has = (folder) => existsSync(join(packDir, folder));
const reset = (rel) => rmSync(join(outDir, rel), { recursive: true, force: true });

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stripPrefix = (file) => file.replace(/\.wav$/i, '').replace(/^.*? - +/, '').trim();
const audioFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /\.(wav|mp3|m4a|aiff?)$/i.test(f)).sort() : []);
const wavs = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => /\.wav$/i.test(f)).sort() : []);

function copy(src, rel) {
  const dest = join(outDir, rel);
  mkdirSync(join(dest, '..'), { recursive: true });
  copyFileSync(src, dest);
  return rel;
}

for (const lang of LANGUAGES) {
  if (!has(lang.folder)) continue;
  reset(`guides/${lang.code}`);
  const base = join(packDir, lang.folder);
  const entry = { label: lang.label, sections: {}, counts: {}, cues: {} };

  for (const file of wavs(join(base, 'Song Sections'))) {
    const name = stripPrefix(file);
    const target = /^\d+$/.test(name) ? 'counts' : 'sections';
    const key = target === 'counts' ? name : slug(name);
    entry[target][key] = copy(join(base, 'Song Sections', file), `guides/${lang.code}/${target}/${slug(name)}.wav`);
  }
  for (const file of wavs(join(base, 'Dynamic Cues'))) {
    const label = stripPrefix(file);
    entry.cues[slug(label)] = { label, file: copy(join(base, 'Dynamic Cues', file), `guides/${lang.code}/cues/${slug(label)}.wav`) };
  }
  // The pack records Key Change Up and Down as Dynamic Cues; they are also Section Types, so they announce a Section too.
  for (const key of ['key-change-up', 'key-change-down']) {
    if (entry.cues[key] && !entry.sections[key]) entry.sections[key] = entry.cues[key].file;
  }
  manifest.guides[lang.code] = entry;
  console.log(`${lang.code}: ${Object.keys(entry.sections).length} sections, ${Object.keys(entry.counts).length} counts, ${Object.keys(entry.cues).length} cues`);
}

if (has('Click Tracks')) {
  reset('clicks');
  manifest.clicks = {};
}
for (const file of wavs(join(packDir, 'Click Tracks'))) {
  const match = stripPrefix(file).match(/^(.+)-(accents|quarter|eighth|sixteenth)$/i);
  if (!match) continue;
  const [, kitName, variant] = match;
  const kit = slug(kitName);
  manifest.clicks[kit] ??= { label: kitName.trim() };
  manifest.clicks[kit][variant.toLowerCase()] = copy(join(packDir, 'Click Tracks', file), `clicks/${kit}/${variant.toLowerCase()}.wav`);
}
if (has('Click Tracks')) console.log(`clicks: ${Object.keys(manifest.clicks).length} kits`);

const PITCHES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };
const DRONE_SKIP_SEC = 20; // skip the pad's attack
const DRONE_EXCERPT_SEC = 60;

if (has('Drone Pads')) {
  reset('drones');
  manifest.drones = {};
  const work = mkdtempSync(join(tmpdir(), 'cued-pads-'));
  for (const file of audioFiles(join(packDir, 'Drone Pads'))) {
    const base = decodeURIComponent(file.replace(/\.[^.]+$/, '')).trim();
    const match = base.match(/([A-G])(#|b|♯|♭)?$/);
    if (!match) {
      console.warn(`  skipped "${file}": no key (C, C#, Db, ...) at the end of the name`);
      continue;
    }
    const raw = match[1] + (match[2] ? (match[2] === '♯' || match[2] === '#' ? '#' : 'b') : '');
    const key = FLATS[raw] ?? raw;
    if (!PITCHES.includes(key)) continue;
    const rel = `drones/${key.replace('#', 's').toLowerCase()}.m4a`;
    mkdirSync(join(outDir, 'drones'), { recursive: true });
    excerptToAac(join(packDir, 'Drone Pads', file), join(outDir, rel), work);
    manifest.drones[key] = rel;
  }
  rmSync(work, { recursive: true, force: true });
  const missing = PITCHES.filter((k) => !manifest.drones[k]);
  console.log(`drones: ${12 - missing.length}/12 keys${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
}

/** Decodes any audio file, keeps DRONE_EXCERPT_SEC after DRONE_SKIP_SEC, and encodes AAC. macOS only (afconvert). */
function excerptToAac(src, dest, work) {
  const run = (...args) => {
    const r = spawnSync('afconvert', args, { stdio: 'pipe' });
    if (r.status !== 0) throw new Error(`afconvert ${args.join(' ')} failed: ${r.stderr}`);
  };
  const full = join(work, 'full.wav');
  const cut = join(work, 'cut.wav');
  run('-f', 'WAVE', '-d', 'LEI16', src, full);
  writeFileSync(cut, sliceWav(readFileSync(full), DRONE_SKIP_SEC, DRONE_EXCERPT_SEC));
  run('-f', 'm4af', '-d', 'aac', '-b', '192000', cut, dest);
}

/** Cuts [startSec, startSec + lengthSec) out of a 16-bit PCM WAV. */
function sliceWav(buf, startSec, lengthSec) {
  let pos = 12;
  let fmt = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') fmt = buf.subarray(pos + 8, pos + 8 + size);
    if (id === 'data') {
      const channels = fmt.readUInt16LE(2);
      const rate = fmt.readUInt32LE(4);
      const frame = channels * 2;
      const data = buf.subarray(pos + 8, pos + 8 + size);
      const total = data.length / frame;
      const start = Math.min(Math.floor(startSec * rate), Math.max(0, total - lengthSec * rate));
      const pcm = data.subarray(start * frame, Math.min(total, start + lengthSec * rate) * frame);
      const header = Buffer.alloc(44);
      header.write('RIFF', 0);
      header.writeUInt32LE(36 + pcm.length, 4);
      header.write('WAVEfmt ', 8);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(channels, 22);
      header.writeUInt32LE(rate, 24);
      header.writeUInt32LE(rate * frame, 28);
      header.writeUInt16LE(frame, 32);
      header.writeUInt16LE(16, 34);
      header.write('data', 36);
      header.writeUInt32LE(pcm.length, 40);
      return Buffer.concat([header, pcm]);
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error('No PCM data found');
}

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${manifestPath}`);
