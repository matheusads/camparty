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
  const decode: (options: DecodeOptions) => Promise<DecodedImage>;
  export default decode;
}
