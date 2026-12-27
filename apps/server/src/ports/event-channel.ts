/** One response that stays open and carries events to a page. */
export type EventChannel = {
  readonly preOpenSignal: AbortSignal;
  send(data: string, name?: string): void;
  open(): void;
  end(): void;
  abandon(): void;
  onClose(callback: () => void): void;
};
