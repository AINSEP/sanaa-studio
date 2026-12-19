const disallowed = /(?:^|\s)--enable-(?:gpl|nonfree|version3)(?=\s|=|$)/;

export function isLgplBuildconf(buildconf) {
  const flags = buildconf.split(/\s+/);
  return !disallowed.test(buildconf) && flags.includes('--disable-gpl') && flags.includes('--disable-nonfree');
}
