import { defaultCraftPlatforms, type CraftRelease, type EnginePlatform } from '@sanaa/contracts';

export const unavailablePlatform = 'This engine is not available for this computer yet.';

export function supportsPlatform(release: CraftRelease, platform: NodeJS.Platform) {
  if (release.platforms) return release.platforms.includes(platform);
  return defaultCraftPlatforms.includes(platform) || Object.keys(release.artifacts).some(target => targetPlatform(target) === platform);
}

export function targetPlatform(target: string) {
  return target.split('-', 1)[0] as NodeJS.Platform;
}

export function buildFor(release: CraftRelease, target: string) {
  const platform = targetPlatform(target);
  return supportsPlatform(release, platform) ? release.artifacts[target as EnginePlatform] : undefined;
}
