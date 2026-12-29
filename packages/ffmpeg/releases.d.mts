export const releasePage: string;
export function releaseAsset(file: string): string;
export const publishedArchives: Record<string, { url: string; sha256: string }>;
export const publishedInstaller: {
  tag: string;
  version: string;
  license: string;
  archives: typeof publishedArchives;
};
