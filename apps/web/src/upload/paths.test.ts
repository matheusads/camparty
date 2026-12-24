import { describe, expect, it } from "vitest";
import {
  ACCEPT_ATTR,
  acceptFile,
  contentTypeForFile,
  extForFile,
  MAX_FILE_SIZE_BYTES,
  originalPath,
} from "./paths";

const KB = 1024;
const MB = 1024 * 1024;

describe("extForFile — ext a partir de nome/mime (HEIC incluído)", () => {
  it("ext do nome vence quando é de imagem conhecida (preserva IMG.HEIC)", () => {
    expect(extForFile("IMG_1234.HEIC", "image/heic")).toBe("heic");
    expect(extForFile("foto.jpeg", "")).toBe("jpeg"); // preserva a ext real do arquivo
    expect(extForFile("a.b.png", "application/octet-stream")).toBe("png");
  });

  it("cai pro mime quando o nome não ajuda (sem ext ou ext desconhecida)", () => {
    expect(extForFile("photo", "image/jpeg")).toBe("jpg");
    expect(extForFile("arquivo.dat", "image/webp")).toBe("webp");
    expect(extForFile("foto", "image/heif")).toBe("heif");
  });

  it("null quando nem nome nem mime identificam (rejeita no enqueue)", () => {
    expect(extForFile("arquivo.docx", "application/msword")).toBeNull();
    expect(extForFile("sem-ext", "")).toBeNull();
    expect(extForFile(".heic", "")).toBeNull(); // nome vazio antes do ponto
    expect(extForFile("foto.gif", "")).toBeNull(); // gif fora do accept
    expect(extForFile("x", "image/gif")).toBeNull(); // mime fora do accept
  });
});

describe("contentTypeForFile — rules exigem image/* no Storage", () => {
  it("passa o mime do arquivo quando já é image/*", () => {
    expect(contentTypeForFile("a.jpg", "image/jpeg")).toBe("image/jpeg");
    expect(contentTypeForFile("a.heic", "image/heic")).toBe("image/heic");
  });

  it("deriva da ext quando o browser não registra MIME (HEIC de desktop)", () => {
    expect(contentTypeForFile("IMG_1.HEIC", "")).toBe("image/heic");
    expect(contentTypeForFile("foto.png", "application/octet-stream")).toBe("image/png");
    expect(contentTypeForFile("foto.webp", "")).toBe("image/webp");
  });

  it("null quando não resolve", () => {
    expect(contentTypeForFile("sem", "")).toBeNull();
    expect(contentTypeForFile("a.zip", "application/zip")).toBeNull();
  });
});

describe("originalPath — originals/{eventId}/{uid}/{photoId}.{ext}", () => {
  it("monta o caminho do original (contrato §4)", () => {
    expect(
      originalPath({ eventId: "festa-beta-x7k2", uid: "u1", photoId: "9f0c", ext: "heic" }),
    ).toBe("originals/festa-beta-x7k2/u1/9f0c.heic");
    expect(originalPath({ eventId: "e", uid: "u", photoId: "p", ext: "jpg" })).toBe(
      "originals/e/u/p.jpg",
    );
  });
});

describe("acceptFile — espelha os guardrails das rules (tipo + < 25 MB)", () => {
  const file = (over: Partial<{ name: string; type: string; size: number }> = {}) => ({
    name: "foto.jpg",
    type: "image/jpeg",
    size: 500 * KB,
    ...over,
  });

  it("aceita jpeg normal", () => {
    expect(acceptFile(file())).toEqual({ ok: true, ext: "jpg", contentType: "image/jpeg" });
  });

  it("aceita HEIC sem mime registrado (desktop)", () => {
    expect(acceptFile(file({ name: "IMG_1.HEIC", type: "", size: 3 * MB }))).toEqual({
      ok: true,
      ext: "heic",
      contentType: "image/heic",
    });
  });

  it("rejeita formato fora do accept", () => {
    const result = acceptFile(file({ name: "clip.mp4", type: "video/mp4" }));
    expect(result.ok).toBe(false);
  });

  it("rejeita vazio e >= 25 MB (rules: size < 25 MB estritamente)", () => {
    expect(acceptFile(file({ size: 0 })).ok).toBe(false);
    expect(acceptFile(file({ size: MAX_FILE_SIZE_BYTES })).ok).toBe(false);
    expect(acceptFile(file({ size: MAX_FILE_SIZE_BYTES - 1 })).ok).toBe(true);
  });

  it("accept do input inclui HEIC/HEIF nativos (AGENTS.md §4)", () => {
    expect(ACCEPT_ATTR).toContain("image/heic");
    expect(ACCEPT_ATTR).toContain("image/heif");
    expect(ACCEPT_ATTR).toContain("image/jpeg");
  });
});
