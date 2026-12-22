import { randomUUID } from 'node:crypto';
import { drive } from './driver/exchange.mjs';
import { driverForRun } from './driver/jini-driver.mjs';
import { describe } from './files.mjs';

// Just past Jini's own five minutes per turn. Tests shorten it.
const turnLimit = Number(process.env.CRAFT_E2E_TURN_MS) || 310_000;

export async function runTurn({ studio, driverDir, seat, input, record, approve }) {
  const started = performance.now();
  const runId = randomUUID();
  const controller = new AbortController();
  const deadline = AbortSignal.timeout(turnLimit);
  const signal = AbortSignal.any([controller.signal, deadline]);
  const { driver, chatOptions } = driverForRun({ runId, driverDir, signal });
  record.runId = runId;
  const streaming = studio.send({ input: { ...chatOptions, ...input, runId }, record, signal, approve });
  const driving = drive({ driver, seat, record, signal });
  try {
    const status = await Promise.race([streaming, driving.then(() => streaming)]);
    if (status !== 'succeeded') throw new Error('Studio ended the turn with status ' + status);
    if (record.reply === undefined) throw new Error('Studio ended the turn before the model replied.');
    record.status = 'ok';
  } catch (error) {
    record.status = 'failed';
    const message = deadline.aborted ? 'The turn took longer than ' + Math.round(turnLimit / 1000) + ' seconds.' : describe(error);
    record.errors.push({ message });
    controller.abort();
    await streaming.catch(() => undefined);
    await studio.call('chat.stop', { id: runId }).catch(stop => record.errors.push({ message: describe(stop) }));
    await seat.ended(message);
  } finally {
    controller.abort();
    record.timeMs = Math.round(performance.now() - started);
  }
}
