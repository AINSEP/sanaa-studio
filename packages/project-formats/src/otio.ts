import { Refusal, projectDocument, studioLimits, type ProjectDocument } from '@sanaa/contracts';
import { decodeTimeline } from './otio-read.js';
import { encodeTimeline } from './otio-write.js';

export const otio = {
  read(text: string): ProjectDocument {
    if (new TextEncoder().encode(text).length > studioLimits.projectTextBytes) throw new Refusal('invalid_input', 'The project file exceeds the host limit of ' + studioLimits.projectTextBytes + ' bytes.');
    try {
      const raw: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      checkTree(raw);
      return projectDocument.parse(decodeTimeline(raw));
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw new Refusal('invalid_input', 'This project is not a supported OpenTimelineIO file.');
    }
  },
  write(document: ProjectDocument) {
    const raw = encodeTimeline(projectDocument.parse(document));
    checkTree(raw);
    const pretty = JSON.stringify(raw, null, 2) + '\n';
    if (new TextEncoder().encode(pretty).length <= studioLimits.projectTextBytes) return pretty;
    const compact = JSON.stringify(raw) + '\n';
    if (new TextEncoder().encode(compact).length > studioLimits.projectTextBytes) throw new Refusal('invalid_input', 'The project file exceeds the host limit of ' + studioLimits.projectTextBytes + ' bytes.');
    return compact;
  },
};

function checkTree(raw: unknown) {
  const queue: { value: unknown; depth: number }[] = [{ value: raw, depth: 0 }];
  for (let index = 0; index < queue.length; index++) {
    const { value, depth } = queue[index]!;
    if (depth > studioLimits.projectDepth || queue.length > studioLimits.projectNodes) throw new Refusal('invalid_input', 'The project has too many nested fields.');
    if (!value || typeof value !== 'object') continue;
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Refusal('invalid_input', 'The project metadata has an unsupported field.');
      queue.push({ value: item, depth: depth + 1 });
    }
  }
}
