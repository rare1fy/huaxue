// Minimal zero-dependency RFC 1951 raw DEFLATE (inflate) decompressor + WeChat-safe Base64 decoder.
// Works synchronously in both modern browsers and WeChat Mini-Game runtimes without DecompressionStream or WASM.

const B64_LOOKUP = (() => {
  const tbl = new Uint8Array(128);
  tbl.fill(255);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) tbl[chars.charCodeAt(i)] = i;
  return tbl;
})();

/** Decodes standard Base64 ASCII into a Uint8Array (works cleanly in browsers, Node & WeChat Mini-Game). */
export function decodeBase64(b64: string): Uint8Array {
  let len = b64.length;
  while (len > 0 && b64.charCodeAt(len - 1) === 61) len--; // strip '='
  const outLen = (len * 3) >> 2;
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const a = B64_LOOKUP[b64.charCodeAt(i)];
    const b = i + 1 < len ? B64_LOOKUP[b64.charCodeAt(i + 1)] : 0;
    const c = i + 2 < len ? B64_LOOKUP[b64.charCodeAt(i + 2)] : 0;
    const d = i + 3 < len ? B64_LOOKUP[b64.charCodeAt(i + 3)] : 0;
    const trip = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < outLen) out[p++] = (trip >> 16) & 255;
    if (p < outLen) out[p++] = (trip >> 8) & 255;
    if (p < outLen) out[p++] = trip & 255;
  }
  return out;
}

interface HuffTable {
  counts: Int32Array;
  symbols: Int32Array;
  maxBits: number;
}

function buildHuff(lengths: Uint8Array, offset: number, count: number): HuffTable {
  const counts = new Int32Array(16);
  let maxBits = 0;
  for (let i = 0; i < count; i++) {
    const l = lengths[offset + i];
    if (l > 0) {
      counts[l]++;
      if (l > maxBits) maxBits = l;
    }
  }
  const offs = new Int32Array(16);
  let sum = 0;
  for (let b = 1; b <= 15; b++) {
    offs[b] = sum;
    sum += counts[b];
  }
  const symbols = new Int32Array(sum);
  for (let i = 0; i < count; i++) {
    const l = lengths[offset + i];
    if (l > 0) symbols[offs[l]++] = i;
  }
  return { counts, symbols, maxBits };
}

const FIXED_LIT = (() => {
  const l = new Uint8Array(288);
  for (let i = 0; i <= 143; i++) l[i] = 8;
  for (let i = 144; i <= 255; i++) l[i] = 9;
  for (let i = 256; i <= 279; i++) l[i] = 7;
  for (let i = 280; i <= 287; i++) l[i] = 8;
  return buildHuff(l, 0, 288);
})();

const FIXED_DIST = (() => {
  const d = new Uint8Array(32);
  d.fill(5);
  return buildHuff(d, 0, 32);
})();

const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);
const CL_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
]);

/** Decompresses a raw RFC 1951 DEFLATE stream into a Uint8Array. */
export function inflateRaw(src: Uint8Array, initialCapacity = 32768): Uint8Array {
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  let out = new Uint8Array(Math.max(1024, initialCapacity));
  let outPos = 0;

  const ensure = (need: number) => {
    if (outPos + need <= out.length) return;
    let nextLen = out.length * 2;
    while (nextLen < outPos + need) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(out.subarray(0, outPos));
    out = next;
  };

  const readBits = (n: number): number => {
    while (bitCount < n) {
      bitBuf |= (src[bytePos++] ?? 0) << bitCount;
      bitCount += 8;
    }
    const val = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return val;
  };

  const decodeSym = (tbl: HuffTable): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= tbl.maxBits; len++) {
      code |= readBits(1);
      const cnt = tbl.counts[len];
      if (code - cnt < first) {
        return tbl.symbols[index + (code - first)];
      }
      index += cnt;
      first = (first + cnt) << 1;
      code <<= 1;
    }
    throw new Error('inflateRaw: invalid Huffman code');
  };

  let isFinal = 0;
  while (!isFinal) {
    isFinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      // Uncompressed stored block
      bitBuf = 0;
      bitCount = 0;
      const len = src[bytePos] | (src[bytePos + 1] << 8);
      bytePos += 4; // skip len & nlen
      ensure(len);
      out.set(src.subarray(bytePos, bytePos + len), outPos);
      bytePos += len;
      outPos += len;
    } else if (btype === 1 || btype === 2) {
      let litTbl: HuffTable;
      let distTbl: HuffTable;
      if (btype === 1) {
        litTbl = FIXED_LIT;
        distTbl = FIXED_DIST;
      } else {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clLens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = readBits(3);
        const clTbl = buildHuff(clLens, 0, 19);
        const allLens = new Uint8Array(hlit + hdist);
        let k = 0;
        while (k < hlit + hdist) {
          const sym = decodeSym(clTbl);
          if (sym < 16) {
            allLens[k++] = sym;
          } else if (sym === 16) {
            const rep = readBits(2) + 3;
            const prev = k > 0 ? allLens[k - 1] : 0;
            for (let r = 0; r < rep; r++) allLens[k++] = prev;
          } else if (sym === 17) {
            const rep = readBits(3) + 3;
            k += rep;
          } else {
            const rep = readBits(7) + 11;
            k += rep;
          }
        }
        litTbl = buildHuff(allLens, 0, hlit);
        distTbl = buildHuff(allLens, hlit, hdist);
      }

      for (;;) {
        const sym = decodeSym(litTbl);
        if (sym < 256) {
          ensure(1);
          out[outPos++] = sym;
        } else if (sym === 256) {
          break;
        } else {
          const li = sym - 257;
          const length = LEN_BASE[li] + readBits(LEN_EXTRA[li]);
          const di = decodeSym(distTbl);
          const dist = DIST_BASE[di] + readBits(DIST_EXTRA[di]);
          ensure(length);
          let srcIdx = outPos - dist;
          for (let r = 0; r < length; r++) {
            out[outPos++] = out[srcIdx++];
          }
        }
      }
    } else {
      throw new Error(`inflateRaw: invalid block type ${btype}`);
    }
  }

  return out.subarray(0, outPos);
}
