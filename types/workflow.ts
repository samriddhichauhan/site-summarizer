export const WORKFLOW_STEP_TYPES = ["scrape", "clean", "extract", "summarize", "embed", "export"] as const;
export type WorkflowStepType = (typeof WORKFLOW_STEP_TYPES)[number];

/** One step of a saved workflow. */
export interface WorkflowStep {
  id: string;
  type: WorkflowStepType;
  name: string;
  /** extract: `prompt`; export: `datasetName`. */
  config?: Record<string, unknown>;
}

/** "warning": the step finished, but not as intended, e.g. without the AI model. */
export type WorkflowStepStatus = "pending" | "running" | "success" | "warning" | "failed" | "skipped";

export interface WorkflowStepResult {
  id: string;
  type: WorkflowStepType;
  name: string;
  status: WorkflowStepStatus;
  /** What the step did, or why it failed. */
  message: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface WorkflowRun {
  id: number;
  pipelineId: number;
  status: "running" | "success" | "failed";
  targetUrl: string | null;
  errorMessage: string | null;
  steps: WorkflowStepResult[];
  logs: string[];
  startedAt: string;
  completedAt: string | null;
}

export interface WorkflowRunDetail extends WorkflowRun {
  /** Result of the run; null while it is running or when it failed. */
  output: Record<string, unknown> | null;
}

export interface Workflow {
  id: number;
  name: string;
  description: string | null;
  steps: WorkflowStep[];
  createdAt: string;
  /** Newest first. */
  runs: WorkflowRun[];
}
