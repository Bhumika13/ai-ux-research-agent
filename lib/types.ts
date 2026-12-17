export interface Document {
  id: string;
  filename: string;
  type: "interview" | "survey";
  content: string;
  uploadedAt: string;
}

export interface Theme {
  label: string;
  percentage: number;
}

export interface AnalysisResult {
  themes: Theme[];
  painPoints: string[];
  issueReports?: AnalysisIssue[];
  participantLabels?: string[];
  categorized: CategorizedFindings;
  findingsSummary: string;
  generatedAt: string;
}

export type ReportClassification =
  | "Workflow interaction"
  | "Information architecture"
  | "Mental model"
  | "Business logic issue"
  | "Good";

export interface AnalysisIssue {
  category: string;
  classification: ReportClassification;
  title: string;
  participantLabels: string[];
  observations: string[];
  quotes: { text: string; participant: string }[];
  recommendations: string[];
}

export interface ChatMessage {
  role: "user" | "agent";
  content: string;
  timestamp: string;
}

export interface SummaryResult {
  summary: string;
  recommendations: string[];
}

export interface HypothesisTask {
  order: number;
  label: string;
  phase?: string;
}

export interface TaskScore {
  participant: string;
  task: string;
  seq: number | null;
  seqLabel?: string;
  success: boolean | null;
}

export interface SusScore {
  participant: string;
  score: number;
}

export interface ManualSusEntry {
  participant: string;
  answers: number[];
  score: number;
}

export interface SystemSusScore {
  system: "old" | "new";
  measure: "UMUX-Lite" | "SUS";
  score: number;
  sessions: { participant: string; score: number }[];
}

export interface ScoresData {
  taskScores: TaskScore[];
  susScores: SusScore[];
}

export interface CategoryFindings {
  good: string[];
  bad: string[];
}

export interface CategorizedFindings {
  workflowInteraction: CategoryFindings;
  visualDesign: CategoryFindings;
  mentalModel: CategoryFindings;
}

export type Methodology =
  | "usability-test"
  | "user-interview"
  | "contextual-inquiry"
  | "diary-study"
  | "survey"
  | "other";

export interface StudySetup {
  startDate: string | null;
  endDate: string | null;
  methodology: Methodology | null;
  methodologyOther: string;
}

export type SessionMode = "online" | "in-person";

export interface Participant {
  id: string;
  label: string;
  mode: SessionMode | null;
  durationMinutes: number | null;
  durationSource: "audio" | "manual" | null;
}

export type FileKind = "audio" | "transcript" | "pdf" | "table";
export type FileStatus = "uploaded" | "processing" | "ready" | "failed";
export type SpeakerRole = "participant" | "moderator" | "other";

export interface Segment {
  id: string;
  speaker: string;
  text: string;
  originalText?: string;
  startSec?: number;
  endSec?: number;
  page?: number;
  line?: number;
}

export interface ResearchFile {
  id: string;
  filename: string;
  kind: FileKind;
  sizeBytes: number;
  blobPathname: string | null;
  participantId: string | null;
  status: FileStatus;
  error: string | null;
  statusChangedAt: string;
  durationSec: number | null;
  segments: Segment[];
  tableText: string | null;
  speakerRoles: Record<string, SpeakerRole>;
  reviewed: boolean;
  uploadedAt: string;
}
