# System Architecture

## Overview

Maintainer-only source generation is separated from ordinary offline build/test checks and the zero-dependency JavaScript/TypeScript runtime.

## 1. Maintainer Data Generation

`scripts/update-tzdata.sh` downloads the selected IANA tzdata archive once. `vzic` parses it and emits VTIMEZONE `.ics` files; `scripts/db-generator.js` replaces the compact JSON database and zone overview. Previous `src/db/` contents, including obsolete files and coverage, are removed before regeneration. Static API files are replaced in `demo/public/api/`.

The same extracted release plus matching tzcode is used by `scripts/generate-coverage.sh`. Its `zic`/`zdump` build includes `PACKRATDATA=backzone` and an empty `PACKRATLIST`. `source-offsets.py` enumerates exact source offset partitions from 1800 through 2100, including POSIX-tail transitions. `certify-offsets.cjs` compares the union of source and bundled transition boundaries, not ICU samples. For local dates from 2020, the certifier stores UTC intervals where the compact rule differs from the requested name’s source offset. Identical interval lists share storage. It verifies the corrected evaluator on every partition. Only continuous matching tails are certified per requested name, with two-day wall-time margins and an exclusive end.

`src/db/offset-coverage.json` records ranges, uncertified names, release URLs, archive SHA-256 digests, database/evaluator digests and the IANA version. Coverage is staged before source cleanup; it and `package.json`'s `tzdataVersion` are finalized after API operations succeed. The npm package `version` is independent. Generation is not transactional: a failure can leave partial outputs, but must not advance the declared release or retain old certification.

This explicit flow installs system build dependencies through existing Homebrew on macOS, apt-get on Debian/Ubuntu or apk on Alpine; a disposable environment is optional. Only non-root Linux package installation uses sudo, never the entire updater or Homebrew. Host dispatch is stub-tested, not a claim of full cross-platform regeneration. See the [data update guide](guides/data_update.md). Ordinary PR tests do not download IANA sources or regenerate certification.

## 2. Runtime Consumption

`src/tzlib.ts` exports `tzlib_get_ical_block`, `tzlib_get_offset` and `tzlib_get_timezones`. `scripts/build.js` creates CJS, ESM and two browser bundles. Its offline coverage guard rejects a mismatched committed database, evaluator or declared IANA release before compilation.

The maintainer updater adds library-defined aliases to `vzic` output before DB and API generation. Signed UTC hour aliases link to the corresponding `Etc/GMT` files (whose POSIX signs are reversed). Only the two fractional offsets without IANA targets get synthetic rules. All signed UTC aliases use their bundled rules. Colon-bearing aliases enter the database and API catalog during generation, but their ICS files are copied to the exact public paths only at Pages publication; no colon-bearing files are tracked.

VTIMEZONE exports and static ICS remain compact recurring-rule summaries, not complete historical transition databases. Generated `IST`, `NPT` and `IDT` entries link to `Asia/Kolkata`, `Asia/Kathmandu` and `Asia/Jerusalem`, respectively; their mapped identities are used for coverage and Intl, even if ICU recognizes the abbreviation. Offset lookup in `src/offset.ts` uses this policy:

1. Within the requested name's certified date range, evaluate bundled rules and any source corrections using UTC arithmetic (`src/bundled-offset.ts`).
2. Outside coverage, use runtime `Intl.DateTimeFormat` history for the requested name. Only the artificial PT/MT/CT/ET abbreviations may inherit mapped-city history if ICU rejects them.
3. If runtime support is absent or fails, extrapolate the bundled rules as best effort. Historical accuracy outside certification is not guaranteed.

Coverage reflects the selected release, not future legislation. Runtime history depends on installed ICU/tzdata. The public signed `±HHMM` format truncates historical seconds toward zero to minutes. Folds select the earlier instant; gaps use the post-forward-jump offset. See the [API guide](guides/library-usage.md) for input validation and error behavior.

## Toolchain Dependencies

Maintainer generation needs GNU make, a C compiler, pkg-config, libical/GLib development packages, Python 3.9+ with zoneinfo, curl or wget, tar and Node.js/npm (plus git for vzic refresh). `scripts/maintainer-env.sh` shares host dispatch, dependency installation, tool validation and downloader selection between maintainer scripts; coverage generation never installs packages. Ordinary library builds need Node.js/npm development dependencies, not the C toolchain. The published runtime has no npm dependencies.
