// Pure-JS RFC 1951/1952 gunzip decoder for environments without DecompressionStream (WeChat Mini Game).

const CLEN_ORDER = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
const LEN_BASE = new Uint16Array([3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]);
const LEN_EX = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]);
const DIST_BASE = new Uint16Array([1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]);
const DIST_EX = new Uint8Array([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]);

function buildTree(lengths, numSyms) {
  let maxBits = 0;
  const counts = new Uint16Array(16);
  for (let i = 0; i < numSyms; i++) {
    const l = lengths[i];
    if (l > maxBits) maxBits = l;
    counts[l]++;
  }
  if (maxBits === 0) return { maxBits: 0, table: new Int32Array(1) };
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  let code = 0;
  for (let b = 1; b <= maxBits; b++) {
    code = (code + counts[b - 1]) << 1;
    offsets[b] = code;
  }
  const size = 1 << maxBits;
  const table = new Int32Array(size).fill(-1);
  for (let sym = 0; sym < numSyms; sym++) {
    const len = lengths[sym];
    if (!len) continue;
    const c = offsets[len]++;
    // Reverse `len` bits for LSB-first lookup
    let rev = 0;
    for (let i = 0; i < len; i++) rev = (rev << 1) | ((c >>> i) & 1);
    const step = 1 << len;
    const val = (sym << 5) | len;
    for (let idx = rev; idx < size; idx += step) table[idx] = val;
  }
  return { maxBits, table, mask: size - 1 };
}

const FIXED_LIT = (() => {
  const l = new Uint8Array(288);
  l.fill(8, 0, 144);
  l.fill(9, 144, 256);
  l.fill(7, 256, 280);
  l.fill(8, 280, 288);
  return buildTree(l, 288);
})();

const FIXED_DIST = (() => {
  const l = new Uint8Array(32).fill(5);
  return buildTree(l, 32);
})();

/** Decompress a gzip-encoded Uint8Array and return a Uint8Array. */
export function gunzip(src) {
  if (src[0] !== 0x1f || src[1] !== 0x8b || src[2] !== 8) {
    throw new Error('Invalid gzip header');
  }
  const flg = src[3];
  let p = 10;
  if (flg & 4) { const xlen = src[p] | (src[p + 1] << 8); p += 2 + xlen; }
  if (flg & 8) { while (src[p++] !== 0) {} }
  if (flg & 16) { while (src[p++] !== 0) {} }
  if (flg & 2) p += 2;

  const isize = (src[src.length - 4] | (src[src.length - 3] << 8) | (src[src.length - 2] << 16) | (src[src.length - 1] << 24)) >>> 0;
  let out = new Uint8Array(isize > 0 && isize < 128 * 1024 * 1024 ? isize : src.length * 3);
  let outLen = 0;

  let bitBuf = 0;
  let bitCnt = 0;
  const end = src.length - 8;

  const ensure = (n) => {
    while (bitCnt < n && p < end) {
      bitBuf |= src[p++] << bitCnt;
      bitCnt += 8;
    }
  };
  const readBits = (n) => {
    if (!n) return 0;
    ensure(n);
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const decodeSym = (tree) => {
    ensure(tree.maxBits);
    const entry = tree.table[bitBuf & tree.mask];
    const len = entry & 31;
    bitBuf >>>= len;
    bitCnt -= len;
    return entry >>> 5;
  };
  const grow = (need) => {
    if (outLen + need <= out.length) return;
    let next = out.length * 2;
    while (next < outLen + need) next *= 2;
    const buf = new Uint8Array(next);
    buf.set(out.subarray(0, outLen));
    out = buf;
  };

  let bfinal = 0;
  while (!bfinal) {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      bitBuf = 0; bitCnt = 0;
      const len = src[p] | (src[p + 1] << 8);
      p += 4;
      grow(len);
      out.set(src.subarray(p, p + len), outLen);
      outLen += len;
      p += len;
    } else if (btype === 1 || btype === 2) {
      let litTree = FIXED_LIT;
      let distTree = FIXED_DIST;
      if (btype === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const clens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) clens[CLEN_ORDER[i]] = readBits(3);
        const clTree = buildTree(clens, 19);
        const total = hlit + hdist;
        const lens = new Uint8Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clTree);
          if (sym < 16) {
            lens[idx++] = sym;
          } else {
            let rep = 0, val = 0;
            if (sym === 16) { rep = 3 + readBits(2); val = lens[idx - 1]; }
            else if (sym === 17) { rep = 3 + readBits(3); }
            else { rep = 11 + readBits(7); }
            while (rep--) lens[idx++] = val;
          }
        }
        litTree = buildTree(lens, hlit);
        distTree = buildTree(lens.subarray(hlit), hdist);
      }
      for (;;) {
        const sym = decodeSym(litTree);
        if (sym < 256) {
          grow(1);
          out[outLen++] = sym;
        } else if (sym === 256) {
          break;
        } else {
          const li = sym - 257;
          const length = LEN_BASE[li] + readBits(LEN_EX[li]);
          const di = decodeSym(distTree);
          const dist = DIST_BASE[di] + readBits(DIST_EX[di]);
          grow(length);
          if (dist >= length) {
            out.copyWithin(outLen, outLen - dist, outLen - dist + length);
            outLen += length;
          } else {
            for (let k = 0; k < length; k++) {
              out[outLen] = out[outLen - dist];
              outLen++;
            }
          }
        }
      }
    } else {
      throw new Error(`Invalid deflate block type: ${btype}`);
    }
  }
  return outLen === out.length ? out : out.subarray(0, outLen);
}
