# Generated fixtures

Run `pnpm fixtures` from the workspace root. It writes only generated files under the ignored `test-fixtures/` directory. Use `manifest.json` for dimensions, expected silence boundaries, spoken sentences, and SHA-256 digests. The clip names in `sequence.otio` are relative to this folder. Link them explicitly after import.

The script verifies the hashes of both executables from the existing pinned LGPL workspace package. It never invokes FFmpeg from PATH or bootstraps a missing bundle. FFmpeg generates all source pixels and encodes JPEG, MP4 and WAV. Node's standard library writes PNG and a deliberately small two-colour lossless WebP from raw FFmpeg frames because the dependency-free build has neither image encoder.

On macOS the installed Samantha voice supplies the narration. The four segments in the speech clip are separated by exactly 1.75 seconds of zero PCM samples. On other platforms with a pinned bundle, the WAVs are skipped and the color bars clip has no audio; the manifest records the skip. No assets or voices are installed. The set is repeatable for the same FFmpeg build, platform and installed voice version. Different toolchain or OS versions can change encoded bytes.
