import "server-only";

import ExcelJS from "exceljs";
import { matrixToRows, parseDelimited } from "@/modules/employees/domain/delimited";

function cellText(value: ExcelJS.CellValue) {
  if (value == null) return "";
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((part) => part.text).join("").trim();
    if ("result" in value) return cellText(value.result);
    if ("text" in value && typeof value.text === "string") return value.text.trim();
  }
  return String(value).trim();
}

export async function readSpreadsheet(file: File) {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    return { error: null, ...matrixToRows(parseDelimited(buffer.toString("utf8"))) };
  }

  if (!name.endsWith(".xlsx")) {
    return { error: "Envie um arquivo CSV ou XLSX." as const, headers: [], rows: [] };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { error: "A planilha está vazia." as const, headers: [], rows: [] };

  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values: string[] = [];
    for (let column = 1; column <= row.cellCount; column += 1) {
      values.push(cellText(row.getCell(column).value));
    }
    matrix[rowNumber - 1] = values;
  });
  for (let index = 0; index < matrix.length; index += 1) matrix[index] ??= [];

  return { error: null, ...matrixToRows(matrix) };
}
