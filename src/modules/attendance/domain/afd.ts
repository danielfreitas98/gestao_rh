import { createHash } from "node:crypto";

export type AfdMark = {
  nsr: string;
  recordedAt: string;
  cpf: string;
};

export type AfdParse =
  | { ok: true; marks: AfdMark[] }
  | { ok: false; message: string };

export function crc16CcittTrue(bytes: Uint8Array) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

function crcHex(bytes: Uint8Array) {
  return crc16CcittTrue(bytes).toString(16).padStart(4, "0");
}

function latin1(value: string) {
  return Buffer.from(value, "latin1");
}

export function type7Hash(head: string, previousHash: string | null) {
  return createHash("sha256")
    .update(head + (previousHash ?? ""), "latin1")
    .digest("hex");
}

function fail(message: string): AfdParse {
  return { ok: false, message };
}

function dateTime(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00)([+-]\d{4})$/.exec(value);
  if (!match?.[1] || !match[2]) return null;
  const instant = `${match[1]}${match[2].slice(0, 3)}:${match[2].slice(3)}`;
  const parsed = Date.parse(instant);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function cpfOf(field: string) {
  const compact = field.trim();
  if (!/^\d+$/.test(compact)) return null;
  if (compact.length === 11) return compact;
  if (compact.length === 12 && compact.startsWith("0")) return compact.slice(1);
  return null;
}

function checkCrc(line: string, nsr: string): AfdParse | null {
  if (line.length < 14) return fail(`O CRC-16 do registro ${nsr} não confere. Nenhum registro foi gravado.`);
  const body = latin1(line.slice(0, -4));
  const expected = crcHex(body);
  const found = line.slice(-4);
  if (expected.toLowerCase() !== found.toLowerCase()) {
    return fail(`O CRC-16 do registro ${nsr} não confere. Nenhum registro foi gravado.`);
  }
  return null;
}

export function parseAfd(bytes: Uint8Array): AfdParse {
  const text = Buffer.from(bytes).toString("latin1");
  const lines = text.split(/\r\n|\n|\r/).filter((line) => line.length > 0);
  if (lines.length === 0) return fail("O arquivo AFD está vazio. Nenhum registro foi gravado.");

  const marks: AfdMark[] = [];
  const counts = { "2": 0, "3": 0, "4": 0, "5": 0, "6": 0, "7": 0 };
  const sequence: number[] = [];
  let previousHash: string | null = null;
  let trailer: string | null = null;

  for (const line of lines) {
    if (line.startsWith("999999999")) {
      if (trailer) return fail("O arquivo AFD tem mais de um trailer. Nenhum registro foi gravado.");
      trailer = line;
      continue;
    }
    if (line.startsWith("ASSINATURA_DIGITAL")) continue;
    if (!/^\d{9}/.test(line) || line.length < 10) {
      return fail("O arquivo AFD tem um registro fora do leiaute. Nenhum registro foi gravado.");
    }
    const nsr = line.slice(0, 9);
    const type = line[9];
    if (type && type >= "2" && type <= "7" && nsr !== "000000000") sequence.push(Number(nsr));

    if (type === "1" || type === "2" || type === "3" || type === "4" || type === "5") {
      const invalid = checkCrc(line, nsr);
      if (invalid) return invalid;
    }

    if (type === "2" || type === "4" || type === "5" || type === "6") counts[type] += 1;

    if (type === "3") {
      counts["3"] += 1;
      if (line.length < 50) return fail(`O CRC-16 do registro ${nsr} não confere. Nenhum registro foi gravado.`);
      const recordedAt = dateTime(line.slice(10, 34));
      const cpf = cpfOf(line.slice(34, 46));
      if (!recordedAt || !cpf) return fail(`A marcação ${nsr} não passou na validação. Nenhum registro foi gravado.`);
      marks.push({ nsr, recordedAt, cpf });
    }

    if (type === "7") {
      counts["7"] += 1;
      if (line.length < 137) return fail(`O hash SHA-256 do registro ${nsr} não confere. Nenhum registro foi gravado.`);
      const head = line.slice(0, 73);
      const found = line.slice(73, 137);
      const expected = type7Hash(head, previousHash);
      if (expected.toLowerCase() !== found.toLowerCase() || !/^[0-9a-fA-F]{64}$/.test(found)) {
        return fail(`O hash SHA-256 do registro ${nsr} não confere. Nenhum registro foi gravado.`);
      }
      const recordedAt = dateTime(line.slice(10, 34));
      const cpf = cpfOf(line.slice(34, 46));
      if (!recordedAt || !cpf || !/^[0-9]{2}$/.test(line.slice(70, 72)) || !/^[01]$/.test(line[72] ?? "")) {
        return fail(`A marcação ${nsr} não passou na validação. Nenhum registro foi gravado.`);
      }
      marks.push({ nsr, recordedAt, cpf });
      previousHash = found;
    }

    if (!type || !"1234567".includes(type)) {
      return fail("O arquivo AFD tem um registro fora do leiaute. Nenhum registro foi gravado.");
    }
  }

  for (let index = 1; index < sequence.length; index += 1) {
    const current = sequence[index];
    const previous = sequence[index - 1];
    if (current == null || previous == null || current <= previous) {
      return fail("Os registros do AFD não estão em ordem de NSR. Nenhum registro foi gravado.");
    }
  }

  if (!trailer || trailer.length < 64 || trailer[63] !== "9") {
    return fail("O trailer do AFD não confere. Nenhum registro foi gravado.");
  }
  const expectedCounts = ["2", "3", "4", "5", "6", "7"] as const;
  for (let index = 0; index < expectedCounts.length; index += 1) {
    const type = expectedCounts[index];
    const field = trailer.slice(9 + index * 9, 18 + index * 9);
    if (type == null || !/^\d{9}$/.test(field) || Number(field) !== counts[type]) {
      return fail("O trailer do AFD não confere. Nenhum registro foi gravado.");
    }
  }
  if (marks.length === 0) return fail("O arquivo AFD não tem marcação de ponto. Nenhum registro foi gravado.");
  return { ok: true, marks };
}
