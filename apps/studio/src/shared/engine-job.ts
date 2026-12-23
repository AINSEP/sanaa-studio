import { engineJob, refusalCode } from '@sanaa/contracts';

export const engineJobTool = 'modules.engine.job.get';

// The follower's failure envelope adds a code. Engine downloads store their message and error ID.
export const engineJobUpdate = engineJob.extend({ code: refusalCode.optional() }).transform(({ code: _code, ...job }) => job);
