import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { ffmpegStatus, type FFmpegStatus } from '@sanaa/contracts';
import { useReadState, type Session } from '../shared/hooks.js';

type Tools = Pick<Session, 'api' | 'stamp' | 'invoke'>;

/** FFmpeg's state and its install action, from the same tools the Video page and the AI use. */
export function useFFmpeg({ api, stamp, invoke }: Tools) {
  const read = useReadState({ api, stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus });
  const [installing, setInstalling] = useState(false);
  const install = async () => {
    setInstalling(true);
    // The session reads the status again after a success or a request for approval; a refusal shows in its notice.
    await invoke('media.ffmpeg.install', {});
    setInstalling(false);
  };
  return { status: read.value, failed: !!read.error, installing, install, recheck: () => { void read.retry(); } };
}

/** FFmpeg on the Modules page: an optional download that is not a module, so it has no Add or Remove. */
export function FFmpegRow({ session, useFFmpegHook = useFFmpeg }: { session: Tools; useFFmpegHook?: typeof useFFmpeg }) {
  const t = useT();
  const model = useFFmpegHook(session);
  const version = model.status?.version;
  return <ul className="module-list"><li className="panel module-row" id="ffmpeg" data-agent-element="tool-ffmpeg">
    <div className="module-copy">
      <h2>FFmpeg</h2>
      <p>{t('Converts video and audio for Studio. An optional free download.')}</p>
      <p className="module-meta" role="status">{t(ffmpegNote(model.status, model.failed))}</p>
      {ffmpegLimits(model.status).map(limit => <p className="module-meta" key={limit}>{t(limit)}</p>)}
      {version && <p className="module-meta">{t('Version')} {version}</p>}
    </div>
    <FFmpegActions model={model}/>
  </li></ul>;
}

function ffmpegNote(status: FFmpegStatus | undefined, failed: boolean) {
  if (!status) return failed ? 'Studio could not check FFmpeg.' : 'Checking video tools…';
  if (status.source === 'package') {
    return status.mp4 === 'computer' ? 'Installed. MP4 is made with the FFmpeg on this computer.' : 'Installed';
  }
  const own = status.installerAvailable;
  if (status.ready) return own ? 'Using the FFmpeg on this computer. Some features need Studio’s own copy.' : 'Using the FFmpeg on this computer.';
  return own ? 'Not installed' : 'Studio has no verified FFmpeg download for this computer.';
}

/** What else this computer needs for work the FFmpeg in use cannot do. */
function ffmpegLimits(status: FFmpegStatus | undefined) {
  const limits = [];
  if (status?.unavailable?.includes('encode')) limits.push('Making MP4 needs an FFmpeg with libx264 on this computer.');
  if (status?.source === 'package') limits.push('Burning captions into a video needs an FFmpeg with libass on this computer.');
  return limits;
}

function FFmpegActions({ model }: { model: ReturnType<typeof useFFmpeg> }) {
  const t = useT();
  const { status, failed, installing } = model;
  const installable = status?.installerAvailable && status.source !== 'package';
  const unsettled = failed || status?.ready === false;
  return <div className="module-actions">
    {installable && <Button className="button-primary" agentHandle="ffmpeg-install" onPress={model.install} disabled={installing}>
      {t(installing ? 'Installing…' : 'Install FFmpeg')}</Button>}
    {unsettled && <Button agentHandle="ffmpeg-recheck" variant="ghost" onPress={model.recheck}>{t('Recheck')}</Button>}
  </div>;
}
