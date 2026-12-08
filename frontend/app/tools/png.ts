import { inflateSync } from 'node:zlib';

/** Uma imagem PNG decodificada: `data` traz 4 bytes (R, G, B, A) por pixel, linha após linha. */
export interface Png {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

const SIGNATURE = '89504e470d0a1a0a';
const RGBA_8_BITS = { colorType: 6, bitDepth: 8 };

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const dLeft = Math.abs(estimate - left);
  const dUp = Math.abs(estimate - up);
  const dUpLeft = Math.abs(estimate - upLeft);
  if (dLeft <= dUp && dLeft <= dUpLeft) {
    return left;
  }
  return dUp <= dUpLeft ? up : upLeft;
}

/**
 * Decodifica um PNG RGBA de 8 bits sem entrelaçamento, o que o Pillow grava nos sprites. Qualquer outro formato é
 * recusado em voz alta: o teste de sprites não deve passar lendo lixo. Existe para não pôr dependência só para isto.
 */
export function decodePng(file: Uint8Array): Png {
  const bytes = Buffer.from(file);
  if (bytes.subarray(0, 8).toString('hex') !== SIGNATURE) {
    throw new Error('não é um PNG');
  }
  let width = 0;
  let height = 0;
  const parts: Buffer[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [bitDepth, colorType, , , interlace] = [body[8], body[9], body[10], body[11], body[12]];
      if (
        bitDepth !== RGBA_8_BITS.bitDepth ||
        colorType !== RGBA_8_BITS.colorType ||
        interlace !== 0
      ) {
        throw new Error('só PNG RGBA de 8 bits e sem entrelaçamento');
      }
    } else if (type === 'IDAT') {
      parts.push(body);
    }
    at += 12 + length;
  }
  const stride = width * 4;
  const raw = inflateSync(Buffer.concat(parts));
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const left = x >= 4 ? (data[y * stride + x - 4] ?? 0) : 0;
      const up = y > 0 ? (data[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = x >= 4 && y > 0 ? (data[(y - 1) * stride + x - 4] ?? 0) : 0;
      const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
      if (predictor === undefined) {
        throw new Error(`filtro PNG desconhecido: ${filter}`);
      }
      data[y * stride + x] = (value + predictor) & 0xff;
    }
  }
  return { width, height, data };
}
