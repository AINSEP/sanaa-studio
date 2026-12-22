import { useEffect } from 'react';

export const pageTitle = (label: string) => label + ' · Sanaa Studio';
export function usePageTitle(label: string) {
  useEffect(() => { document.title = pageTitle(label); }, [label]);
}
