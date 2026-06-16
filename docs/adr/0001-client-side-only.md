# 0001 — Fully client-side architecture (no server)

Cued runs entirely in the browser as a Progressive Web App. There is no backend server,
no user accounts, no cloud storage. All audio processing, analysis, DAW project
generation, and data persistence happen client-side.

## Why

- **Simplicity**: No server to deploy, monitor, scale, or pay for. The app is a static site.
- **Privacy**: Song audio never leaves the user's device. No legal exposure from hosting
  copyrighted audio or proxying YouTube downloads.
- **Offline**: Full PWA offline support is natural when everything is local.
- **Zero ops cost**: Free to host on any static hosting (Vercel, Netlify, GitHub Pages).

## Trade-offs

- **YouTube import is experimental**: yt-dlp compiled to WASM is slow and may not work in
  all browsers. File upload is the primary, reliable import path.
- **DAW export is complex**: Generating .logicx and .als XML bundles in the browser requires
  reverse-engineered format knowledge. Build complexity is higher than server-side
  generation with established libraries.
- **No multi-device sync**: Users must manually transfer projects between devices
  (future: .cued project file export).
- **No collaboration**: Single-user by design.

## Considered alternatives

- **Minimal Node.js server** for YouTube (yt-dlp), BPM detection (librosa), and DAW export.
  Rejected to avoid hosting costs and legal exposure from downloading YouTube audio.
- **Electron/Tauri desktop app** for native filesystem and process access. Rejected because
  web distribution (no install) is a higher priority. Desktop wrapper can come later.
