# @sanaa/ffmpeg

Studio's pinned FFmpeg distribution. The macOS build uses the official unmodified
release tarball with GPL, nonfree and external-library autodetection disabled.
It provides H.264 and HEVC through VideoToolbox and AAC through the native
encoder. Studio currently exports H.264/AAC MP4. It does not link to the binaries.

## Build or update

1. Find a stable release at [ffmpeg.org](https://ffmpeg.org/download.html). Verify
   the release and update the single `ffmpeg` line in `package.json` with the
   version, official xz URL and independently checked SHA-256.
2. Run `pnpm ffmpeg:build` from the workspace root. The macOS Command Line Tools
   are required. No assembler or third-party media libraries are needed. The
   build checks the pinned hash and also uses the pinned FFmpeg release signing
   key if GPG is installed. It never imports keys into your normal keyring.
3. The command writes `bin/<platform>-<arch>/ffmpeg` and `ffprobe` and refreshes
   `manifest.json`, `SOURCE.md` and the upstream license text. Keep the generated
   manifest and source record with the release pin. The binaries and download
   cache stay out of Git.

Studio checks both package executables and their configuration before using
them. An absent or invalid package does not shadow the existing absolute PATH
discovery. PATH is a user-managed fallback, not a distribution shipped by Sanaa.
A full desktop payload stages the two binaries, checksum manifest, source
record, license texts and the exact corresponding source tarball. On macOS,
verify that the final signing workflow preserves those bytes or pin the signed
helper bytes before sealing the app. Browser/server builds can run without the
package.

## TODO Windows and Linux

Choose a specific [BtbN release](https://github.com/BtbN/FFmpeg-Builds/releases)
rather than the moving `latest` link. Select the matching `*-lgpl` asset, not the
GPL or nonfree variants. Pin and verify the archive SHA-256, the extracted
FFmpeg and ffprobe SHA-256 values, the build configuration and actual release
version. Keep the archive provenance and the exact corresponding source with
its notices, including any external libraries and patches. Add each supported
target to `manifest.json`, stage `.exe` files for Windows, and wire and test an
H.264 encoder available in those LGPL builds before shipping. The current
Windows and Linux CI artifacts remain explicitly PATH-only until then.
