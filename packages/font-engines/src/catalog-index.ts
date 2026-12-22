import { catalogFamily, fontBytesLimit, fontFilename, fontLicenseFile, type CatalogFamily, type FontLicenseFile } from '@sanaa/contracts';
import { z } from 'zod';

const tree = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/), truncated: z.literal(false),
  tree: z.array(z.object({ path: z.string(), type: z.string(), size: z.number().int().nonnegative().optional() })).max(50_000) });
const labels = z.object({ familyMetadataList: z.array(z.object({ family: z.string() })).max(10_000) });
export const metadata = (input: unknown) => labels.parse(input).familyMetadataList;
const directory = /^(ofl|apache)\/([a-z0-9][a-z0-9-]{0,119})\/([^/]+)$/;
const notices = { ofl: ['OFL.txt'], apache: ['LICENSE.txt', 'LICENSE', 'APACHE.txt'] };
const familyMax = 96 * 1024 * 1024;
type Blob = { name: string; size: number };
type Group = { license: 'ofl' | 'apache'; key: string; files: Blob[]; notice?: Blob & { name: FontLicenseFile } };
export type CatalogEntry = { family: CatalogFamily; files: Blob[]; notice: NonNullable<Group['notice']>; directory: string };
export type CatalogIndex = { commit: string; entries: CatalogEntry[] };

export function buildIndex(input: unknown, options: { names: ReturnType<typeof metadata> }) {
  const parsed = tree.parse(input);
  const names = new Map(options.names.map(item => [item.family.toLowerCase().replace(/[^a-z0-9]/g, ''), item.family]));
  const groups = new Map<string, Group>();
  for (const row of parsed.tree) addBlob(groups, row);
  const entries = new Map<string, CatalogEntry>();
  for (const group of groups.values()) {
    const item = indexEntry(group, { name: names.get(group.key.replaceAll('-', '')) });
    // The same slug can survive a license migration. Prefer the OFL version.
    if (item && (!entries.has(group.key) || group.license === 'ofl')) entries.set(group.key, item);
  }
  return { commit: parsed.sha, entries: [...entries.values()].sort((a, b) => a.family.name.localeCompare(b.family.name)) };
}
function addBlob(groups: Map<string, Group>, row: z.infer<typeof tree>['tree'][number]) {
  if (row.type !== 'blob' || !row.size) return;
  const parsed = parsePath(row.path);
  if (!parsed) return;
  const { license, key, name } = parsed;
  const dir = license + '/' + key;
  const group = groups.get(dir) ?? { license, key, files: [] };
  const notice = findNotice({ name, size: row.size }, license);
  if (notice) group.notice = notice;
  if (fontFilename.safeParse(name).success) group.files.push({ name, size: row.size });
  groups.set(dir, group);
}
function indexEntry(group: Group, options: { name?: string }): CatalogEntry | undefined {
  const { files, notice, key, license } = group;
  const first = files[0];
  if (!notice || !first || files.length > 40) return;
  if (files.some(file => file.size > fontBytesLimit) || files.reduce((total, file) => total + file.size, 0) > familyMax) return;
  const family = catalogFamily.safeParse({ key, name: options.name ?? prettyName(first.name),
    license: license === 'ofl' ? 'OFL-1.1' : 'Apache-2.0' });
  // One family the contract cannot describe is left out; the rest of the catalog stays available.
  if (!family.success) return;
  return { family: family.data, files, notice, directory: license + '/' + key };
}
function prettyName(filename: string) {
  return (filename.split(/[\[.]/)[0] ?? filename).replace(/-.*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
}

function parsePath(path: string) {
  const [, license, key, name] = directory.exec(path) ?? [];
  return (license === 'ofl' || license === 'apache') && key && name ? { license, key, name } as const : undefined;
}
function findNotice(file: Blob, license: Group['license']) {
  const notice = fontLicenseFile.safeParse(file.name);
  if (notice.success && notices[license].includes(notice.data) && file.size <= 128_000) {
    return { name: notice.data, size: file.size };
  }
}
