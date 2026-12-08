import { describe, expect, it } from "vitest";
import { crc16CcittTrue, parseAfd, type7Hash } from "@/modules/attendance/domain/afd";

function crcLine(body: string) {
  const crc = crc16CcittTrue(Buffer.from(body, "latin1")).toString(16).padStart(4, "0");
  return body + crc;
}

function type7(nsr: string, previous: string | null, cpf = "52998224725") {
  const head = `${nsr}7` + "2026-06-15T08:00:00-0300" + cpf.padEnd(12, " ") + "2026-06-15T08:00:00-0300" + "020";
  return head + type7Hash(head, previous);
}

function trailer(type7Count: number) {
  const counts = [0, 0, 0, 0, 0, type7Count];
  return `999999999${counts.map((count) => String(count).padStart(9, "0")).join("")}9`;
}

function file(lines: string[]) {
  return Buffer.from(lines.join("\r\n") + "\r\n", "latin1");
}

describe("AFD da Portaria 671", () => {
  it("confere o CRC-16 CCITT-TRUE do exemplo oficial", () => {
    expect(crc16CcittTrue(Buffer.from("123456789", "latin1")).toString(16)).toBe("2189");
  });

  it("aceita marcação tipo 7 com hash encadeado e recusa hash adulterado", () => {
    const header = crcLine("0000000001" + "x".repeat(288));
    const first = type7("000000001", null);
    const secondHead = "0000000027" + "2026-06-15T18:00:00-0300" + "52998224725 ".padEnd(12, " ").slice(0, 12) + "2026-06-15T18:00:00-0300" + "020";
    const second = secondHead + type7Hash(secondHead, first.slice(73, 137));
    const parsed = parseAfd(file([header, first, second, trailer(2)]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.marks).toHaveLength(2);
    expect(parsed.marks[0]?.cpf).toBe("52998224725");
    expect(parsed.marks[0]?.recordedAt).toBe("2026-06-15T11:00:00.000Z");

    const broken = second.slice(0, 80) + (second[80] === "a" ? "b" : "a") + second.slice(81);
    const rejected = parseAfd(file([header, first, broken, trailer(2)]));
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.message).toContain("SHA-256");
  });

  it("rejeita o arquivo inteiro quando o CRC de um registro muda", () => {
    const header = crcLine("0000000001" + "x".repeat(288));
    const changed = `${header.slice(0, 20)}Y${header.slice(21)}`;
    const parsed = parseAfd(file([changed, type7("000000001", null), trailer(1)]));
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.message).toContain("CRC-16");
  });
});
