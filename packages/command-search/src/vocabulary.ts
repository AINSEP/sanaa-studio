import { splitSearchWords } from '@jini-ai/core/tool-search-ranker';

// The editor's labels, identifiers and parameter choices use different names for the same operation.
const vocabulary = {
  denoise: ['noise reduction', 'reduce noise', 'denoise', 'repair noise'],
  compressor: ['audio compressor', 'compressor', 'compressors', 'dynamic range compression', 'audio compression'],
  equalizer: ['equalizer', 'equaliser', 'equalize', 'equalise', 'equalization', 'eq preset'],
  reverb: ['reverb', 'reverberation'],
  timestretch: ['time stretching', 'time stretches', 'time stretch', 'rate stretch'],
  insert: ['add a new', 'insert a new', 'add new', 'insert new', 'adding', 'added', 'add', 'insert', 'new'],
  canvassize: ['canvas size', 'resize canvas', 'canvas dimensions'],
  split: ['split', 'razor'],
  clipspeed: ['slow down', 'slow motion', 'speed up', 'speed duration', 'playback speed', 'clip speed', 'speed ramp'],
};

const expressions = Object.entries(vocabulary).map(([concept, forms]) =>
  [concept, new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.map(form => form.replaceAll(' ', ' ?')).join('|')})(?![\\p{L}\\p{N}])`, 'gu')] as const);

export function editorWords(text: string) {
  const words = splitSearchWords({ text }).join(' ');
  return expressions.reduce((value, [concept, matcher]) => value.replace(matcher, concept), words);
}

export function editorConcepts(query: string) {
  return query.split(' ').filter(word => Object.hasOwn(vocabulary, word));
}
