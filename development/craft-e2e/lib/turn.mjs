import { randomUUID } from 'node:crypto';
import { drive } from './driver/exchange.mjs';
import { driverForRun } from './driver/jini-driver.mjs';
import { describe } from './files.mjs';

export async function prepareTurn(studio) {
  const runId = randomUUID();
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(310_000)]);
  const { driver, chatOptions } = await driverForRun({ baseUrl: studio.baseUrl, runId, signal });
  return { driver, chatOptions, runId, controller, signal };
}

export async function runTurn({ studio, prepared, input, directory, record }) {
  const started = performance.now();
  const { driver, chatOptions, runId, controller, signal } = prepared;
  record.runId = runId;
  const streaming = studio.send({ input: { ...chatOptions, ...input, runId }, record, signal });
  const driving = drive({ driver, directory, turnNumber: record.number, signal });
  try {
    const status = await Promise.race([streaming, driving.then(() => streaming)]);
    record.status = status === 'succeeded' ? 'ok' : 'failed';
    if (record.status === 'failed') record.errors.push({ message: 'Studio ended the turn with status ' + status });
  } catch (error) {
    record.status = 'failed';
    record.errors.push({ message: describe(error) });
    controller.abort();
    await streaming.catch(() => undefined);
    await studio.call('chat.stop', { id: runId }).catch(stop => record.errors.push({ message: describe(stop) }));
  } finally {
    controller.abort();
    record.timeMs = Math.round(performance.now() - started);
  }
}
