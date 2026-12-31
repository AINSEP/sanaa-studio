import { useEffect, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, Notice, Spinner } from '@jini-ai/ui-kit/react';
import type { Outcome } from '@sanaa/contracts';
import { failureText } from './use-section.js';

type Guidance = { text: string; files: readonly string[]; note?: string };
type Read = (file?: string) => Promise<Outcome<Guidance>>;

/** A skill's instructions, with its supporting files one press away. Shown as plain text, never as markup. */
export function GuidanceText({ read }: { read: Read }) {
  const t = useT();
  const reader = useRef(read);
  reader.current = read;
  const [file, setFile] = useState<string>();
  const [answer, setAnswer] = useState<{ file: string | undefined; reply: Outcome<Guidance> }>();
  // An answer for another file is not shown while this one is read.
  const reply = answer && answer.file === file ? answer.reply : undefined;
  const [files, setFiles] = useState<readonly string[]>([]);
  useEffect(() => {
    let live = true;
    void reader.current(file).then(next => {
      if (!live) return;
      setAnswer({ file, reply: next });
      // Names starting with a dot are the store's own records, not part of the skill.
      if (next.ok && !file) setFiles(next.value.files.filter(name => !/(^|\/)\./.test(name)));
    });
    return () => { live = false; };
  }, [file]);
  return <>
    {files.length > 0 && <div className="section-actions">
      <Button variant="secondary" attrs={{ 'aria-pressed': !file }} onPress={() => setFile(undefined)}>{t('Instructions')}</Button>
      {files.map(name => <Button key={name} variant="secondary" attrs={{ 'aria-pressed': file === name }} onPress={() => setFile(name)}>{name}</Button>)}
    </div>}
    {!reply && <Spinner label={t('Loading page')}/>}
    {reply && !reply.ok && <Notice tone="danger">{failureText(reply, t)}</Notice>}
    {reply?.ok && <pre>{reply.value.text}</pre>}
    {reply?.ok && reply.value.note && <small>{reply.value.note}</small>}
  </>;
}
