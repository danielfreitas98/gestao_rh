export type ImportIssueView = {
  line: number;
  message: string;
};

export type ImportState = {
  status: "idle" | "error" | "success";
  message?: string;
  issues?: ImportIssueView[];
};

export const idleImportState: ImportState = { status: "idle" };
