import type { WorkerTurn } from '@sanaa/contracts';

type Context = Pick<WorkerTurn, 'workingDirectory' | 'attachments'>;

/** Tells the model which folder the chat works in and which files came with the message. */
export function withChatContext(message: string, { workingDirectory, attachments }: Context): string {
  const notes: string[] = [];
  if (workingDirectory) notes.push('Chat folder chosen by the owner: ' + workingDirectory);
  if (attachments?.length) {
    notes.push('Files attached to this message. Native file tools are off: read one with the Studio tool chat.attachment.read, ' +
      'and file it in the Library only when the owner asks, with chat.attachment.save_to_library.',
    ...attachments.map(({ id, name, kind, path }) => '- ' + kind + ' ' + JSON.stringify(name) + ' (id ' + id + ', path ' + path + ')'));
  }
  return notes.length ? [message, '', ...notes].join('\n') : message;
}

/** A CLI that takes images as launch arguments gets them that way too. A prompt-path CLI would need its Read tool. */
export function imagePaths(def: { imageDelivery?: string } | null | undefined, attachments: Context['attachments']) {
  const paths = attachments?.filter(file => file.kind === 'image').map(file => file.path) ?? [];
  return def?.imageDelivery === 'native' && paths.length ? { imagePaths: paths } : {};
}
