# 0004 - Permissive-license dependencies only

## Decision

Cued is closed-source, commercial software. Runtime dependencies must use permissive licenses (MIT, BSD, Apache-2.0, ISC, or Zlib). GPL, AGPL, and non-commercial licenses (for example Essentia.js under AGPL-3.0, Rubber Band under GPL, or CC BY-NC model weights) are not allowed.

## Consequences

- BPM, key, and meter detection use permissive libraries or our own code behind the `analysis/` adapter. Manual correction makes up for any lower accuracy.
- The pitch-shift library used for Transposition must pass the same license check.
- Every new dependency gets a license check before it is added.
