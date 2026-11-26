# 0001 - Fully client-side architecture (no server)

## Decision

Cued runs entirely in the browser as a static web app. There is no backend, no user accounts, and no cloud storage. Audio decoding, analysis, rendering, export, and storage all run on the user's device.

## Why

- **Simple**: there is no server to deploy, monitor, scale, or pay for. Any static host can serve it.
- **Private**: Song audio never leaves the user's device, so Cued never hosts copyrighted audio.
- **Offline-friendly**: once the app has loaded, everything it needs is local.

## Trade-offs

- **Import is limited to files.** Browser security rules (CORS) stop the app from downloading audio from YouTube or streaming services without a server proxy. Those sources are out of scope.
- **Export runs in the browser.** Rendering and packaging stems happens on the user's machine, which limits project size and needs careful memory use.
- **No multi-device sync and no collaboration.** Users move projects between devices with `.cued` project files.

## Considered alternatives

- **A small Node or Python server** for YouTube downloads, analysis, and DAW export. Rejected because of hosting cost and the legal risk of downloading third-party audio.
- **An Electron or Tauri desktop app.** Rejected for now because no-install web access matters more. A desktop wrapper can be added later.
