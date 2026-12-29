# Coverage sweep

Node 24.22.3 V8 coverage for the root test suite on the sweep branch, based on `a73d8840982367f60c04a947bb7e050fbc9f800d`. The run loaded the new project retry, credential refusal, managed download and job commit cases. The stale approval case was exercised separately.

The instrumented run reported 1,692 tests, 1,682 passes, 8 failures and 2 platform skips. The eight failures were media or fixture setup failures in the run before an LGPL FFmpeg was available. The summary retained coverage from the run. Browser, native Linux lockdown and scheduled real-engine suites are outside this table.

Percentages combine covered and total counts for tracked JavaScript and TypeScript source files in Node's coverage event. The file column includes unloaded sources so a high percentage across loaded files does not hide a whole unvisited entry point. The source inventory excludes declarations, test helpers, test fixtures and generated output. A dash means there were no measured constructs of that kind.

| Area | Loaded / tracked source files | Lines | Branches | Functions |
| --- | ---: | ---: | ---: | ---: |
| `apps/agent` | 1 / 1 | 100.00% | 100.00% | — |
| `apps/desktop` | 13 / 26 | 85.02% | 92.52% | 84.21% |
| `apps/server` | 161 / 163 | 96.14% | 88.41% | 93.06% |
| `apps/studio` | 180 / 199 | 81.93% | 87.52% | 71.39% |
| `features/anicraft` | 5 / 5 | 100.00% | 100.00% | 100.00% |
| `features/brand-kit` | 7 / 8 | 98.36% | 88.76% | 100.00% |
| `features/canvas` | 28 / 29 | 98.18% | 92.69% | 98.69% |
| `features/chat` | 12 / 14 | 98.95% | 94.13% | 97.86% |
| `features/deckcraft` | 7 / 8 | 97.66% | 94.92% | 93.94% |
| `features/designcraft` | 10 / 10 | 92.99% | 93.10% | 88.68% |
| `features/effectcraft` | 7 / 8 | 98.38% | 91.46% | 94.23% |
| `features/figcraft` | 7 / 8 | 98.06% | 94.52% | 97.78% |
| `features/filmcraft` | 7 / 8 | 99.74% | 96.15% | 94.12% |
| `features/fixture` | 3 / 6 | 100.00% | 100.00% | 100.00% |
| `features/fonts` | 7 / 8 | 100.00% | 87.18% | 97.50% |
| `features/lightcraft` | 7 / 9 | 97.63% | 90.54% | 93.62% |
| `features/materialcraft` | 11 / 11 | 98.52% | 86.75% | 97.56% |
| `features/media-library` | 10 / 11 | 99.77% | 96.08% | 94.81% |
| `features/pdfcraft` | 11 / 14 | 99.26% | 91.72% | 94.51% |
| `features/photocraft` | 22 / 23 | 95.08% | 92.52% | 81.67% |
| `features/project` | 19 / 20 | 98.85% | 91.57% | 99.03% |
| `features/soundcraft` | 7 / 8 | 98.69% | 93.59% | 93.75% |
| `features/texturecraft` | 10 / 10 | 98.96% | 92.21% | 93.48% |
| `features/vectorcraft` | 7 / 8 | 98.49% | 95.83% | 95.12% |
| `features/video` | 8 / 9 | 100.00% | 90.65% | 98.51% |
| `packages/canvas-konva` | 5 / 9 | 79.53% | 91.25% | 75.93% |
| `packages/canvas-sketch` | 6 / 9 | 100.00% | 88.98% | 96.83% |
| `packages/chat-agent` | 23 / 23 | 94.83% | 83.08% | 86.12% |
| `packages/command-history` | 1 / 1 | 100.00% | 100.00% | 100.00% |
| `packages/command-search` | 2 / 2 | 100.00% | 95.60% | 100.00% |
| `packages/contracts` | 31 / 31 | 99.25% | 95.13% | 96.30% |
| `packages/craft` | 11 / 12 | 97.87% | 92.39% | 94.94% |
| `packages/ffmpeg` | 6 / 10 | 66.00% | 87.10% | 65.00% |
| `packages/font-engines` | 9 / 9 | 98.14% | 93.06% | 98.81% |
| `packages/project-formats` | 4 / 4 | 96.86% | 87.69% | 96.30% |
| `packages/trace-sqlite` | 2 / 2 | 100.00% | 88.24% | 100.00% |
| `packages/vector-paper` | 4 / 4 | 98.76% | 86.08% | 98.46% |
| `Total` | 671 / 740 | 92.66% | 89.51% | 87.34% |

## Behavior selected for the sweep

| Area | Existing proof | Gap exercised |
| --- | --- | --- |
| Saving and project data | [Canvas save ordering](../../apps/studio/tests/canvas-save.test.ts#L48) and [project history across restarts](../../apps/server/tests/project.test.ts#L126). | Retrying project creation after editing and restarting preserves both the saved document and its history. Conflicting parameters leave the saved project intact. |
| Deleting and approval cards | [Project deletion and Library isolation](../../apps/server/tests/project.test.ts#L261) and [approval input binding](../../apps/server/tests/approval-subjects.test.ts#L76). | A card for an earlier revision cannot delete an edited project or be applied to the newer revision. |
| Secrets | [Nested credential redaction](../../apps/server/tests/policy.test.ts#L55). | Returned failures and thrown refusals keep their codes while masking details in direct and owner-dispatched agent results. |
| Installation and checksums | [Archive checksum validation with an injected archive port](../../apps/server/tests/installer.test.ts#L128) and [real engine archive validation](../../apps/server/tests/engine-installer.test.ts#L160). | The production FFmpeg download adapter reads altered bytes from a loopback server and leaves no published or staging state. |
| Job cancellation | [Queued cancellation and shutdown in the video contract](../../features/video/testing/index.ts#L23) and [caption mix cleanup](../../apps/server/tests/caption-cancel.test.ts#L12). | Cancellation during the commit phase leaves the successful result in SQLite. A later cancellation returns the same saved job. |

Broad percentages helped identify where to look. The weakest loaded coverage included FFmpeg release tooling, the desktop and Studio apps, and the canvas renderer. The cases above prioritize durable writes, approval and credential boundaries, installation and job completion. Native-only paths are listed separately.

## Reproducing the measurement

Use the same suite globs and scheduled-test exclusions as [the root test runner](../../development/scripts/test.mjs#L5). Run the expanded list with `node --conditions=@sanaa/source --import tsx --test --test-concurrency=4 --experimental-test-coverage` and a Node test reporter that serializes `event.data.summary` for `test:coverage`. Intersect the resulting file paths with the tracked source inventory and sum Node's covered and total counts separately for each area.
