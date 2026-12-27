export interface ZipEntryInput {
  readonly name: string;
  readonly data: Uint8Array;
}

const LFH_SIGNATURE = 0x04034b50;
const CDFH_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const ZIP_VERSION_EXTRACT = 20; // 2.0 (supports deflate)
const ZIP_VERSION_MADE_BY = 20;
const ZIP_FLAG_UTF8 = 0x0800;
const ZIP_METHOD_STORED = 0;
const ZIP_METHOD_DEFLATE = 8;
const DOS_DEFAULT_TIME = 0x0000;
const DOS_DEFAULT_DATE = 0x5d81; // 2026-12-01 (stable deterministic header)

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function tryDeflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (data.byteLength < 64) {
    return null;
  }
  if (typeof CompressionStream === 'undefined') {
    return null;
  }
  try {
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    await writer.write(copy);
    await writer.close();

    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalLen = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
    if (totalLen >= data.byteLength) {
      return null;
    }
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

function concatUint8Arrays(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/**
 * Builds a standards-compliant PKZIP archive (UTF-8 filenames, CRC-32,
 * deflate-raw via Web CompressionStream with STORE fallback).
 * Zero external dependencies — runs identically on Cloudflare Workers and Node.
 */
export async function buildZipArchive(entries: readonly ZipEntryInput[]): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const checksum = crc32(entry.data);
    const deflated = await tryDeflateRaw(entry.data);
    const method = deflated ? ZIP_METHOD_DEFLATE : ZIP_METHOD_STORED;
    const payload = deflated ?? entry.data;

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, LFH_SIGNATURE, true);
    lfhView.setUint16(4, ZIP_VERSION_EXTRACT, true);
    lfhView.setUint16(6, ZIP_FLAG_UTF8, true);
    lfhView.setUint16(8, method, true);
    lfhView.setUint16(10, DOS_DEFAULT_TIME, true);
    lfhView.setUint16(12, DOS_DEFAULT_DATE, true);
    lfhView.setUint32(14, checksum, true);
    lfhView.setUint32(18, payload.byteLength, true);
    lfhView.setUint32(22, entry.data.byteLength, true);
    lfhView.setUint16(26, nameBytes.byteLength, true);
    lfhView.setUint16(28, 0, true); // extra field length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, payload);

    // Central Directory File Header (46 bytes + filename)
    const cdfh = new Uint8Array(46 + nameBytes.byteLength);
    const cdfhView = new DataView(cdfh.buffer);
    cdfhView.setUint32(0, CDFH_SIGNATURE, true);
    cdfhView.setUint16(4, ZIP_VERSION_MADE_BY, true);
    cdfhView.setUint16(6, ZIP_VERSION_EXTRACT, true);
    cdfhView.setUint16(8, ZIP_FLAG_UTF8, true);
    cdfhView.setUint16(10, method, true);
    cdfhView.setUint16(12, DOS_DEFAULT_TIME, true);
    cdfhView.setUint16(14, DOS_DEFAULT_DATE, true);
    cdfhView.setUint32(16, checksum, true);
    cdfhView.setUint32(20, payload.byteLength, true);
    cdfhView.setUint32(24, entry.data.byteLength, true);
    cdfhView.setUint16(28, nameBytes.byteLength, true);
    cdfhView.setUint16(30, 0, true); // extra length
    cdfhView.setUint16(32, 0, true); // comment length
    cdfhView.setUint16(34, 0, true); // disk number start
    cdfhView.setUint16(36, 0, true); // internal attrs
    cdfhView.setUint32(38, 0, true); // external attrs
    cdfhView.setUint32(42, localOffset, true);
    cdfh.set(nameBytes, 46);

    centralParts.push(cdfh);
    localOffset += lfh.byteLength + payload.byteLength;
  }

  const centralDirectory = concatUint8Arrays(centralParts);

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, EOCD_SIGNATURE, true);
  eocdView.setUint16(4, 0, true); // disk number
  eocdView.setUint16(6, 0, true); // cd start disk
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralDirectory.byteLength, true);
  eocdView.setUint32(16, localOffset, true);
  eocdView.setUint16(20, 0, true); // comment length

  return concatUint8Arrays([...localParts, centralDirectory, eocd]);
}
