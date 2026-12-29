export const openh264 = {
  target: 'linux-x64',
  file: 'libopenh264.so.8',
  url: 'https://ciscobinary.openh264.org/libopenh264-2.7.0-linux64.8.so.bz2',
  sha256: '1522f873a482923c5ec018a4415e1866898197528828c50f90fd300c94620df3',
  licenseUrl: 'https://www.openh264.org/BINARY_LICENSE.txt',
  credit: 'OpenH264 Video Codec provided by Cisco Systems, Inc.',
};

// This combination identifies the build that forwards encoder calls to a library at runtime.
export const openh264Flags = ['--enable-libopenh264', '--disable-decoder=libopenh264'];
