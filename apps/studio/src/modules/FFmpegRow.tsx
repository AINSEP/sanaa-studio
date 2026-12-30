import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, Checkbox } from '@jini-ai/ui-kit/react';
import { ffmpegStatus, type FFmpegStatus } from '@sanaa/contracts';
import { openh264 as cisco } from '@sanaa/ffmpeg/openh264';
import { useReadState, type Session } from '../shared/hooks.js';

type Tools = Pick<Session, 'api' | 'stamp' | 'invoke'>;

/** FFmpeg's state, its install action and the codec preference, from the same tools the Video page and the AI use. */
export function useFFmpeg({ api, stamp, invoke }: Tools) {
  const read = useReadState({ api, stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus });
  const [installing, setInstalling] = useState(false);
  const install = async () => {
    setInstalling(true);
    // The session reads the status again after a success or a request for approval; a refusal shows in its notice.
    await invoke('media.ffmpeg.install', {});
    setInstalling(false);
  };
  const [switching, setSwitching] = useState(false);
  const setOpenH264 = async (enabled: boolean) => {
    setSwitching(true);
    await invoke('media.ffmpeg.codec.set', { enabled });
    setSwitching(false);
  };
  return { status: read.value, failed: !!read.error, installing, install, switching, setOpenH264,
    recheck: () => { void read.retry(); } };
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
      {model.status?.openh264 && <OpenH264Setting codec={model.status.openh264} model={model}/>}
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
  if (status?.unavailable?.includes('encode')) limits.push(mp4Limit(status.openh264));
  if (status?.source === 'package') limits.push('Burning captions into a video needs an FFmpeg with libass on this computer.');
  return limits;
}

/** Where Cisco's codec is offered it is a second way to make MP4, unless it is already in place and MP4 still cannot be made. */
function mp4Limit(codec: FFmpegStatus['openh264']) {
  if (!codec || (codec.enabled && codec.installed)) return 'Making MP4 needs an FFmpeg with libx264 on this computer.';
  if (codec.enabled) return 'Making MP4 needs OpenH264 downloaded, or an FFmpeg with libx264 on this computer.';
  return codec.installed ? 'Making MP4 needs OpenH264 turned on, or an FFmpeg with libx264 on this computer.'
    : 'Making MP4 needs OpenH264 turned on and downloaded, or an FFmpeg with libx264 on this computer.';
}

/** Cisco's binary licence: the user can turn the codec off and on again, with Cisco's credit line beside that control. */
function OpenH264Setting({ codec, model }: { codec: NonNullable<FFmpegStatus['openh264']>; model: ReturnType<typeof useFFmpeg> }) {
  const t = useT();
  // settings-group is what puts a Jini checkbox and its label on one line.
  return <div className="module-engine settings-group">
    <Checkbox label={t('Use OpenH264 to make MP4')} agentHandle="ffmpeg-openh264" checked={codec.enabled}
      disabled={model.switching || model.installing} onCheckedChange={({ checked }) => model.setOpenH264(checked)}/>
    <p className="module-meta">{t(cisco.credit)} <a href={cisco.licenseUrl} target="_blank" rel="noreferrer">{t('License terms')}</a></p>
    {codec.message && <p className="module-error" role="status">{t(codec.message)}</p>}
  </div>;
}

/** Which download the row offers, if any. */
function ffmpegDownloads(status: FFmpegStatus | undefined) {
  const installable = status?.installerAvailable && status.source !== 'package';
  // Install is gone once Studio's FFmpeg is in place, but it is also what downloads a codec that is still missing.
  const codecMissing = !installable && status?.openh264?.enabled && !status.openh264.installed;
  return { installable, codecMissing };
}

function FFmpegActions({ model }: { model: ReturnType<typeof useFFmpeg> }) {
  const t = useT();
  const { status, failed, installing } = model;
  const { installable, codecMissing } = ffmpegDownloads(status);
  const unsettled = failed || status?.ready === false;
  return <div className="module-actions">
    {installable && <Button className="button-primary" agentHandle="ffmpeg-install" onPress={model.install} disabled={installing}>
      {t(installing ? 'Installing…' : 'Install FFmpeg')}</Button>}
    {codecMissing && <Button className="button-primary" agentHandle="ffmpeg-openh264-download" onPress={model.install}
      disabled={installing || model.switching}>{t(installing ? 'Downloading…' : 'Download OpenH264')}</Button>}
    {unsettled && <Button agentHandle="ffmpeg-recheck" variant="ghost" onPress={model.recheck}>{t('Recheck')}</Button>}
  </div>;
}
