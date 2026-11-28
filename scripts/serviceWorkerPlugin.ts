/**
 * Builds src/offline/serviceWorker.ts into `sw.js` at the root of a production
 * build and prepends its precache list: every file of the build (index.html,
 * hashed JS/CSS) and a content revision for every file in public/samples.
 * Build only, so `npm run dev` has no service worker.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

const ENTRY = 'src/offline/serviceWorker.ts';
const FILE = 'sw.js';

const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex').slice(0, 16);

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

export function serviceWorker(): Plugin {
  let publicDir = '';
  return {
    name: 'cued:service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    buildStart() {
      this.emitFile({ type: 'chunk', id: ENTRY, fileName: FILE });
    },
    generateBundle(_options, bundle) {
      const worker = bundle[FILE];
      if (!worker || worker.type !== 'chunk') this.error(`${FILE} was not built`);
      if (worker.imports.length > 0 || worker.dynamicImports.length > 0) {
        this.error(`${FILE} must not share modules with the app (imports ${worker.imports.join(', ')})`);
      }

      const shell = Object.values(bundle)
        .filter((file) => file.fileName !== FILE && !file.fileName.endsWith('.map'))
        .sort((a, b) => (a.fileName === 'index.html' ? -1 : b.fileName === 'index.html' ? 1 : a.fileName.localeCompare(b.fileName)));
      const version = hash(shell.map((file) => `${file.fileName}:${hash(file.type === 'chunk' ? file.code : file.source)}`).join('\n'));

      const samplesDir = join(publicDir, 'samples');
      const samples: Record<string, string> = {};
      for (const path of filesIn(samplesDir)) {
        samples[relative(publicDir, path).split(sep).join('/')] = hash(readFileSync(path));
      }

      const manifest = { version, shell: shell.map((file) => file.fileName), samples };
      worker.code = `const CUED_OFFLINE = ${JSON.stringify(manifest)};\n${worker.code}`;
    },
  };
}
