# Codex Cloud Craft AI suite

Append this line to the existing setup script in the `sanaa-studio` Codex Cloud environment.

```sh
bash development/craft-e2e/cloud/setup.sh
```

Setup needs internet access to the npm registry and GitHub release downloads, including GitHub's redirect hosts. Tasks run offline. Setup uses the normal frozen workspace install and adds the engine cache and gitignored `cloud/engines.env`. It leaves system packages alone by default. Use a cloud image with `ffmpeg` and `ffprobe` for generated fixtures and fallback frame sampling, or explicitly opt in to system installation with `CRAFT_INSTALL_FFMPEG=1` on a dedicated environment. `pdftoppm`, when already available, is the fallback PDF rasterizer. Engine setup requires x86-64 Linux and Python 3 with the standard `tarfile` data filter.

Paste [cloud/TASK.md](cloud/TASK.md) as the task prompt. To run a subset, name the selected cases in the prompt and pass the same case JSON paths to `node summarize.mjs`. For example, from this directory run `node run-case.mjs cases/07-video-square-revision.json` in the background, drive and judge it as described in the task prompt, and run `node summarize.mjs cases/07-video-square-revision.json`. Each task starts with a fresh output directory and one throwaway Studio data directory. A case ID gets one output directory per task.

The driver adapter calls Jini's `jini-driver` CLI as documented in Jini's `packages/agent-runtime/docs/external-driver.md`. It needs an `@jini-ai/agent-runtime` release that ships the CLI (0.7.31 does not), and Studio must offer the `external-driver` provider: an unpackaged test host with `JINI_EXTERNAL_DRIVER=1` and `allowExternalDriver: true`. Runner and server share `JINI_DRIVER_DIR` (default: a per-user temp directory). Keep that directory out of artifacts. Studio's engine discovery also currently rejects Linux before resolving an executable override. Most Craft adapters additionally require the macOS staging-only sandbox. Setup can provision the requested Linux binaries independently of whether this Studio version can use them. Case 09 exercises another known limitation in this revision, which accepts only video Library assets when adding or linking project clips.

The runner copies case artifacts and creates preview PNGs before asking Studio to move new Library assets to Trash, restore baseline assets that were trashed, and delete new chat conversations. Studio keeps trashed bytes and has no public deletion for Canvas documents, video projects, folders or completed video job records. Unimported uploads expire on the server. Result files expose tracked baseline differences even if the artwork passes. Module activations are shared suite setup. Activity records and in-memory job and UI state can also persist for the lifetime of the throwaway Studio instance and its temporary data directory.
