# Video status

- Built one server-owned queue behind a `MediaEngine` port. Probe, poster, trim, concat and transcode use FFmpeg and ffprobe without a shell.
- Jobs have persistent IDs, streamed progress, cancellation and a publication boundary. Successful edits write new library assets with provenance. On restart, incomplete jobs are marked failed so they are not silently repeated.
- The queue and both repositories pass one shared suite. An additional targeted smoke test exercises the installed binaries with small generated clips.
- The installer validates both binary checksums and publishes as a pair. Production download source is deliberately absent. There is no timeline editor, WASM lane or bundled binary.
