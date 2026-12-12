import type { RenderPresetId, CaptionCue, CaptionKind, Project, ProjectDocument, ProjectSummary } from '@sanaa/contracts';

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
export type Revision = { id: string; revision: number };
export type ClipLink = Revision & { track: number; item: number; assetId: string | null };
export interface CaptionService {
  update(input: Revision & { cues: CaptionCue[] }): Promise<Project>;
  importFile(input: Revision & { kind: CaptionKind; text: string; replace: true }): Promise<Project>;
  exportFile(input: { id: string; kind: CaptionKind }): Promise<{ text: string }>;
}
export interface ProjectService {
  render(input: Revision & RenderOptions): Promise<{ jobId: string }>;
  get(input: { id: string }): Promise<Project>;
  list: ProjectRepo['list'];
  captions: CaptionService;
  importProject(input: { id: string; text: string }): Promise<Project>;
  exportProject(input: { id: string }): Promise<{ text: string }>;
  link(input: ClipLink): Promise<Project>;
}
export type ProjectDeps = { render: ProjectRender; projects: ProjectRepo; format: ProjectFormat; captionFormat: CaptionFormat; requireVideo(id: string): Promise<void> };
type RenderOptions = { preset: RenderPresetId; burnCaptions: boolean };
export interface ProjectRender {
  start(input: { project: Project } & RenderOptions): Promise<{ jobId: string }>;
}
