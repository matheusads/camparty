import { describe, expect, it } from "vitest";
import { derivedPaths, parseOriginalPath } from "./paths";

describe("parseOriginalPath", () => {
  it("extrai eventId/uid/photoId de originals/{eventId}/{uid}/{photoId}.{ext}", () => {
    expect(parseOriginalPath("originals/casamento/u1/abc-123.heic")).toEqual({
      eventId: "casamento",
      uid: "u1",
      photoId: "abc-123",
    });
    expect(parseOriginalPath("originals/e1/uid2/0198f7b2-café.webp")).toEqual({
      eventId: "e1",
      uid: "uid2",
      photoId: "0198f7b2-café",
    });
  });

  it("ignora qualquer caminho fora de originals/", () => {
    expect(parseOriginalPath("derived/e1/p1/thumb.webp")).toBeNull();
    expect(parseOriginalPath("export/e1/p1/dourado__feed.webp")).toBeNull();
    expect(parseOriginalPath("backup/originals/e1/u1/p.jpg")).toBeNull();
  });

  it("rejeita estrutura incompleta ou malformada", () => {
    expect(parseOriginalPath("originals/e1/u1")).toBeNull(); // sem arquivo
    expect(parseOriginalPath("originals/e1/p1.jpg")).toBeNull(); // sem uid
    expect(parseOriginalPath("originals/e1/u1/a/b.jpg")).toBeNull(); // aninhado demais
    expect(parseOriginalPath("originals//u1/p.jpg")).toBeNull(); // eventId vazio
    expect(parseOriginalPath("originals/e1/u1/.heic")).toBeNull(); // photoId vazio
    expect(parseOriginalPath("originals/e1/u1/semextensao")).toBeNull();
    expect(parseOriginalPath("")).toBeNull();
  });
});

describe("derivedPaths", () => {
  it("normal gera só thumb e feed", () => {
    expect(derivedPaths("e1", "p1", "normal")).toEqual({
      thumb: "derived/e1/p1/thumb.webp",
      feed: "derived/e1/p1/feed.webp",
    });
  });

  it("preset id vai no nome do derivado filtrado", () => {
    expect(derivedPaths("e1", "p1", "dourado")).toEqual({
      thumb: "derived/e1/p1/thumb.webp",
      feed: "derived/e1/p1/feed.webp",
      filtered: "derived/e1/p1/dourado__feed.webp",
    });
    expect(derivedPaths("casamento", "abc-123", "anos90").filtered).toBe(
      "derived/casamento/abc-123/anos90__feed.webp",
    );
  });
});
