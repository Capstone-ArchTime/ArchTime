export interface IEvidence {
  id: string;
  projectId: string;
  changeTitle: string;
  type: string; // 'MODULE EXTRACTION', 'DEPENDENCY CHANGE', 'MODULE SPLIT'
  repository: string;
  commit: string;
  files: number;
  date: Date;
  summary: string;
  depsAdded: number;
  depsRemoved: number;
  sourceFiles: string[];
  diffBefore: string;
  diffAfter: string;
}
