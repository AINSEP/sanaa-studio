import type { ObservabilityConfirmRequest } from '@jini-ai/core/contracts/observability-module';
import { useCallback, useEffect, useRef, useState } from 'react';

/** A yes-or-no question the page waits on. Leaving the screen, or asking again, answers the earlier one "no". */
export function useConfirm() {
  const [request, setRequest] = useState<ObservabilityConfirmRequest>();
  const pending = useRef<(agreed: boolean) => void>(undefined);
  useEffect(() => () => { pending.current?.(false); }, []);
  const answer = useCallback((agreed: boolean) => {
    pending.current?.(agreed);
    pending.current = undefined;
    setRequest(undefined);
  }, []);
  const ask = useCallback((next: ObservabilityConfirmRequest) => new Promise<boolean>(resolve => {
    pending.current?.(false);
    pending.current = resolve;
    setRequest(next);
  }), []);
  return { request, ask, answer };
}
