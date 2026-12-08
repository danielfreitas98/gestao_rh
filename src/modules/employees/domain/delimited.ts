import { normalizeHeader } from "@/modules/privacy/domain/import-guard";

export type ImportSourceRow = {
  line: number;
  values: Record<string, string>;
};

export function parseDelimited(text: string, delimiter?: "," | ";") {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const chosen = delimiter ?? (source.split("\n")[0]?.includes(";") ? ";" : ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === chosen) {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (char === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += char;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

export function matrixToRows(matrix: string[][]) {
  const headerIndex = matrix.findIndex((row) => row?.some((cell) => cell.trim().length > 0));
  if (headerIndex < 0) return { headers: [] as string[], rows: [] as ImportSourceRow[] };

  const headers = matrix[headerIndex].map((cell) => cell.trim());
  const rows: ImportSourceRow[] = [];

  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const line = matrix[index] ?? [];
    if (!line.some((cell) => cell.trim().length > 0)) continue;
    const values: Record<string, string> = {};
    headers.forEach((header, column) => {
      const key = normalizeHeader(header);
      if (!key) return;
      values[key] = (line[column] ?? "").trim();
    });
    rows.push({ line: index + 1, values });
  }

  return { headers, rows };
}
