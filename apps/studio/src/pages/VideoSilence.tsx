import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { silenceResult, type SilenceResult } from '@sanaa/contracts';
import { Fields, SelectEntity, field } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { IndexIntro } from '../shared/page-chrome.js';

export function VideoSilence({ session, assets }: { session: Session; assets: { id: string; name: string }[] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<{ result: SilenceResult; assetId: string }>();
  // A clip deleted since takes its suggestions with it.
  const source = assets.find(asset => asset.id === suggestions?.assetId)?.name;
  async function analyze(data: FormData) {
    if (busy) return;
    setBusy(true);
    setSuggestions(undefined);
    try {
      const assetId = field(data, 'assetId');
      const reply = silenceResult.safeParse(await session.invoke('video.silence.detect', { assetId }));
      if (reply.success) setSuggestions({ result: reply.data, assetId });
    } finally { setBusy(false); }
  }
  return <section className="panel type-panel">
    <IndexIntro title="Silence suggestions" detail="Find quiet regions without cutting the source clip."/>
    <Fields button="Find silence" onSubmit={analyze}><SelectEntity name="assetId" label="Source clip" values={assets}/></Fields>
    {busy && <p role="status">{t('Analyzing audio…')}</p>}
    {suggestions && source !== undefined && <><p>{t('Analyzed clip')} · {source}</p><SilenceRanges result={suggestions.result}/></>}
  </section>;
}

function SilenceRanges({ result }: { result: SilenceResult }) {
  const t = useT();
  if (result.state === 'no-audio') return <p role="status">{t('This clip has no audio track.')}</p>;
  if (!result.ranges.length) return <p role="status">{t('No silence matched the current threshold.')}</p>;
  return <div className="table-panel"><table aria-label={t('Suggested cut ranges')}><thead><tr>
    <th scope="col">{t('Start (ms)')}</th><th scope="col">{t('End (ms)')}</th><th scope="col">{t('Duration (ms)')}</th>
  </tr></thead><tbody>{result.ranges.map((range, index) =>
    <tr className="mono" key={index}><td>{range.startMs}</td><td>{range.endMs}</td><td>{range.durationMs}</td></tr>)}</tbody></table></div>;
}
