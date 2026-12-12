import { Refusal, renderPresets, type RationalTime, type RenderPlan, type RenderSegment } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';

const seconds = (time: RationalTime) => (time.value / time.rate).toFixed(9);
export const renderDurationMs = (plan: RenderPlan) => 1000 * plan.duration.value / plan.duration.rate;

export function renderAssetIds(plan: RenderPlan) {
  const items = [...plan.video, ...plan.audio.flat()];
  return [...new Set(items.flatMap(item => item.kind === 'clip' ? [item.assetId] : []))];
}

type Context = { plan: RenderPlan; sources: VideoSource[] };
function trim(item: Extract<RenderSegment, { kind: 'clip' }>, sources: VideoSource[], kind: 'v' | 'a') {
  const index = sources.findIndex(source => source.id === item.assetId);
  if (index < 0) throw new Refusal('invalid_input', 'A linked input is missing.');
  const prefix = kind === 'a' ? 'a' : '';
  return `[${index}:${kind}:0]${prefix}trim=start=${seconds(item.sourceStart)}:duration=${seconds(item.duration)},${prefix}setpts=PTS-STARTPTS`;
}

function videoFilter(item: RenderSegment, { plan, sources }: Context) {
  const { width, height } = renderPresets[plan.preset];
  const size = width + ':' + height;
  if (item.kind === 'gap') return `color=c=black:s=${width}x${height}:r=${plan.fps}:d=${seconds(item.duration)},format=yuv420p`;
  return `${trim(item, sources, 'v')},scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${plan.fps},format=yuv420p`;
}

function audioFilter(item: RenderSegment, sources: VideoSource[]) {
  if (item.kind === 'gap') return 'anullsrc=r=48000:cl=stereo:d=' + seconds(item.duration) + ',aformat=sample_fmts=fltp';
  return trim(item, sources, 'a') + ',aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
}

function audioGraph({ plan, sources }: Context) {
  const tracks = plan.audio.filter(track => track.length > 0);
  const graph = tracks.flatMap((track, index) => {
    const labels = track.map((_, i) => `[a${index}_${i}]`);
    return [...track.map((item, i) => audioFilter(item, sources) + labels[i]),
      labels.join('') + `concat=n=${track.length}:v=0:a=1[at${index}]`];
  });
  const duration = seconds(plan.duration);
  const mix = tracks.length === 0 ? 'anullsrc=r=48000:cl=stereo:d=' + duration :
    tracks.map((_, i) => `[at${i}]`).join('') + `amix=inputs=${tracks.length}:duration=longest:normalize=0,apad,atrim=duration=${duration}`;
  // Short silent inputs can produce non-finite samples in loudnorm. Pad its analysis window only.
  return [...graph, mix + ',apad=whole_dur=4,loudnorm=I=-14:TP=-1.5:LRA=11,atrim=duration=' + duration + '[aout]'];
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
