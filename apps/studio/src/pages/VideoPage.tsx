import { Button } from '@jini-ai/ui-kit/react';
import { useContext } from 'react';
import { LoadFailureNotice } from '@jini-ai/ui';
import { monitoringNotice, transcodePresets } from '@sanaa/contracts';
import { assetUrl } from '../shared/api.js';
import { EmptyState, IndexIntro, MetricCards, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { KeptPanel, useReadOnReturn } from '../shared/kept-panel.js';
import { PageActive } from '../shell/page-slots.js';
import { Fields, SelectEntity } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { VideoSilence } from './VideoSilence.js';
import { ProjectPanel } from './ProjectPanel.js';
import { useVideo } from './video-model.js';
import { ReadError } from '../shared/read-error.js';
import { useAddressTab } from '../shell/address.js';

// Only where there is a page to style: the tests load this module in Node, which cannot import a stylesheet.
if (typeof document !== 'undefined') void import('./video-page.css');

const videoTabs = ['edit', 'project', 'jobs'] as const;
export const useVideoTab = () => useAddressTab({ route: '/video', ids: videoTabs, initial: 'edit' });

export function VideoPage({ session, useVideoHook = useVideo }: { session: Session; useVideoHook?: typeof useVideo }) {
  const model = useVideoHook(session);
  const [tab, setTab] = useVideoTab();
  const showJob = (id: string) => { model.select(id); setTab('jobs'); };
  // The edit and project tabs keep their choices and unsaved input while another tab is up.
  const panel = (id: (typeof videoTabs)[number]) => {
    if (id === 'jobs') return id === tab ? <VideoJobs model={model}/> : null;
    return <KeptPanel shown={tab === id} render={returns => id === 'edit'
      ? <VideoEditor model={model} session={session} returns={returns}/>
      : <ProjectPanel showJob={showJob} session={{ ...session, stamp: session.stamp + returns }} jobs={model.jobs}
        canProxy={model.status && model.status.source === 'package'}/>}/>;
  };
  return <Tabs label="Video views" tabs={[
    { id: 'edit', label: 'Edit clips', icon: 'scissors-cut-line' },
    { id: 'project', label: 'Project', icon: 'layout-line' },
    { id: 'jobs', label: 'Jobs', icon: 'history-line', count: model.jobs.length },
  ]} active={tab} onSelect={setTab} renderPanel={panel} layout={({ list, panels }) =>
    <WorkspaceFrame>
      <section className="page video-page">
        <PageHeader title="Video" subtitle="Make precise cuts and new files without changing the footage." tabs={list}/>
        <ReadError reads={model.failures}/>
        {panels}
      </section>
    </WorkspaceFrame>
  }/>;
}
function VideoEditor({ model, session, returns }: { model: ReturnType<typeof useVideo>; session: Session; returns: number }) {
  const { t, status } = model;
  useReadOnReturn(returns, model.refresh);
  if (status?.ready) return <ReadyVideo model={model} session={session}/>;
  return <div className="panel setup">
    <h2>{t(status ? 'Set up FFmpeg' : 'Checking video tools…')}</h2>
    {status && <><p>{t('Video needs FFmpeg and ffprobe from the package or an absolute PATH entry.')}</p><p>{t('Missing')} {status.missing.join(', ')}</p>
      <p>{t(status.installerAvailable ? 'A verified install is available.' : 'The verified package is missing or could not be checked. Build it locally or install both executables on PATH, then recheck.')}</p>
      <div className="toolbar"><button type="button" className="button-primary" disabled={!status.installerAvailable} onClick={model.install}>{t('Install FFmpeg')}</button>
      <Button variant="secondary" agentHandle="video-recheck" onPress={model.refresh}>{t('Recheck')}</Button></div></>}
  </div>;
}
export function ReadyVideo({ model, session }: { model: ReturnType<typeof useVideo>; session: Session }) {
  const { t, status } = model;
  return <>
    {status?.source && <p className="muted" role="status">{t('FFmpeg')} {status.version ?? t('Version unavailable')} · {t(status.source === 'package' ? 'Verified package' : 'System PATH')}</p>}
    <StudioCopyOffer model={model}/>
    <VideoForms model={model}/>
    {status?.source === 'package' && model.assets.length > 0 && <VideoSilence session={session} assets={model.assets}/>}
  </>;
}
/** A PATH FFmpeg makes Video ready, and Studio's own copy stays on offer beside it. */
function StudioCopyOffer({ model }: { model: ReturnType<typeof useVideo> }) {
  const { t, status } = model;
  if (status?.source !== 'PATH' || !status.installerAvailable) return null;
  return <div className="toolbar"><Button variant="secondary" agentHandle="video-install-ffmpeg" onPress={model.install}>{t('Install FFmpeg')}</Button></div>;
}
export function VideoForms({ model }: { model: ReturnType<typeof useVideo> }) {
  const { t, assets, current } = model;
  // Behind the Jobs tab these forms stay mounted, and that tab shows the current job itself.
  const onScreen = useContext(PageActive);
  if (!assets.length) return <EmptyState icon="film-line" title="No source clips yet" detail="Import video in the Library to queue an edit."/>;
  return <><div className="operations">
    {assets.length > 0 && <>
      <Fields title="Inspect video" button="Probe video" onSubmit={model.probe}><SelectEntity name="assetId" label="Source clip" values={assets}/></Fields>
      <Fields title="Poster frame" button="Create poster" onSubmit={model.poster}>
        <SelectEntity name="assetId" label="Source clip" values={assets}/>
        <label>{t('Time (ms)')}<input name="at" type="number" min="0" defaultValue="0" required/></label>
      </Fields>
      <Fields primary title="Trim clip" button="Queue trim" onSubmit={model.trim}>
        <SelectEntity name="assetId" label="Source clip" values={assets}/>
        <label>{t('Start (ms)')}<input name="start" type="number" min="0" defaultValue="0" required/></label>
        <label>{t('End (ms)')}<input name="end" type="number" min="1" defaultValue="1000" required/></label>
      </Fields>
      <Fields title="Join clips" button="Queue concat" onSubmit={model.concat}>
        <SelectEntity name="first" label="First clip" values={assets}/>
        <SelectEntity name="second" label="Second clip" values={assets}/>
      </Fields>
      <Fields title="Web-safe MP4" button="Queue transcode" onSubmit={model.transcode}>
        <SelectEntity name="assetId" label="Source clip" values={assets}/>
        <label>{t('Export preset')}<select name="preset">
          <option value="">{t('Keep original size')}</option>
          {Object.entries(transcodePresets).map(([id, preset]) =>
            <option key={id} value={id}>{t(preset.description)} · {preset.width} × {preset.height}</option>)}
        </select></label>
      </Fields>
    </>}
  </div>{onScreen && current && <div className="panel video-recent"><JobDetails model={model}/></div>}</>;
}
function VideoJobs({ model }: { model: ReturnType<typeof useVideo> }) {
  const { t, jobs } = model;
  if (!jobs.length) return <EmptyState icon="history-line" title="No video jobs yet" detail="Edits and exports appear here once you queue them."/>;
  return <>
    <MetricCards metrics={[
      { label: 'Ready to download', icon: 'download-2-line', value: jobs.filter(job => job.state === 'succeeded' && job.result?.assetId).length },
      { label: 'Processing', icon: 'hourglass-line', value: jobs.filter(job => job.state === 'queued' || job.state === 'running').length },
      { label: 'Needs attention', icon: 'error-warning-line', value: jobs.filter(job => job.state === 'failed').length },
    ]}/>
    <div className="panel job-ledger">
      <IndexIntro title="Job history" detail="Select a job to see its progress and retrieve the output."/>
      <div className="table-panel"><table><thead><tr>
        <th scope="col">{t('Operation')}</th><th scope="col">{t('Job ID')}</th><th scope="col">{t('Status')}</th><th scope="col">{t('Progress')}</th>
      </tr></thead><tbody>{jobs.map(job => <tr key={job.id}>
        <td><button type="button" aria-pressed={model.current?.id === job.id} onClick={() => model.select(job.id)}>
          {t(job.request.operation)}
        </button></td>
        <td className="mono" title={job.id}>{job.id.slice(0, 8)}</td>
        <td><span className="status-badge" data-state={job.state}>{t(job.state)}</span></td>
        <td><progress value={job.progress ?? undefined} max={1} aria-label={t('Job progress')}/></td>
      </tr>)}</tbody></table></div>
      <JobDetails model={model}/>
    </div>
  </>;
}

function JobDetails({ model }: { model: ReturnType<typeof useVideo> }) {
  const { t, current, monitoring } = model;
  if (!current) return null;
  return <div className="type-panel">
    <h3>{t(current.request.operation)} <span className="status-badge" data-state={current.state}>{t(current.state)}</span></h3>
    <progress value={current.progress ?? undefined} max={1} aria-label={t('Job progress')}/>
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
    {current.message && <p>{current.message}</p>}
    {current.errorId && <p>{t('Error reference:')} {current.errorId}</p>}
    {current.result?.assetId && <a href={assetUrl(current.result.assetId)} download>{t('Download result')}</a>}
    {['queued', 'running'].includes(current.state) && <Button variant="secondary" agentHandle="video-cancel-job" onPress={model.cancel}>{t('Cancel job')}</Button>}
  </div>;
}
