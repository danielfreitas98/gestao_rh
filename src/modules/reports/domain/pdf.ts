function escapePdf(value: string) {
  return value
    .replace(/[^\n\u0020-\u007e\u00a0-\u00ff]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

export function textPdf(lines: string[]) {
  const pageSize = 46;
  const source = lines.length === 0 ? ["Sem registros."] : lines;
  const chunks = Array.from({ length: Math.ceil(source.length / pageSize) }, (_, index) => source.slice(index * pageSize, index * pageSize + pageSize));
  const objects = new Map<number, string>();
  objects.set(1, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  let nextId = 4;
  for (const chunk of chunks) {
    const commands = ["BT", "/F1 10 Tf", "40 800 Td"];
    chunk.forEach((line, index) => {
      if (index > 0) commands.push("0 -16 Td");
      commands.push(`(${escapePdf(line.slice(0, 110))}) Tj`);
    });
    commands.push("ET");
    const stream = commands.join("\n");
    const contentId = nextId;
    const pageId = nextId + 1;
    nextId += 2;
    pageIds.push(pageId);
    objects.set(contentId, `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 1 0 R >> >> >>`);
  }
  objects.set(2, `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
  objects.set(3, "<< /Type /Catalog /Pages 2 0 R >>");

  const header = "%PDF-1.4\n";
  const ids = [...objects.keys()].sort((left, right) => left - right);
  const parts: string[] = [];
  const offsets = [0];
  let cursor = Buffer.byteLength(header, "latin1");
  for (const id of ids) {
    const body = objects.get(id) ?? "";
    const part = `${id} 0 obj\n${body}\nendobj\n`;
    offsets[id] = cursor;
    parts.push(part);
    cursor += Buffer.byteLength(part, "latin1");
  }
  const xref = [
    `xref\n0 ${ids.length + 1}`,
    "0000000000 65535 f ",
    ...ids.map((id) => `${String(offsets[id]).padStart(10, "0")} 00000 n `),
    `trailer\n<< /Size ${ids.length + 1} /Root 3 0 R >>`,
    `startxref\n${cursor}`,
    "%%EOF",
  ].join("\n");
  return Buffer.from(header + parts.join("") + xref, "latin1");
}
