const pending = 'not wired: waiting for the @jini-ai external-driver release';

// TODO: Confirm how Studio selects external-driver for a run and what the released
// chat request expects. Return the documented chat options and a run-scoped port.
// TODO: Confirm how Studio issues the per-run loopback token and how it reaches
// jini-driver. Keep the token out of the case artifacts, prompts, and command logs.
export function driverForRun() {
  throw new Error(pending);
}

// TODO: Map these to the released jini-driver commands, arguments, and JSON shapes.
// Confirm how empty polls, tool result correlation, cancellation, and final replies work.
export async function nextTurn() {
  throw new Error(pending);
}

export async function reply() {
  throw new Error(pending);
}

export async function toolResults() {
  throw new Error(pending);
}
