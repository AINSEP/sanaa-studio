# FFmpeg 9.1 corresponding source

- Official, unmodified release archive: [https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz)
- SHA-256: `1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433`
- [Release signature](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz.asc)

Each Studio release of these executables also holds the source archives: https://github.com/AINSEP/sanaa-studio/releases

The configure line differs by system. A built or downloaded copy records it in `manifest.json`, and a release archive also in `NOTICE`. The macOS executables were produced with the following one.

```sh
./configure --disable-gpl --disable-nonfree --enable-libvpx --enable-libopus --pkg-config-flags=--static --disable-doc --disable-debug --disable-ffplay --disable-autodetect --enable-videotoolbox --enable-audiotoolbox --enable-pthreads --disable-x86asm
```

Then run `make ffmpeg ffprobe`. There are no Sanaa patches. See `LICENSE.LGPL` and `COPYING.LGPLv2.1`. The exact tarball is retained in the build cache and included when staging the full desktop distribution.

## Libraries linked into the executables

Each is built unmodified from the archive below, as a static library. Its licence texts are in `third-party/`.

- libvpx 1.17.0 (BSD-3-Clause): https://github.com/webmproject/libvpx/archive/refs/tags/v1.17.0.tar.gz, SHA-256 `1020f184046187baa2985dbde38e0691f49c44088bca7a1842b0236c6081dc0a`
- opus 1.6.1 (BSD-3-Clause): https://downloads.xiph.org/releases/opus/opus-1.6.1.tar.gz, SHA-256 `6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1`
