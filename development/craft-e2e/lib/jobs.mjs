import { setTimeout as delay } from 'node:timers/promises';
import { describe } from './files.mjs';

const active = new Set(['queued', 'running']);
const terminal = new Set(['succeeded', 'failed', 'cancelled']);
const jobPrefixes = new Set(['video', 'photo', 'light', 'pdf', 'sound', 'texture', 'vector', 'material', 'film', 'anim', 'fig', 'design', 'effect', 'deck']);

export async function waitForJob(studio, job, timeout = 30_000) {
  const deadline = performance.now() + timeout;
  let state = await studio.call(job.tool + '.job.get', { id: job.id });
  while (active.has(state.state) && performance.now() < deadline) {
    await delay(250);
    state = await studio.call(job.tool + '.job.get', { id: job.id });
  }
  return state;
}

export async function finishJobs(studio, jobs) {
  return Promise.all(jobs.map(async job => {
    try {
      const state = await waitForJob(studio, job, 20_000);
      if (!active.has(state.state)) return { ...job, state: state.state, error: state.state === 'failed' ? state.message : undefined };
      await studio.call(job.tool + '.job.cancel', { id: job.id });
      const final = await waitForJob(studio, job, 10_000);
      return { ...job, state: final.state, error: 'The runner had to request cancellation after the turn.' };
    } catch (error) {
      return { ...job, error: describe(error) };
    }
  }));
}

function jobResult(name, event) {
  const tool = name === 'project.render' ? 'video' : name.split('.')[0];
  if (!jobPrefixes.has(tool) || name.includes('.job.') || event.isError) return;
  const id = jobId(name, toolValue(event));
  if (id) return { tool, id };
}

function jobId(name, value) {
  if (name === 'project.render') return value?.jobId;
  if (active.has(value?.state) || terminal.has(value?.state)) return value.id;
}

function toolValue(event) {
  try { return JSON.parse(event.content).value; }
  catch { return; } // The server bounds SSE tool-result preview length.
}

export function caseJobs(turns, videos) {
  const jobs = new Map(videos.map(({ id }) => ['video:' + id, { tool: 'video', id }]));
  for (const { events } of turns) {
    const names = new Map(events.filter(event => event.kind === 'tool_use').map(event => [event.id, event.name]));
    for (const event of events.filter(item => item.kind === 'tool_result' && names.has(item.toolUseId))) {
      const job = jobResult(names.get(event.toolUseId), event);
      if (job?.id) jobs.set(job.tool + ':' + job.id, job);
    }
  }
  return [...jobs.values()];
}
