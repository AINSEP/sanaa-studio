# @sanaa/ffmpeg

Studio's pinned FFmpeg distribution: the official unmodified release with GPL,
nonfree and external-library autodetection disabled, with libvpx (VP9) and libopus for WebM.
The Linux build can use Cisco OpenH264 through a small ABI forwarding adapter.

| Target | H.264 | WebM | Built on |
| --- | --- | --- | --- |
| darwin-arm64, darwin-x64 | VideoToolbox | yes | macOS |
| linux-x64 | Optional Cisco OpenH264 | yes | Linux |
| win32-x64 | Media Foundation | yes | Linux, cross-compiled |

The macOS executables run on macOS 13 and later, the desktop app's own minimum;
`scripts/verify.mjs` checks it.

macOS also provides HEVC through VideoToolbox, and every target has the native
AAC encoder. Windows N editions need Microsoft's Media Feature Pack for Media Foundation.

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
Desktop payloads include the two binaries, checksum manifest, source record,
licence texts and exact corresponding source archives. Linux desktop builds
stage the distribution built from the current checkout. Other desktop builds
stage their published release from `releases.mjs`. On macOS, verify that the
final signing workflow preserves those bytes or pin the signed helper bytes
before sealing the app. Browser/server builds can run without the package.

## Optional OpenH264 on Linux x64

**OpenH264 Video Codec provided by Cisco Systems, Inc.**

Studio builds the forwarding adapter against the pinned OpenH264 headers. The
adapter opens `libopenh264.so.8` only when Studio starts an encode with the
verified library path. The FFmpeg executables start without it, including for
probe, poster extraction and WebM. The release archive and desktop payload
contain the adapter and its source, along with the applicable notices.

On Linux x64, **Install FFmpeg** also downloads Cisco's compressed OpenH264
2.7.0 binary to the user's device when the installed build supports it and the
codec preference is enabled. Studio checks SHA-256 on the decompressed library
before installing and again before using it. The preference defaults to on.
With the codec disabled or missing, Studio can still make MP4 with a compatible
FFmpeg on PATH. Preview proxies use Studio's own encoder.

Cisco's binary licence is reproduced in
[OPENH264-BINARY-LICENSE.txt](OPENH264-BINARY-LICENSE.txt), copied from the
[official text](https://www.openh264.org/BINARY_LICENSE.txt). The Linux release archive includes it.

## Release

**FFmpeg release** (Actions) builds every target from the pinned sources, then
runs each archive on its own system (`scripts/verify.mjs`): checksums, LGPL
configuration, encoders, and a short WebM and MP4 export. Linux verification
checks that WebM works and MP4 fails with the codec off, then independently
downloads and verifies the Cisco binary and makes a real MP4 with it. A run only keeps the archives as run artifacts. It publishes
`ffmpeg-9.1-sanaa.3` only when run on `main` with `publish` ticked, which needs
the owner's go-ahead. Each target's `.tar.gz` contains `ffmpeg`, `ffprobe`, the
package descriptor, checksum manifest, `SOURCE.md`, the licence texts and a
`NOTICE` with the configure command and links to the exact corresponding
sources. The release hosts those source archives too.

`releases.mjs` names the release Studio downloads and the macOS and Windows desktop apps bundle.
To move to a new one, download the archives from the published release, compare
their SHA-256 values with the publish job log, then change the tag and the
entry for each system there. Never replace assets already pinned in Studio.

When a pin is available, **Install FFmpeg** downloads the matching archive into
Studio's data directory. Studio checks the archive SHA-256 before extracting,
then checks both executable hashes, versions and LGPL build configuration before
making the installation available.
