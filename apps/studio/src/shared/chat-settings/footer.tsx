import { RemixIcon } from '@jini-ai/ui';

/** A footer button that cannot be used yet. `aria-disabled` keeps it focusable, so its tooltip still shows. */
export function UnavailableButton({ label, tooltip, icon, className = '' }: { label: string; tooltip: string; icon: string; className?: string }) {
  return <button type="button" className={'jini-composer-attach studio-composer-unavailable ' + className}
    aria-disabled="true" aria-label={label} title={tooltip}><RemixIcon name={icon} size={18}/></button>;
}
