import { Refusal } from '@sanaa/contracts';
import { engineJson } from '@sanaa/craft/output';
import type { CraftStep } from '@sanaa/craft/ports';
import { z } from 'zod';
import type { EngineSession } from '../craft/document.js';

type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];

/** What `effect.list` reports about one setting: its ID and, where the engine has them, its range or choices. */
const setting = z.object({
  id: z.string(), name: z.string(), type: z.string(), min: z.number().optional(), max: z.number().optional(),
  options: z.array(z.object({ value: z.number(), label: z.string() })).optional(),
});
type Setting = z.output<typeof setting>;
const effects = z.array(z.object({ id: z.string(), name: z.string(), params: z.array(setting) }));
const selector = z.union([z.string(), z.number()]);
const withSettings = z.object({
  effect: z.string(), layers: z.array(selector).optional(), layer: selector.optional(), settings: z.record(z.string(), z.unknown()),
});

/** An `effect.apply` step that carries `settings` goes through the engine's `add_effect`, which sets them too. */
export function applyingSettings(commands: Commands): Commands {
  return {
    ...commands,
    command: (step, label) => step.command === 'effect.apply' && step.params['settings'] !== undefined
      ? addEffect(commands, step, label)
      : commands.command(step, label),
  };
}

async function addEffect(commands: Commands, step: CraftStep, label = step.command): Promise<string> {
  const given = withSettings.safeParse(step.params);
  if (!given.success) throw new Refusal('invalid_input', 'Give effect.apply an effect name and settings as { name: value }.');
  const { effect, settings, layers, layer = '#1' } = given.data;
  await checkSettings(commands, effect, settings);
  let reply = '';
  for (const target of layers ?? [layer]) reply = await commands.tool('add_effect', { layer: target, effect, values: settings }, label);
  return reply;
}

/** The engine moves an out-of-range number to the nearest limit without saying so, so names and ranges are checked here. */
async function checkSettings(commands: Commands, effect: string, settings: Record<string, unknown>) {
  const listed = engineJson(commands.redact(await commands.command({ command: 'effect.list', params: { filter: effect } })), effects);
  const wanted = effect.toLowerCase();
  const found = listed.find(item => item.id.toLowerCase() === wanted || item.name.toLowerCase() === wanted);
  if (!found) throw new Refusal('invalid_input', 'No effect is called "' + effect + '". Take its name or ID from effect.list.');
  for (const [key, value] of Object.entries(settings)) {
    const spec = found.params.find(item => item.id === key);
    if (!spec) throw new Refusal('invalid_input', found.name + ' has no setting "' + key + '". Its settings: ' + found.params.map(described).join('; ') + '.');
    if (!fits(spec, value)) throw new Refusal('invalid_input', found.name + ' cannot use ' + JSON.stringify(value) + ' for ' + described(spec) + '.');
  }
}

function fits({ options, min = -Infinity, max = Infinity }: Setting, value: unknown) {
  if (options) return options.some(option => option.value === value);
  return typeof value !== 'number' || (value >= min && value <= max);
}

function described({ id, type, options, min, max }: Setting) {
  if (options) return id + ' (' + options.map(option => option.value + ' = ' + option.label).join(', ') + ')';
  return id + ' (' + type + (min === undefined || max === undefined ? '' : ' from ' + min + ' to ' + max) + ')';
}
