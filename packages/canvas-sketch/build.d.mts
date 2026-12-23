/** The files a host's build must emit so the sketch library loads its fonts, and ships their licences, from the host. */
export function sketchBuildAssets(): AsyncGenerator<{ fileName: string; source: Uint8Array }>;
