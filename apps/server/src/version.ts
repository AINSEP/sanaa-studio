import manifest from '../package.json' with { type: 'json' };

/** The version the server reports, read from its own package. */
export const appVersion = manifest.version;
