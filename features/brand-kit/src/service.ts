import { Refusal, requireFound, type Brand, type BrandFields } from '@sanaa/contracts';
import type { BrandDeps, BrandQuery, BrandTarget } from './ports.js';

export function createBrands(deps: BrandDeps) {
  const { brands } = deps;
  const requireBrand = async (id: string) => requireFound(await brands.get(id), 'Brand not found.');
  async function get({ id }: { id?: string } = {}) {
    if (id) return requireBrand(id);
    const active = await brands.activeId();
    return active ? await brands.get(active) ?? null : null;
  }
  return {
    get,
    async list(input: BrandQuery) {
      const [rows, activeId] = await Promise.all([brands.list({ ...input, limit: input.limit + 1 }), brands.activeId()]);
      const items = rows.slice(0, input.limit);
      return { items, activeId, next: rows.length > input.limit ? items.at(-1)?.id : undefined };
    },
    async create(input: BrandFields & { id: string }) {
      const existing = await brands.get(input.id);
      if (existing) return retried(existing, input);
      const value = { ...input, revision: 0 };
      await validate(deps, value);
      return await brands.insert(value) ? value : retried(await requireBrand(input.id), input);
    },
    async update({ id, revision, changes }: { id: string; revision: number; changes: Partial<BrandFields> }) {
      const prior = await requireBrand(id);
      const next = { ...prior, ...changes, revision: revision + 1 };
      if (prior.revision !== revision) throw changed();
      await validate(deps, changes, { prior });
      if (!await brands.replace(next, { revision })) throw changed();
      return next;
    },
    async remove(input: { id: string; revision: number }) {
      await requireBrand(input.id);
      if (!await brands.remove(input)) throw changed();
      return { id: input.id };
    },
    async setActive({ id }: { id: string | null }) {
      const selected = id ? await requireBrand(id) : null;
      await brands.setActive(id);
      return selected;
    },
    async apply(input: BrandTarget & { brandId?: string; colorName?: string | null; fontId?: string | null }) {
      const kit = await get({ id: input.brandId });
      if (!kit) throw new Refusal('not_found', 'Set an active brand or choose a brand to apply.');
      const styles = chooseStyles(kit, input);
      if (styles.fontId) await deps.requireFont(styles.fontId);
      return deps.canvas.apply({ documentId: input.documentId, artboardId: input.artboardId, revision: input.revision,
        layerIds: input.layerIds, ...styles });
    },
  };
}

const changed = () => new Refusal('conflict', 'The brand changed. Read its current revision and retry.');
const key = (name: string) => name.toLocaleLowerCase();
const content = ({ name, voice, logos, fonts, palette }: BrandFields) =>
  JSON.stringify([name, voice, logos, fonts, palette.map(item => [item.name, item.color])]);
/** A create retried with the same fields returns the stored brand. The same ID with other fields is refused. */
function retried(stored: Brand, input: BrandFields) {
  if (content(stored) !== content(input)) throw new Refusal('conflict', 'This brand ID was already used for a different brand.');
  return stored;
}
function unique(values: readonly string[]) {
  if (new Set(values).size !== values.length) throw new Refusal('invalid_input', 'Use each logo, font and color name only once.');
}
async function validate(deps: BrandDeps, fields: Partial<BrandFields>, options: { prior?: Brand } = {}) {
  unique(fields.logos ?? []);
  unique(fields.fonts ?? []);
  unique(fields.palette?.map(item => key(item.name)) ?? []);
  // A removed library item can remain linked until the owner replaces it. Only new links need validation.
  for (const id of newLinks(fields.logos, { previous: options.prior?.logos })) await deps.requireLogo(id);
  for (const id of newLinks(fields.fonts, { previous: options.prior?.fonts })) await deps.requireFont(id);
}
function chooseStyles(kit: Brand, input: { colorName?: string | null; fontId?: string | null }) {
  const { colorName } = input;
  const color = colorName ? kit.palette.find(item => key(item.name) === key(colorName)) : kit.palette[0];
  const fontId = input.fontId === null ? undefined : input.fontId ?? kit.fonts[0];
  if (input.colorName && !color) throw new Refusal('not_found', 'This color is not in the selected brand.');
  if (fontId && !kit.fonts.includes(fontId)) throw new Refusal('not_found', 'This font is not in the selected brand.');
  return { color: colorName === null ? undefined : color?.color, fontId };
}

function newLinks(current: string[] | undefined, options: { previous?: string[] }) {
  return (current ?? []).filter(id => !options.previous?.includes(id));
}
