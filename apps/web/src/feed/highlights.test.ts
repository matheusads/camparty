import { describe, expect, it } from "vitest";
import type { FeedPhoto } from "./feedPhotos";
import {
  highlightsFor,
  initialOf,
  MY_ROLL_KEY,
  photosByAuthor,
  uidColor,
  uidForHighlightKey,
} from "./highlights";

const photo = (id: string, uid: string, name: string, createdAt: number): FeedPhoto => ({
  photoId: id,
  status: "ready",
  uid,
  authorName: name,
  createdAt,
  thumbPath: `derived/e1/${id}/thumb.webp`,
  feedPath: `derived/e1/${id}/feed.webp`,
  filteredPath: null,
  presetId: "normal",
});

describe("uidColor — cor determinística derivada do uid", () => {
  it("mesmo uid → sempre a mesma cor (hsl válida)", () => {
    const first = uidColor("uid-anon-123");
    expect(uidColor("uid-anon-123")).toBe(first);
    expect(first).toMatch(/^hsl\(\d+ 62% 42%\)$/);
  });

  it("uids diferentes → cores espalhadas (não colidem em massa)", () => {
    const colors = new Set(Array.from({ length: 60 }, (_, i) => uidColor(`uid-${i}`)));
    // 60 uids → mais de 30 hues distintos (espalhamento, não união).
    expect(colors.size).toBeGreaterThan(30);
  });

  it("uid vazio também é determinístico (defensivo)", () => {
    expect(uidColor("")).toBe(uidColor(""));
  });
});

describe("initialOf — inicial do nome (unicode-safe)", () => {
  it("maiusculiza o primeiro caractere", () => {
    expect(initialOf("tia márcia")).toBe("T");
    expect(initialOf("Ana")).toBe("A");
  });

  it("acentos e emoji contam como UM caractere", () => {
    expect(initialOf("Édipo")).toBe("É");
    expect(initialOf("Álvaro")).toBe("Á");
  });

  it("vazio → '?' (defensivo)", () => {
    expect(initialOf("   ")).toBe("?");
  });
});

describe("highlightsFor — derivação dos destaques", () => {
  const photos = [
    photo("p1", "u-marcia", "Tia Márcia", 1000),
    photo("p2", "u-marcia", "Tia Márcia", 2000),
    photo("p3", "u-joao", "João", 3000),
    photo("p4", "u-meu", "Eu Mesmo", 4000),
  ];

  it("'Meu rolo' sempre primeiro, mesmo sem fotos do próprio uid", () => {
    const mine = highlightsFor([], "u-meu", "Eu Mesmo");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      key: MY_ROLL_KEY,
      uid: "u-meu",
      label: "Meu rolo",
      initial: "E",
      photoCount: 0,
    });
    expect(mine[0].color).toBe(uidColor("u-meu"));
  });

  it("sem uid (não deveria acontecer na página do membro) → só os outros", () => {
    expect(highlightsFor(photos, null)[0].key).toBe("u-marcia");
  });

  it("agrupa por uid: contagens somam e o grupo tem nome/inicial/cor", () => {
    const highlights = highlightsFor(photos, "u-meu", "Eu Mesmo");
    // "Meu rolo" primeiro; u-marcia tem 2 fotos; u-joao 1 (meu círculo de
    // fotógrafo não aparece — "Meu rolo" já cobre).
    expect(highlights.map((highlight) => highlight.key)).toEqual([
      MY_ROLL_KEY,
      "u-marcia",
      "u-joao",
    ]);

    const marcia = highlights.find((highlight) => highlight.key === "u-marcia");
    expect(marcia).toMatchObject({
      label: "Tia Márcia",
      initial: "T",
      color: uidColor("u-marcia"),
      photoCount: 2,
    });
  });

  it("empate de contagem → foto mais recente primeiro; empate total → uid", () => {
    const tie = highlightsFor([photo("a", "u-b", "B", 1000), photo("b", "u-a", "A", 5000)], null);
    expect(tie.map((highlight) => highlight.key)).toEqual(["u-a", "u-b"]); // A mais recente
    const fullTie = highlightsFor(
      [photo("a", "u-b", "B", 1000), photo("b", "u-a", "A", 1000)],
      null,
    );
    expect(fullTie.map((highlight) => highlight.key)).toEqual(["u-a", "u-b"]); // uid asc
  });

  it("nome do grupo = o do doc mais recente (nome congelado por upload)", () => {
    const renamed = highlightsFor(
      [photo("old", "u-x", "Nome Antigo", 1000), photo("new", "u-x", "Nome Novo", 9000)],
      null,
    );
    expect(renamed[0]).toMatchObject({ label: "Nome Novo", photoCount: 2 });
  });

  it("'Meu rolo' conta as próprias fotos; o próprio círculo não se duplica", () => {
    const highlights = highlightsFor(photos, "u-meu", "Eu Mesmo");
    const me = highlights.find((highlight) => highlight.key === MY_ROLL_KEY);
    expect(me?.photoCount).toBe(1);
    // Sem círculo "Eu Mesmo" separado — só "Meu rolo" cobre minhas fotos.
    expect(highlights.filter((highlight) => highlight.uid === "u-meu")).toEqual([me]);
  });

  it("para outro convidado, meu círculo de fotógrafo aparece normalmente", () => {
    const theirs = highlightsFor(photos, "u-outro", "Outra Pessoa");
    expect(theirs.map((highlight) => highlight.key)).toEqual([
      MY_ROLL_KEY,
      "u-marcia",
      "u-meu",
      "u-joao",
    ]);
  });
});

describe("photosByAuthor / uidForHighlightKey — o filtro do álbum", () => {
  // fixture na ordem real do feed (novas primeiro — readyPhotosForGrid)
  const photos = [
    photo("p3", "u-a", "A", 3000),
    photo("p2", "u-b", "B", 2000),
    photo("p1", "u-a", "A", 1000),
  ];

  it("uid null → todas as fotos (sem filtro)", () => {
    expect(photosByAuthor(photos, null)).toHaveLength(3);
  });

  it("filtra pelo uid do fotógrafo, mantendo a ordem do feed", () => {
    expect(photosByAuthor(photos, "u-a").map((photo) => photo.photoId)).toEqual(["p3", "p1"]);
  });

  it("chave 'me' resolve para o meu uid; chave desconhecida → null", () => {
    const highlights = highlightsFor(photos, "u-a", "A");
    expect(uidForHighlightKey(highlights, MY_ROLL_KEY)).toBe("u-a");
    expect(uidForHighlightKey(highlights, "u-b")).toBe("u-b");
    expect(uidForHighlightKey(highlights, null)).toBeNull();
    expect(uidForHighlightKey(highlights, "inexistente")).toBeNull();
  });
});
