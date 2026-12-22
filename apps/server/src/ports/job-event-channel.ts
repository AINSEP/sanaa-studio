export type JobEventChannel = {
  readonly preOpenSignal: AbortSignal;
  send(data: string): void;
  open(): void;
  end(): void;
  abandon(): void;
  onClose(callback: () => void): void;
};
