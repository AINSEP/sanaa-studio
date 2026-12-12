import { defaultCraftPlatforms, type CraftRelease, type EnginePlatform } from '@sanaa/contracts';

export const unavailablePlatform = 'This engine is not available for this computer yet.';

export function supportsPlatform(release: CraftRelease, platform: NodeJS.Platform) {
  return (release.platforms ?? defaultCraftPlatforms).includes(platform);
}

export function targetPlatform(target: string) {
  return target.split('-', 1)[0] as NodeJS.Platform;
}

export function buildFor(release: CraftRelease, target: string) {
  const platform = targetPlatform(target);
  return supportsPlatform(release, platform) ? release.artifacts[target as EnginePlatform] : undefined;
}
