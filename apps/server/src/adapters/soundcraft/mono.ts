/**
 * The engine's main output is stereo and its pan law (-3 dB at centre, with no setting) applies to a mono track, so
 * bouncing a mono sound saved it 3 dB quieter as two channels. Studio bounces such a mix from a mono bus instead.
 * A path panned hard left reaches a mono bus at -6 dB, so the track's output and a 0 dB send add up to unity.
 * Measured exact on 0.21.0; it does not depend on the pan law's value.
 */
import type { CraftStep } from '@sanaa/craft/ports';
import { engineJson } from '@sanaa/craft/output';
import { z } from 'zod';

type Commands = { command(step: CraftStep, label?: string): Promise<string>; redact(text: string): string };

export const monoBus = 'Studio mono';

/** One centred mono track of mono sound, going straight to the stereo main output: nothing else is changed. */
const monoMix = z.object({
  main_format: z.literal('Stereo'),
  busses: z.tuple([]),
  sources: z.array(z.object({ channels: z.literal(1) })).min(1),
  tracks: z.tuple([z.object({
    id: z.number().int().nonnegative(), kind: z.literal('audio'), format: z.literal('Mono'), output: z.literal('Main'),
    // Plug-ins need no check: an audio strip has only its track's channels, so none can make a mono track stereo.
    pan: z.tuple([z.literal(0)]), surround: z.null(), sends: z.tuple([]),
    // Pan automation would override the hard-left pan. Volume, mute and plug-in lanes change both paths alike.
    automation: z.array(z.object({ param: z.string().regex(/^(volume$|mute$|insert )/) })),
  })]),
});

type Bounce = { commands: Commands; params: Readonly<Record<string, unknown>> };

/** The bounce parameters to use: from a mono bus for a centred mono sound, otherwise as given. */
export async function monoBounce({ commands, params }: Bounce): Promise<Readonly<Record<string, unknown>>> {
  if (choosesOutput(params)) return params;
  const reply = await commands.command({ command: 'session.inspect', params: { detail: 'summary' } }, 'Check for a mono mix');
  const mix = monoMix.safeParse(engineJson(commands.redact(reply)));
  if (!mix.success) return params;
  await routeToMonoBus(commands, mix.data.tracks[0].id);
  return { ...params, source: monoBus };
}

/** A bus or a stereo fold-down the request names is left as asked. */
function choosesOutput({ source, fold_down: fold }: Readonly<Record<string, unknown>>) {
  return fold !== undefined || (typeof source === 'string' && source.trim().toLowerCase() !== 'main');
}

async function routeToMonoBus({ command }: Commands, track: number) {
  const label = 'Keep the sound mono';
  const steps: CraftStep[] = [
    { command: 'setup.io', params: { action: 'create_bus', name: monoBus, format: 'mono' } },
    { command: 'track.output', params: { tracks: [track], output: monoBus } },
    { command: 'mix.send', params: { track, slot: 0, bus: monoBus, level_db: 0 } },
    { command: 'mix.pan', params: { tracks: [track], pan: -1 } },
    { command: 'mix.send_level', params: { track, slot: 0, pan: -1 } },
  ];
  for (const step of steps) await command(step, label);
}
