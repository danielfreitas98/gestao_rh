import { describe, expect, it } from "vitest";
import { distanceMeters, geofenceStatus } from "@/modules/attendance/domain/geo";

describe("raio do estabelecimento", () => {
  it("considera dentro o ponto no limite e fora o ponto distante", () => {
    expect(distanceMeters(-23.55, -46.63, -23.55, -46.63)).toBe(0);
    const fence = { latitude: -23.55, longitude: -46.63, radiusMeters: 200 };
    expect(geofenceStatus({ latitude: -23.55, longitude: -46.63 }, fence)).toBe("aprovado");
    expect(geofenceStatus({ latitude: -23.0, longitude: -46.63 }, fence)).toBe("fora_do_raio");
    expect(geofenceStatus({ latitude: -23.55, longitude: -46.63 }, null)).toBe("pendente");
  });
});
