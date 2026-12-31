import { Refusal, renderPresets, type RationalTime, type RenderPlan, type RenderSegment } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';

const seconds = (time: RationalTime) => (time.value / time.rate).toFixed(9);
export const renderDurationMs = (plan: Pick<RenderPlan, 'duration'>) => 1000 * plan.duration.value / plan.duration.rate;

export function renderAssetIds(plan: RenderPlan) {
  const items = [...plan.video, ...plan.audio.flat()];
  return [...new Set(items.flatMap(item => item.kind === 'clip' ? [item.assetId] : []))];
}

type AudioGraph = { plan: Pick<RenderPlan, 'audio' | 'duration'>; sources: VideoSource[]; limiterLatency?: boolean };
type Context = AudioGraph & { plan: RenderPlan };
function trim(item: Extract<RenderSegment, { kind: 'clip' }>, sources: VideoSource[], kind: 'v' | 'a') {
  const index = sources.findIndex(source => source.id === item.assetId);
  if (index < 0) throw new Refusal('invalid_input', 'A linked input is missing.');
  const prefix = kind === 'a' ? 'a' : '';
  return `[${index}:${kind}:0]${prefix}trim=start=${seconds(item.sourceStart)}:duration=${seconds(item.duration)},${prefix}setpts=PTS-STARTPTS`;
}

function videoFilter(item: RenderSegment, { plan, sources }: Context) {
  const { width, height } = renderPresets[plan.preset];
  if (item.kind === 'gap') return `color=c=black:s=${width}x${height}:r=${plan.fps}:d=${seconds(item.duration)},format=yuv420p`;
  return `${trim(item, sources, 'v')},${fitSquarePixels(width, height)},fps=${plan.fps},format=yuv420p`;
}

export function scaleForDisplay(width: number | string, height: number | string) {
  // Fit the display aspect ratio before resetting SAR. YUV 4:2:0 needs even dimensions.
  const fitWidth = `max(2,2*round(min(${width},${height}*dar)/2))`;
  const fitHeight = `max(2,2*round(min(${height},${width}/dar)/2))`;
  // Accurate rounding avoids corrupt rows in older FFmpeg's scaler when resizing before padding.
  return `scale='${fitWidth}':'${fitHeight}':flags=bicubic+accurate_rnd`;
}

export function fitSquarePixels(width: number, height: number) {
  return `${scaleForDisplay(width, height)},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

function audioFilter(item: RenderSegment, sources: VideoSource[]) {
  if (item.kind === 'gap') return 'anullsrc=r=48000:cl=stereo:d=' + seconds(item.duration) + ',aformat=sample_fmts=fltp';
  const stereo = stereoFilter(sources.find(source => source.id === item.assetId)?.probe);
  return trim(item, sources, 'a') + ',aresample=48000,' + stereo + ',aformat=sample_fmts=fltp';
}

/** Stereo at the same level. FFmpeg's own mono-to-stereo mix lowers each side by 3 dB, so copy the one channel instead. */
export function stereoFilter(probe?: VideoSource['probe']) {
  return probe?.channels === 1 ? 'pan=stereo|c0=c0|c1=c0' : 'aformat=channel_layouts=stereo';
}

export function audioGraph({ plan, sources, limiterLatency }: AudioGraph) {
  const tracks = plan.audio.filter(track => track.length > 0);
  const graph = tracks.flatMap((track, index) => {
    const labels = track.map((_, i) => `[a${index}_${i}]`);
    return [...track.map((item, i) => audioFilter(item, sources) + labels[i]),
      labels.join('') + `concat=n=${track.length}:v=0:a=1[at${index}]`];
  });
  const duration = seconds(plan.duration);
  const mix = tracks.length === 0 ? 'anullsrc=r=48000:cl=stereo:d=' + duration :
    tracks.map((_, i) => `[at${i}]`).join('') + `amix=inputs=${tracks.length}:duration=longest:normalize=0,apad,atrim=duration=${duration}`;
  // Clip levels are the user's. Only summed tracks get a peak limiter, at -1.5 dBFS with no makeup gain.
  const limiter = tracks.length > 1 ? ',alimiter=limit=0.841395:level=disabled' + (limiterLatency ? ':latency=1' : '') : '';
  return [...graph, mix + limiter + '[aout]'];
}

export function projectFilterGraph(input: Context): string {
  const { plan } = input;
  const labels = plan.video.map((_, i) => `[v${i}]`);
  const video = plan.video.map((item, i) => videoFilter(item, input) + labels[i]);
  const subtitles = plan.burnCaptions && plan.captions.length ? ",subtitles=filename='captions.srt'" : '';
  // Extend short picture tracks with black when audio continues.
  // Concat uses microseconds, where a padded 30 fps frame is rounded to 33333 us.
  const frames = Math.max(1, Math.round(plan.duration.value * plan.fps / plan.duration.rate));
  const finish = `tpad=stop=-1:stop_mode=add,trim=end_frame=${frames}`;
  return [...video, labels.join('') + `concat=n=${video.length}:v=1:a=0,${finish}${subtitles}[vout]`, ...audioGraph(input)].join(';\n');
}
