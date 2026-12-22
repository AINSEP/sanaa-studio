import { RemixIcon, useT } from '@jini-ai/ui';
import { Dialog } from '@jini-ai/ui-kit/react';
import type { MemoryProcess, MemorySnapshot } from '@sanaa/contracts';
import { useEffect, useRef, type MouseEvent } from 'react';
import {
  approximateMetric, CpuFigure, formatCpu, formatMemory, MemoryFigure, ProcessName, ResourceWarnings,
} from '../shared/resource-values.js';
import { useResources } from '../shared/resources-state.js';

export function ResourcesChip({ openMemory }: { openMemory(): void }) {
  const { memory, open, setOpen } = useResources();
  const visitMemory = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(false);
    openMemory();
  };
  return <>
    <ResourcesTrigger memory={memory} open={open} onOpen={() => setOpen(true)}/>
    <ResourcesDialog memory={memory} open={open} onClose={() => setOpen(false)} onMemory={visitMemory}/>
  </>;
}

export function ResourcesTrigger({ memory, open, onOpen }: { memory?: MemorySnapshot; open: boolean; onOpen(): void }) {
  const t = useT();
  const bytes = memory?.total.bytes ?? null;
  const value = bytes === null ? t('Memory unavailable') : formatMemory(bytes);
  const { description, label, warning } = triggerCopy(memory, value, t);
  const activate = (event: MouseEvent<HTMLButtonElement>) => { event.currentTarget.focus(); onOpen(); };
  return <button type="button" className="studio-resources-chip" data-agent-element="resources-chip"
    data-warning={warning} title={description} aria-label={label}
    aria-haspopup="dialog" aria-expanded={open} onClick={activate}>
    <RemixIcon name="cpu-line" size={15} aria-hidden="true"/>
    <span>{value}</span>
  </button>;
}

/** Whether memory or CPU use needs the owner's attention. */
export function resourceWarning(memory: MemorySnapshot | undefined) {
  if (!memory) return false;
  return memory.total.highMemory || memory.total.highCpu || memory.rows.some(row => row.highMemory);
}

function triggerCopy(memory: MemorySnapshot | undefined, value: string, t: ReturnType<typeof useT>) {
  const approximation = memory && memory.total.bytes !== null && approximateMetric(memory.metric);
  const description = t('Memory used by Sanaa Studio and its helper programs: {amount}', {
    amount: approximation ? value + ' ' + t('approx.') : value,
  });
  const highMemory = !!memory && (memory.total.highMemory || memory.rows.some(row => row.highMemory));
  const highCpu = !!memory?.total.highCpu;
  const label = [t('Resources'), description, highMemory && t('High memory use'), highCpu && t('Sustained high CPU use')]
    .filter(Boolean).join(' · ');
  return { description, label, warning: resourceWarning(memory) };
}

export function ResourcesDialog({ memory, open, onClose, onMemory }: {
  memory?: MemorySnapshot; open: boolean; onClose(): void; onMemory(event: MouseEvent<HTMLAnchorElement>): void;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && dialog.current) return containFocus(dialog.current);
  }, [open]);
  return <Dialog ref={dialog} open={open} title={t('Resources')} onClose={onClose} closeLabel={t('Close')} className="studio-resources-dialog">
    {open && <>
      <div className="resources-body">
        <ResourcesSummary memory={memory}/>
        <div className="panel table-panel resources-table" tabIndex={0} role="region" aria-label={t('Studio process resources')}>
          <ResourcesTable memory={memory}/>
        </div>
        <p className="resources-note">{t('Memory totals are estimates and can include not-yet-freed memory. CPU uses one core as 100%.')}</p>
      </div>
      <a className="resources-link" href="/memory" onClick={onMemory}>{t('Open Memory page')}</a>
    </>}
  </Dialog>;
}

function containFocus(dialog: HTMLDialogElement) {
  const wrap = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    // Native modality makes the app inert, but Tab at an edge can still move into the browser chrome.
    const targets = dialog.querySelectorAll<HTMLElement>('[tabindex="0"], a[href], button:not(:disabled)');
    const first = targets[0], last = targets[targets.length - 1];
    const active = dialog.ownerDocument.activeElement;
    if (active !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  };
  dialog.addEventListener('keydown', wrap);
  return () => dialog.removeEventListener('keydown', wrap);
}

function ResourcesSummary({ memory }: { memory?: MemorySnapshot }) {
  const t = useT();
  const percent = memory?.total.cpuPercent ?? null;
  return <p className="resources-summary">
    {t('Total:')} <MemoryFigure bytes={memory?.total.bytes ?? null}/> · {percent === null
      ? t('CPU unavailable') : t('CPU {percent} of one core', { percent: formatCpu(percent) })}
  </p>;
}

function ResourcesTable({ memory }: { memory?: MemorySnapshot }) {
  const t = useT();
  const total = memory?.total;
  return <table>
    <thead><tr><th scope="col">{t('Process')}</th><th scope="col">{t('PID')}</th>
      <th scope="col">{t('Memory')}</th><th scope="col">{t('CPU')}</th></tr></thead>
    <tbody>
      <tr className="resource-total">
        <th scope="row">{t('Sanaa Studio')}{total && <ResourceWarnings {...total}/>}</th><td>—</td>
        <td><MemoryFigure bytes={total?.bytes ?? null}/></td><td><CpuFigure percent={total?.cpuPercent ?? null}/></td>
      </tr>
      {memory?.rows.map(row => <ResourceRow key={row.pid} row={row}/>)}
    </tbody>
  </table>;
}

function ResourceRow({ row }: { row: MemoryProcess }) {
  return <tr className="resource-process">
    <th scope="row"><ProcessName row={row}/><ResourceWarnings {...row}/></th>
    <td>{row.pid}</td><td><MemoryFigure bytes={row.bytes}/></td><td><CpuFigure percent={row.cpuPercent}/></td>
  </tr>;
}
