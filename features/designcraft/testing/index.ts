import { exampleId } from '@sanaa/contracts';

export const designcraftTarget = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
export const designcraftTextFrame = {
  command: 'frame.create',
  params: { rect: [36, 36, 576, 300], content: 'text', text: 'A sample page' },
};
