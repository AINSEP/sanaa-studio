import type { ClaimedAttachment } from '@sanaa/contracts';

/** The computer's folder chooser and folders, as the host provides them. */
export interface ChatFolders {
  status(): { available: boolean; reason?: string };
  pick(): Promise<string | null>;
  exists(directory: string): Promise<boolean>;
}
/** What the host does with a file the running turn claimed. */
export interface ChatFiles {
  read(file: ClaimedAttachment, offset: number): Promise<unknown>;
  save(file: ClaimedAttachment, folderId: string | null): Promise<unknown>;
}
