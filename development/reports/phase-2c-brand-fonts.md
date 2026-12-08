# Phase 2c · Brand kit and fonts

## What shipped

- **Brand Kit** (`/brand`) stores multiple kits in SQLite. Each has a name, named colors, logo asset IDs, installed font IDs and voice guidance. `brand.get {}` returns the active kit or `null`. A kit is activated explicitly. The native assistant is instructed to read it before design or brand work. The kit can be edited or deleted without modifying its linked library items.
- **Fonts** (`/fonts`) browses and searches Google Fonts, installs licensed families and accepts owner-staged TTF or OTF files. `fonts.list` reports saved face names and licenses. Install retries for an already installed catalog family return the same local library ID.
- **Canvas** accepts an installed font on new or existing text layers. Applying a kit uses either explicitly supplied layer IDs or the artboard's current selection. It commits all changes as one revision, and a single Undo restores the previous state. The first palette color and first font are defaults. Callers can choose another token or pass `null` to leave color or font unchanged. Text gets typography and color, shapes get their fill, and paths get their fill or existing stroke. Images and groups are not styled.
- Studio, MCP and agent calls use the same dispatcher. `brand.delete` always opens an owner review card, even for an owner-initiated request. Approval is one-time and bound to the exact brand revision. Removing an installed font leaves document references intact and uses default typography when those documents render.

## Implementation decisions and limits

- The key-free catalog uses the [public Google Fonts repository](https://github.com/google/fonts/blob/main/README.md) for files and license notices. Google's [catalog metadata](https://fonts.google.com/metadata/fonts) supplies display names when available. Eligible OFL 1.1 and Apache 2.0 families download their faces and unmodified notice from the same source revision. No project, asset, or search text is sent to either service. A failed refresh can use the in-process catalog snapshot. With no snapshot, the catalog displays an offline state while local import and installed fonts still work. Downloads need a connection.
- Font bundles are published atomically under `<app data>/fonts/<library-id>/` with the license notice beside the faces. A local import records its license as unknown. Font files are limited to 32 MiB, and catalog bundles to 40 faces and 96 MiB. The catalog excludes unsupported licenses or families with no recognized notice.
- [Fontkit](https://github.com/foliojs/fontkit) shapes the installed face into normalized vector outlines. Design Canvas, Sketch and Sharp use those outlines, avoiding platform font installation and font-family collisions. The phase retains all faces in a downloaded family but renders its regular/default face only. There is no weight or axis picker, line wrapping for outlined text, or color emoji rendering. Brand and Canvas pickers show up to the first 100 eligible library records returned by their read tools. The selected kit's existing links are still shown if not on that first page.
- SQLite migrations append to the existing history. Feature-owned ports have fixture or memory contracts alongside the production adapters. There are no production stubs and no Jini source edits. Font bundles are rolled back on a record-publish refusal, but crash recovery does not sweep orphan folders.

## Verification

- `pnpm check` passed once, serially. **46 tests passed**, with no failures or skips. Parity covered 45 tool operations and 74 marked controls with no gap entries. Lint, boundaries, typecheck, the English dictionary and metrics also passed.
- `pnpm build` passed. Vite reported ignored upstream `"use client"` directives and the existing warning `Some chunks are larger than 500 kB after minification.`
- `node apps/server/dist/server.mjs` booted with an isolated workspace, reported `SANAA_READY` and returned `{"ready":true}` on the health route. The compiled bundle smoke passed. A separate compiled HTTP journey verified both new history routes, live Apache-licensed installation and the saved notice, local import, outline rendering, brand activation, canvas apply/undo, real PNG bytes and approval. The smoke server stopped with exit code 0.
- A live catalog probe returned 2,049 families at the time of verification, including a real OFL download of Abel and a real Apache download of Aclonica. Automated suites use fixtures and do not depend on the network.
- The real-browser click-through could not run. Playwright first reported `Executable doesn't exist` for its expected Chromium revision. Pointing it at the installed headless Chromium produced `Target page, context or browser has been closed` and `<process did exit: exitCode=null, signal=SIGTRAP>`. The request to launch that cached browser outside the sandbox was rejected with `Rejected("approval request failed")`. No browser was downloaded. Browser interaction, Electron UI and a real model-driven turn were not verified in this phase.
- Earlier targeted checks caught an out-of-order migration (`migration '0001_fonts' is out of order or duplicated (after '0006_studio_chat')`) and Studio lint issues including `Function 'Catalog' has a complexity of 15. Maximum allowed is 10`. The migration IDs now follow the existing ledger, and the view and adapter helpers were split. All of those checks were green in the final serial run.

## Try it

```sh
pnpm install --frozen-lockfile
pnpm build
SANAA_DATA_DIR=.cache/phase-2c-try node apps/server/dist/server.mjs
```

Open the address printed as `SANAA_READY`. In **Fonts**, search for Abel or import `features/fonts/tests/fixtures/Abel-Regular.ttf`. In **Brand Kit**, create a kit, add a palette line such as `Ink = #123456`, select a default font, save and set it active. In **Canvas**, select a text layer and apply the active brand. Try Undo and then export to Library. Deleting a kit opens a review card with Approve and Decline. Stop the test host with Ctrl+C when done.

Run the focused contracts and the loopback journey without a live catalog:

```sh
node --conditions=@sanaa/source --import tsx --test --test-concurrency=1 \
  features/brand-kit/tests/brand.test.ts features/fonts/tests/fonts.test.ts \
  apps/server/tests/brand-fonts.test.ts
```
