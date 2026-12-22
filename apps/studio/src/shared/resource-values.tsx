import { useT } from '@jini-ai/ui';
import type { MemoryProcess, MemorySnapshot } from '@sanaa/contracts';

export function formatMemory(bytes: number | null) {
  if (bytes === null) return 'Memory unavailable';
  return bytes >= 100_000_000 ? '~' + (bytes / 1e9).toFixed(1) + ' GB' : '~' + Math.round(bytes / 1e6) + ' MB';
}

export function formatCpu(percent: number | null) {
  return percent === null ? 'CPU unavailable' : Math.round(percent) + '%';
}

/** Whether memory or CPU use needs the owner's attention. */
export function resourceWarning(memory: MemorySnapshot | undefined) {
  if (!memory) return false;
  return memory.total.highMemory || memory.total.highCpu || memory.rows.some(row => row.highMemory);
}

export function approximateMetric(metric: MemorySnapshot['metric']) {
  return metric !== 'physical-footprint' && metric !== 'private-working-set';
}

export function MemoryFigure({ bytes }: { bytes: number | null }) {
  const t = useT();
  return bytes === null ? t('Memory unavailable') : formatMemory(bytes);
}

export function CpuFigure({ percent }: { percent: number | null }) {
  const t = useT();
  return percent === null ? t('CPU unavailable') : formatCpu(percent);
}

export function ProcessName({ row }: { row: MemoryProcess }) {
  const t = useT();
  const name = row.role === 'Main process' ? t('Sanaa Studio') : row.name || t('Unknown process');
  return <span className="resource-process-name" title={row.name || undefined}>
    <strong>{name}</strong>
    {row.role && row.role !== name && <span className="resource-role">{t(row.role)}</span>}
  </span>;
}

export function ResourceWarnings({ highMemory, highCpu }: Pick<MemoryProcess, 'highMemory' | 'highCpu'>) {
  const t = useT();
  return <>
    {highMemory && <span className="status-badge resource-warning" data-state="warning">{t('High memory use')}</span>}
    {highCpu && <span className="status-badge resource-warning" data-state="warning">{t('Sustained high CPU use')}</span>}
  </>;
}
