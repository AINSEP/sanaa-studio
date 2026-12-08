import { useId, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { ProjectTrack } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import { seconds, timelineLayout } from './project-timeline.js';

export function ProjectTimeline({ tracks, selected, select }: {
  tracks: ProjectTrack[];
  selected?: string;
  select: (key: string) => void;
}) {
  const t = useT();
  const titleId = useId();
  const [cursor, move] = useState(0);
  const { lanes, end } = timelineLayout(tracks);
  const at = Math.min(cursor, end);
  const pick = ({ key, start }: { key: string; start: number }) => {
    select(key);
    move(start);
  };
  if (!lanes.length) return null;
  return <section className="panel project-timeline type-panel" aria-labelledby={titleId}>
    <div id={titleId}><IndexIntro title="Timeline" detail="Inspect clips and gaps on their tracks. This strip does not change the project."/></div>
    <div className="project-ruler" aria-hidden="true">
      {[0, .25, .5, .75, 1].map(step => <span key={step}>{seconds(end * step)}</span>)}
    </div>
    <div className="project-lanes">
      {lanes.map(({ track, items }, lane) => <div className="project-lane" key={lane}>
        <p>{track.name || t(track.kind === 'Audio' ? 'Audio track' : 'Video track')}</p>
        <div className="project-strip">
          {items.map(entry => {
            const { item, key, start } = entry;
            const width = ((entry.end - start) / (end || 1) * 100) + '%';
            const name = item.name || t(item.kind === 'gap' ? 'Gap' : 'Untitled clip');
            const label = name + ' · ' + seconds(start) + ' – ' + seconds(entry.end);
            return item.kind === 'gap' ?
              <span className="project-gap" key={key} style={{ width }} title={label}>{name}</span> :
              <button key={key} className="project-clip" type="button" style={{ width }} title={label}
                aria-label={label} aria-pressed={selected === key} onClick={() => pick(entry)}>{name}</button>;
          })}
          <span className="project-cursor" style={{ left: (at / (end || 1) * 100) + '%' }}/>
        </div>
      </div>)}
    </div>
    <label className="project-playhead">{t('Timeline playhead')}<input type="range" min={0} max={Math.ceil(end)} step={1}
      value={Math.round(at)} disabled={!end} onChange={event => move(event.currentTarget.valueAsNumber)}/>
      <output>{seconds(at)}</output>
    </label>
  </section>;
}
