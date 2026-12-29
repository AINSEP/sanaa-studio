import { openh264Flags } from '../openh264.mjs';

// One entry per platform Studio builds FFmpeg for. Every target uses the same licence settings.
const common = ['--disable-gpl', '--disable-nonfree', '--enable-libvpx', '--enable-libopus', '--pkg-config-flags=--static',
  '--disable-doc', '--disable-debug', '--disable-ffplay', '--disable-autodetect'];
// The oldest macOS the desktop app supports. Without it the compiler targets the build machine's own version.
export const minimumMacos = '13.0';
const mac = host => ({ host, exe: '', h264: 'h264_videotoolbox', libvpx: [], opus: [],
  environment: { MACOSX_DEPLOYMENT_TARGET: minimumMacos },
  flags: [...common, '--enable-videotoolbox', '--enable-audiotoolbox', '--enable-pthreads', '--disable-x86asm'] });
const cross = 'x86_64-w64-mingw32-';

// Keep Linux MP4 on the optional Cisco encoder even when the build host exposes hardware encoders.
const linuxHardwareH264 = ['amf', 'd3d12va', 'mediacodec', 'mf', 'nvenc', 'oh', 'qsv', 'rkmpp', 'v4l2m2m', 'vaapi',
  'videotoolbox', 'vulkan'].map(encoder => '--disable-encoder=h264_' + encoder);

const targets = {
  'darwin-arm64': mac('darwin-arm64'),
  'darwin-x64': mac('darwin-x64'),
  'linux-x64': { host: 'linux-x64', exe: '', h264: 'libopenh264', libvpx: [], opus: [],
    flags: [...common, '--enable-pthreads', ...openh264Flags, ...linuxHardwareH264] },
  // Cross-compiled on Linux. H.264 comes from Media Foundation, which is part of Windows.
  'win32-x64': { host: 'linux-x64', exe: '.exe', h264: 'h264_mf', cross,
    libvpx: ['--target=x86_64-win64-gcc'], opus: ['--host=x86_64-w64-mingw32', '--disable-stack-protector', '--disable-hardening'],
    notices: { 'mingw-w64-copyright': '/usr/share/doc/mingw-w64-common/copyright' },
    flags: [...common, '--arch=x86_64', '--target-os=mingw32', '--cross-prefix=' + cross, '--pkg-config=pkg-config',
      '--enable-w32threads', '--enable-mediafoundation', '--extra-ldflags=-static'] },
};

export function targetFor(name) {
  if (!Object.hasOwn(targets, name)) throw new Error('Studio has no FFmpeg build for ' + name + '.');
  return targets[name];
}
