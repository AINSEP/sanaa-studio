# FFmpeg 9.1 corresponding source

- Official, unmodified release archive: [https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz)
- SHA-256: `1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433`
- [Release signature](https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz.asc)

The macOS executables were produced with the following configure line.

```sh
./configure --disable-gpl --disable-nonfree --enable-videotoolbox --enable-audiotoolbox --disable-doc --disable-debug --disable-ffplay --enable-pthreads --disable-autodetect --disable-x86asm
```

Then run `make ffmpeg ffprobe`. There are no Sanaa patches. See `LICENSE.LGPL` and `COPYING.LGPLv2.1`. The exact tarball is retained in the build cache and included when staging the full desktop distribution.
