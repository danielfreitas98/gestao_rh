export type OccurrenceView = {
  id: string;
  employeeName: string;
  workDate: string;
  classCode: string;
  severityCode: string;
  code: string;
  message: string;
  measured: string;
};

export type CatalogRule = {
  versionId: string;
  code: string;
  name: string;
  basis: string;
  parameters: string;
  validFrom: string;
  validTo: string | null;
  adopted: boolean;
  severity: string | null;
};

export type HolidayRow = {
  id: string;
  date: string;
  name: string;
  establishmentName: string;
};

export type VersionOption = {
  id: string;
  label: string;
};

export type AnalysisListItem = {
  id: string;
  label: string;
  status: string;
  when: string;
};
