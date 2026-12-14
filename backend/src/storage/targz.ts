// Pure Web Standards POSIX ustar + gzip (.tar.gz) builder
// Compatible with both Cloudflare Workers and Node.js 24

const encoder = new TextEncoder();

export interface TarEntryInput {
  name: string;
  content: Uint8Array;
  mtimeSeconds?: number;
}

function writeAscii(buf: Uint8Array, offset: number, str: string, maxLen: number): void {
  const bytes = encoder.encode(str);
  const len = Math.min(bytes.length, maxLen);
  buf.set(bytes.subarray(0, len), offset);
}

function writeOctal(buf: Uint8Array, offset: number, value: number, width: number): void {
  const octal = value.toString(8).padStart(width - 1, '0');
  writeAscii(buf, offset, octal, width - 1);
  buf[offset + width - 1] = 0;
}

function splitTarPath(fullPath: string): { prefix: string; name: string } {
  const clean = fullPath.replace(/^\/+/, '');
  if (encoder.encode(clean).length <= 100) {
    return { prefix: '', name: clean };
  }
  const idx = clean.lastIndexOf('/');
  if (idx > 0) {
    const prefix = clean.slice(0, idx);
    const name = clean.slice(idx + 1);
    if (encoder.encode(prefix).length <= 155 && encoder.encode(name).length <= 100) {
      return { prefix, name };
    }
  }
  throw new Error(`Path too long for POSIX ustar archive: ${fullPath}`);
}

export function createTarBytes(entries: TarEntryInput[]): Uint8Array {
  const blocks: Uint8Array[] = [];
  const defaultMtime = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    const header = new Uint8Array(512);
    const { prefix, name } = splitTarPath(entry.name);

    writeAscii(header, 0, name, 100);
    writeOctal(header, 100, 0o644, 8);
    writeOctal(header, 108, 0, 8);
    writeOctal(header, 116, 0, 8);
    writeOctal(header, 124, entry.content.byteLength, 12);
    writeOctal(header, 136, entry.mtimeSeconds ?? defaultMtime, 12);

    // Checksum field filled with ASCII spaces prior to sum
    header.fill(0x20, 148, 156);

    // Typeflag '0' = regular file
    header[156] = 0x30;

    // POSIX ustar magic & version
    writeAscii(header, 257, 'ustar\0', 6);
    writeAscii(header, 263, '00', 2);
    writeAscii(header, 265, 'skillhub', 32);
    writeAscii(header, 297, 'skillhub', 32);
    if (prefix) {
      writeAscii(header, 345, prefix, 155);
    }

    let checksum = 0;
    for (let i = 0; i < 512; i++) {
      checksum += header[i]!;
    }
    const chkOctal = checksum.toString(8).padStart(6, '0');
    writeAscii(header, 148, chkOctal, 6);
    header[154] = 0;
    header[155] = 0x20;

    blocks.push(header);
    blocks.push(entry.content);

    const remainder = entry.content.byteLength % 512;
    if (remainder !== 0) {
      blocks.push(new Uint8Array(512 - remainder));
    }
  }

  // Two 512-byte zero blocks mark end-of-archive
  blocks.push(new Uint8Array(1024));

  const totalLen = blocks.reduce((sum, b) => sum + b.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const b of blocks) {
    out.set(b, cursor);
    cursor += b.byteLength;
  }
  return out;
}

export async function createTarGz(entries: TarEntryInput[]): Promise<Uint8Array> {
  const tarBytes = createTarBytes(entries);
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(tarBytes.byteLength);
  copy.set(tarBytes);
  void writer.write(copy).then(() => writer.close());
  const compressed = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(compressed);
}
