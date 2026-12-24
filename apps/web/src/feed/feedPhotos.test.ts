import { describe, expect, it } from "vitest";
import {
  type FeedPhoto,
  feedMediaPath,
  feedPhotoFromDoc,
  LISTENER_STATUSES,
  readyPhotosForGrid,
  sortFeedNewestFirst,
} from "./feedPhotos";

const ts = (ms: number) => ({ toMillis: () => ms, seconds: 0, nanoseconds: 0 });

function doc(over: Record<string, unknown> = {}) {
  return {
    uid: "u1",
    authorName: "Tia Márcia",
    presetId: "normal",
    status: "ready",
    createdAt: ts(1000),
    derivatives: { thumb: "derived/e1/p1/thumb.webp", feed: "derived/e1/p1/feed.webp" },
    ...over,
  };
}

describe("feedPhotoFromDoc — doc do listener → foto do feed", () => {
  it("mapeia campos do doc ready com derivados", () => {
    expect(feedPhotoFromDoc("p1", doc())).toEqual({
      photoId: "p1",
      status: "ready",
      uid: "u1",
      authorName: "Tia Márcia",
      createdAt: 1000,
      thumbPath: "derived/e1/p1/thumb.webp",
      feedPath: "derived/e1/p1/feed.webp",
      filteredPath: null,
      presetId: "normal",
    });
  });

  it("doc sem derivados (ainda não ready) → thumbPath/feedPath null", () => {
    const photo = feedPhotoFromDoc("p2", doc({ status: "processing", derivatives: undefined }));
    expect(photo?.thumbPath).toBeNull();
    expect(photo?.feedPath).toBeNull();
    expect(photo?.status).toBe("processing");
  });

  it("authorName ausente/vazio → 'Convidado' (defensivo)", () => {
    expect(feedPhotoFromDoc("p3", doc({ authorName: null }))?.authorName).toBe("Convidado");
    expect(feedPhotoFromDoc("p3", doc({ authorName: "  " }))?.authorName).toBe("Convidado");
  });

  it("status fora do listener (futuro/desconhecido) → null (defensivo)", () => {
    expect(feedPhotoFromDoc("p4", doc({ status: "hidden" }))).toBeNull();
    expect(feedPhotoFromDoc("p4", doc({ status: undefined }))).toBeNull();
  });

  it("presetId inválido/ausente → 'normal' (o render da E5 normaliza igual)", () => {
    expect(feedPhotoFromDoc("p5", doc({ presetId: "vintage" }))?.presetId).toBe("normal");
    expect(feedPhotoFromDoc("p5", doc({ presetId: undefined }))?.presetId).toBe("normal");
    expect(feedPhotoFromDoc("p5", doc({ presetId: "dourado" }))?.presetId).toBe("dourado");
  });

  it("listener cobre os 4 status vivos do ciclo (uploading→…→failed)", () => {
    expect(LISTENER_STATUSES).toEqual(["uploading", "processing", "ready", "failed"]);
  });
});

describe("feedMediaPath — mídia do feed em tela cheia (contrato E5)", () => {
  const photo = (over: Partial<FeedPhoto> = {}): FeedPhoto => ({
    photoId: "p1",
    status: "ready",
    uid: "u1",
    authorName: "A",
    createdAt: 1000,
    thumbPath: "derived/e1/p1/thumb.webp",
    feedPath: "derived/e1/p1/feed.webp",
    filteredPath: null,
    presetId: "normal",
    ...over,
  });

  it("preset ≠ normal → o derivado filtrado ({preset}__feed.webp)", () => {
    expect(
      feedMediaPath(
        photo({ presetId: "dourado", filteredPath: "derived/e1/p1/dourado__feed.webp" }),
      ),
    ).toBe("derived/e1/p1/dourado__feed.webp");
  });

  it("preset normal (sem filtrado) → feed.webp — o 'filtered ?? feed'", () => {
    expect(feedMediaPath(photo())).toBe("derived/e1/p1/feed.webp");
  });

  it("doc ready sem derivados ainda (corrida) → null (placeholder honesto)", () => {
    expect(feedMediaPath(photo({ feedPath: null, filteredPath: null }))).toBeNull();
  });
});

describe("sortFeedNewestFirst / readyPhotosForGrid — ordem do feed", () => {
  const photo = (
    id: string,
    createdAt: number | null,
    status: FeedPhoto["status"] = "ready",
  ): FeedPhoto => ({
    photoId: id,
    status,
    uid: "u1",
    authorName: "A",
    createdAt,
    thumbPath: null,
    feedPath: null,
    filteredPath: null,
    presetId: "normal",
  });

  it("novas primeiro; sem createdAt por último; tiebreak estável", () => {
    const photos = [
      photo("old", 1000),
      photo("null", null),
      photo("new", 9000),
      photo("mid", 5000),
    ];
    expect(sortFeedNewestFirst(photos).map((p) => p.photoId)).toEqual([
      "new",
      "mid",
      "old",
      "null",
    ]);
    const tie = sortFeedNewestFirst([photo("b", 100), photo("a", 100)]);
    expect(tie.map((p) => p.photoId)).toEqual(["a", "b"]);
  });

  it("grid renderiza só ready, mantendo a ordem", () => {
    const photos = [
      photo("r1", 1000),
      photo("u1", 2000, "uploading"),
      photo("p1", 3000, "processing"),
      photo("r2", 4000),
      photo("f1", 5000, "failed"),
    ];
    expect(readyPhotosForGrid(photos).map((p) => p.photoId)).toEqual(["r2", "r1"]);
  });
});
