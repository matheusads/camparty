// heic-decode não ships types próprios — declaração mínima da API que usamos.
// Retorna RGBA cru (width × height × 4) — ver pipeline.ts#decodeHeic.
declare module "heic-decode" {
  export interface DecodeOptions {
    buffer: Buffer | Uint8Array;
  }
  export interface DecodedImage {
    width: number;
    height: number;
    /** View sobre a memória do WASM — copiar antes de reter. */
    data: Uint8Array;
  }
  /**
   * Modo `all`: dimensões do image handle — lidas do header (ispe), sem
   * decodificar pixels (a alocação width×height×4 só acontece em decode()).
   * É o que permite checar o cap de pixels ANTES de alocar (anti decode-bomb).
   */
  export interface HeicImage {
    width: number;
    height: number;
    decode(): Promise<DecodedImage>;
  }
  /** Lista de imagens com o dispose dos handles do WASM (chamar sempre). */
  export interface HeicImageList extends Array<HeicImage> {
    dispose(): void;
  }
  /**
   * `module.exports` do heic-decode: a função `one` com `all` anexado
   * (module.exports.all = all) — por isso o default carrega `.all`.
   */
  export interface HeicDecode {
    (options: DecodeOptions): Promise<DecodedImage>;
    all: (options: DecodeOptions) => Promise<HeicImageList>;
  }
  const decode: HeicDecode;
  export default decode;
  export const all: (options: DecodeOptions) => Promise<HeicImageList>;
}
