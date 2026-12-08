import type { CaptionCue, CaptionKind, Project, ProjectDocument, ProjectSummary } from '@sanaa/contracts';

export interface ProjectFormat {
  read(text: string): ProjectDocument;
  write(document: ProjectDocument): string;
}
export interface CaptionFormat {
  read(kind: CaptionKind, text: string): CaptionCue[];
  write(kind: CaptionKind, cues: CaptionCue[]): string;
}
export interface ProjectRepo {
  get(id: string): Promise<Project | undefined>;
  list(input: { after?: string; limit: number }): Promise<ProjectSummary[]>;
  insert(value: Project): Promise<boolean>;
  replace(value: Project, previousRevision: number): Promise<boolean>;
}
export type ProjectDeps = { projects: ProjectRepo; format: ProjectFormat; captionFormat: CaptionFormat; requireVideo(id: string): Promise<void> };
