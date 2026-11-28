# 0004 - Permissive-license dependencies only

## Decision

Cued is open source under the MIT license (2026-11-27; it was planned as closed-source before). Runtime dependencies must use permissive licenses compatible with MIT (MIT, BSD, Apache-2.0, ISC, or Zlib), so the app as a whole can stay MIT. GPL, AGPL, and non-commercial licenses (for example Essentia.js under AGPL-3.0, Rubber Band under GPL, or CC BY-NC model weights) are not allowed.

## Consequences

- BPM, key, and meter detection use permissive libraries or our own code behind the `analysis/` adapter. Manual correction makes up for any lower accuracy.
- The pitch-shift library used for Transposition must pass the same license check.
- Every new dependency gets a license check before it is added.
- Code without a license (for example [metr](https://github.com/apc518/metr), whose metric-tree syntax Cued supports) is not copied; we write our own implementation.
- The sample pack in `public/samples/` comes from the client (see docs/plan.md); its terms are the client's, not necessarily MIT.
