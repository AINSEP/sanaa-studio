import { useT } from '@jini-ai/ui';
import { NavIcon } from './nav-icons.js';
import type { NavProps } from './NavBar.js';

/** Sets the opposite of what is on screen, so it also works from "System". Icon and name say what a click does. */
export function SchemeButton({ scheme, setScheme }: Pick<NavProps, 'scheme' | 'setScheme'>) {
  const t = useT();
  const next = scheme === 'dark' ? 'light' : 'dark';
  const name = t(next === 'light' ? 'Switch to light' : 'Switch to dark');
  return <button type="button" className="studio-nav-item jini-tooltip" aria-label={name} data-tooltip={name} data-tooltip-placement="right"
    data-agent-element="nav-scheme" onClick={() => setScheme(next)}>
    <NavIcon path={next === 'light' ? 'sun' : 'moon'}/>
  </button>;
}
