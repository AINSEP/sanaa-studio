import { fontList } from '@sanaa/contracts';
import { readTool, useReadState, type Session } from './hooks.js';
import { readLibraryPages } from './library-reads.js';

export function useInstalledFonts({ api, stamp }: Pick<Session, 'api' | 'stamp'>) {
  const id = 'fonts.list';
  return useReadState({ api, stamp, id, args: '{"limit":100}', schema: fontList,
    load: () => readLibraryPages(async after => {
      const reply = await readTool(api, { id, args: JSON.stringify({ limit: 100, after }), schema: fontList });
      return fontList.parse(reply.value);
    }),
  });
}
