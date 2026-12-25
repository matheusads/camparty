import { describe, expect, it } from "vitest";
import { countPhotosByEvent, MY_EVENTS_PHOTO_LIMIT } from "./myEvents";

describe("countPhotosByEvent — agrupamento das festas do usuário", () => {
  it("conta por evento preservando a ordem da primeira aparição", () => {
    expect(countPhotosByEvent(["e1", "e2", "e1", "e3", "e2", "e1"])).toEqual([
      { eventId: "e1", photoCount: 3 },
      { eventId: "e2", photoCount: 2 },
      { eventId: "e3", photoCount: 1 },
    ]);
  });

  it("sem fotos → lista vazia", () => {
    expect(countPhotosByEvent([])).toEqual([]);
  });

  it("teto de varredura é um número são para o grupo de amigos", () => {
    expect(MY_EVENTS_PHOTO_LIMIT).toBeGreaterThanOrEqual(100);
    expect(MY_EVENTS_PHOTO_LIMIT).toBeLessThanOrEqual(1000);
  });
});
