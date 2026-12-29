# React effects cleanup

The [starting inventory](react-hooks-baseline.md) groups all 43 baseline entries by rule and file.

## Parts 2 and 3

Canvas document choice and deletion history are reconciled before the commit. The existing canvas hook test covers first selection, polling suppression and advancing past a deleted drawing while the list is stale.

The derived-state rule is enabled in `.oxlintrc-hooks.json` and had no reported cases. The two Canvas entries reported under the synchronous state rule tracked selection and deletion history across reads.

The Activity bell retains its timestamp update in `apps/studio/src/shell/bell.ts:15`. It captures the wall clock when Activity is viewed and keeps the timestamp in memory even when storage is disabled. Counting directly from the activity payload would lose that distinction. Removing `activity` from its dependencies would stop acknowledging arrivals while Activity is open.

## Part 4

Editor install captures the invocation function. Caption status rechecks on focus with the current retry callback. Canvas interaction cleanup keys its callback to the existing scope. Project deletion performs the latest leave action only when the deletion condition changes.

The Privacy Settings extra-dependency baseline entry was already stale on the starting revision. The live audit reports 33 warnings after cleanup, with zero new warnings. The baseline retains the entries listed by `pnpm lint:hooks`.

The remaining extra dependencies include refresh stamps, job state, activity changes, menu signatures and DOM selection identifiers. They intentionally trigger work when those inputs change. Page-slot registration and the timeline and Sketch adapters still need dedicated verification before their dependencies can change. The rules-of-hooks entries refer to non-React callback names.
