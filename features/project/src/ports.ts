import type { RenderPresetId, CaptionCue, CaptionKind, Project, ProjectDocument, ProjectRenderStart, ProjectSummary, ProjectTextExport } from '@sanaa/contracts';
import type { projectMediaLinks } from './media.js';
import type { ProjectHistory, historyActions } from './history.js';
import type { timelineActions } from './timeline/service.js';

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
  history(id: string, expected?: number): Promise<ProjectHistory>;
  commit(input: { next: Project; expected: number; history: ProjectHistory }): Promise<boolean>;
  /** False when the project is gone or no longer at `expected`. */
  remove(id: string, expected: number): Promise<boolean>;
}
export type Revision = { id: string; revision: number };
export type ClipLink = Revision & { track: number; item: number; assetId: string | null };
export interface CaptionService {
  update(input: Revision & { cues: CaptionCue[] }): Promise<Project>;
  importFile(input: Revision & { kind: CaptionKind; text: string; replace: true }): Promise<Project>;
  exportFile(input: { id: string; kind: CaptionKind }): Promise<ProjectTextExport>;
}
export interface ProjectService {
  render(input: Revision & RenderOptions): Promise<ProjectRenderStart>;
  create(input: { id: string; name: string; frameRate?: number }): Promise<Project>;
  remove(input: Revision): Promise<{ id: string }>;
  get(input: { id: string }): Promise<Project>;
  list: ProjectRepo['list'];
  captions: CaptionService;
  timeline: ReturnType<typeof timelineActions>;
  history: ReturnType<typeof historyActions>;
  importProject(input: { id: string; text: string }): Promise<Project>;
  exportProject(input: { id: string }): Promise<ProjectTextExport>;
  mediaLinks(project: Project): ReturnType<typeof projectMediaLinks>;
  link(input: ClipLink): Promise<Project>;
}
export type ProjectMediaKind = 'video' | 'audio';
export interface ProjectMedia {
  available(id: string, kind: ProjectMediaKind): Promise<boolean>;
  requireAsset(id: string, kind: ProjectMediaKind): Promise<{ name: string; durationMs?: number }>;
}
export type ProjectDeps = { render: ProjectRender; projects: ProjectRepo; format: ProjectFormat; captionFormat: CaptionFormat; media: ProjectMedia };
/** `jobId` makes a retried call find its first render instead of queueing another. */
type RenderOptions = { preset: RenderPresetId; burnCaptions: boolean; jobId?: string; name?: string };
export interface ProjectRender {
  start(input: { project: Project } & RenderOptions): Promise<ProjectRenderStart>;
}
