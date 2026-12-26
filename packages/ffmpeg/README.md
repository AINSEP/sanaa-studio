# @sanaa/ffmpeg

Studio's pinned FFmpeg distribution: the official unmodified release with GPL,
nonfree and external-library autodetection disabled, and two libraries linked in
for WebM, libvpx (VP9) and libopus. Studio does not link to the binaries.

| Target | H.264 | WebM | Built on |
| --- | --- | --- | --- |
| darwin-arm64, darwin-x64 | VideoToolbox | yes | macOS |
| linux-x64 | none | yes | Linux |
| win32-x64 | Media Foundation | yes | Linux, cross-compiled |

The macOS executables run on macOS 13 and later, the desktop app's own minimum;
`scripts/verify.mjs` checks it.

macOS also provides HEVC through VideoToolbox, and every target has the native
AAC encoder. Linux has no H.264 encoder that works without GPL code or
particular hardware, so it offers WebM. Windows N editions need Microsoft's
Media Feature Pack for Media Foundation.

## Build or update

1. Find a stable release at [ffmpeg.org](https://ffmpeg.org/download.html). Verify
   the release and update the single `ffmpeg` line in `package.json` with the
   version, official xz URL and independently checked SHA-256.
   The libraries are pinned the same way, under `libraries`.
2. Run `pnpm ffmpeg:build` from the workspace root. It needs a C toolchain,
   `make`, `pkg-config` and, on x64, `nasm`. `FFMPEG_TARGET=win32-x64` on Linux
   cross-compiles for Windows and also needs mingw-w64. The build checks the
   pinned hashes and also uses the pinned FFmpeg release signing key if GPG is
   installed. It never imports keys into your normal keyring.
3. The command writes `bin/<platform>-<arch>/ffmpeg` and `ffprobe`, the library
   licence texts in `third-party/`, and refreshes `manifest.json`, `SOURCE.md`
   and the upstream license text. Keep the generated manifest and source record
   with the release pin. The binaries and download cache stay out of Git.

Studio checks both package executables and their configuration before using
them. An absent or invalid package does not shadow the existing absolute PATH
discovery. PATH is a user-managed fallback, not a distribution shipped by Sanaa.
A full desktop payload stages the two binaries, checksum manifest, source
record, license texts and the exact corresponding source tarball. On macOS,
verify that the final signing workflow preserves those bytes or pin the signed
helper bytes before sealing the app. Browser/server builds can run without the
package.

## Release

**FFmpeg release** (Actions) builds every target from the pinned sources, then
runs each archive on its own system (`scripts/verify.mjs`): checksums, LGPL
configuration, encoders, and a short WebM and, where there is an H.264 encoder,
MP4 export. A run only keeps the archives as run artifacts. It publishes
`ffmpeg-9.1-sanaa.2` only when run on `main` with `publish` ticked, which needs
the owner's go-ahead. Each target's `.tar.gz` contains `ffmpeg`, `ffprobe`, the
package descriptor, checksum manifest, `SOURCE.md`, the licence texts and a
`NOTICE` with the configure command and links to the exact corresponding
sources. The release hosts those source archives too.

Studio still downloads `ffmpeg-9.1-sanaa.1` (macOS, no WebM). For the follow-up
pin, download the archives from the published release, compare their SHA-256
values with the publish job log, then set each entry in
`apps/server/src/adapters/media/release-pin.ts` to `state: 'published'` with
its archive URL and SHA-256. Never replace assets already pinned in Studio.
The installer's download and extraction use macOS system tools, so Windows and
Linux also need that wired before their pins are added.

When a pin is available, **Install FFmpeg** downloads the matching archive into
Studio's data directory. Studio checks the archive SHA-256 before extracting,
then checks both executable hashes, versions and LGPL build configuration before
making the installation available.
