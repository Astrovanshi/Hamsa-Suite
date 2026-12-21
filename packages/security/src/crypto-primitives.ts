/**
 * HAMSA-Suite — Pure TypeScript RFC 7693 BLAKE2b & FIPS 202 SHA3-512 / HMAC-SHA3-512
 *
 * Why this exists (Phase 0 Technical Finding):
 * 1. Electron embeds Chromium's BoringSSL, which omits `blake2b512` and `sha3-512` from `node:crypto`.
 * 2. Python's `hashlib.blake2b(raw, digest_size=16, person=b"HAMSA-HW-ID")` and
 *    `hashlib.blake2b(..., key=secret[:32], digest_size=32)` in `src/hamsa/security/licensing.py`
 *    use custom `digest_size`, `key`, and 16-byte `person` parameters in the BLAKE2b parameter block
 *    that Node's OpenSSL `createHash('blake2b512')` does not expose.
 *
 * This pure TypeScript implementation provides 100% bit-for-bit parity with Python's `hashlib.blake2b`
 * and `hmac.new(..., hashlib.sha3_512)` across both Node.js (OpenSSL) and Electron (BoringSSL).
 */

const BLAKE2B_IV: readonly bigint[] = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n,
];

const BLAKE2B_SIGMA: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
];

const MASK64 = 0xffffffffffffffffn;

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

function readU64LE(buf: Uint8Array, offset: number): bigint {
  let res = 0n;
  for (let i = 7; i >= 0; i--) {
    res = (res << 8n) | BigInt(buf[offset + i] ?? 0);
  }
  return res;
}

function writeU64LE(val: bigint, out: Uint8Array, offset: number): void {
  let v = val & MASK64;
  for (let i = 0; i < 8; i++) {
    out[offset + i] = Number(v & 0xffn);
    v >>= 8n;
  }
}

export interface Blake2bOptions {
  readonly digestSize?: number; // 1..64, default 64
  readonly key?: Uint8Array; // 0..64 bytes
  readonly person?: Uint8Array; // up to 16 bytes
}

/**
 * RFC 7693 BLAKE2b hash with full support for `digestSize`, `key`, and `person` personalization.
 * Matches Python `hashlib.blake2b(data, digest_size=..., key=..., person=...)` bit-for-bit.
 */
export function blake2b(input: Uint8Array, options: Blake2bOptions = {}): Buffer {
  const digestSize = options.digestSize ?? 64;
  if (digestSize < 1 || digestSize > 64) {
    throw new RangeError('blake2b digestSize must be between 1 and 64');
  }
  const key = options.key ?? new Uint8Array(0);
  if (key.length > 64) {
    throw new RangeError('blake2b key length must be at most 64 bytes');
  }
  const person = options.person ?? new Uint8Array(0);
  if (person.length > 16) {
    throw new RangeError('blake2b person length must be at most 16 bytes');
  }

  // Construct 64-byte parameter block
  const paramBytes = new Uint8Array(64);
  paramBytes[0] = digestSize;
  paramBytes[1] = key.length;
  paramBytes[2] = 1; // fanout = 1
  paramBytes[3] = 1; // depth = 1
  paramBytes.set(person, 48); // bytes 48..63: 16-byte personalization

  const h = new Array<bigint>(8);
  for (let i = 0; i < 8; i++) {
    h[i] = BLAKE2B_IV[i]! ^ readU64LE(paramBytes, i * 8);
  }

  // Assemble blocks: if keyed, first 128-byte block is key padded with zeros
  let data: Uint8Array;
  if (key.length > 0) {
    const paddedKey = new Uint8Array(128);
    paddedKey.set(key, 0);
    data = new Uint8Array(128 + input.length);
    data.set(paddedKey, 0);
    data.set(input, 128);
  } else {
    data = input;
  }

  const m = new Array<bigint>(16);
  const v = new Array<bigint>(16);

  const compress = (block: Uint8Array, t0: bigint, isLast: boolean): void => {
    for (let i = 0; i < 16; i++) {
      m[i] = readU64LE(block, i * 8);
    }
    for (let i = 0; i < 8; i++) {
      v[i] = h[i]!;
      v[i + 8] = BLAKE2B_IV[i]!;
    }
    v[12] = v[12]! ^ (t0 & MASK64);
    v[13] = v[13]! ^ (t0 >> 64n);
    if (isLast) {
      v[14] = v[14]! ^ MASK64;
    }

    const G = (a: number, b: number, c: number, d: number, x: bigint, y: bigint): void => {
      v[a] = (v[a]! + v[b]! + x) & MASK64;
      v[d] = rotr64(v[d]! ^ v[a]!, 32n);
      v[c] = (v[c]! + v[d]!) & MASK64;
      v[b] = rotr64(v[b]! ^ v[c]!, 24n);
      v[a] = (v[a]! + v[b]! + y) & MASK64;
      v[d] = rotr64(v[d]! ^ v[a]!, 16n);
      v[c] = (v[c]! + v[d]!) & MASK64;
      v[b] = rotr64(v[b]! ^ v[c]!, 63n);
    };

    for (let r = 0; r < 12; r++) {
      const s = BLAKE2B_SIGMA[r]!;
      G(0, 4, 8, 12, m[s[0]!]!, m[s[1]!]!);
      G(1, 5, 9, 13, m[s[2]!]!, m[s[3]!]!);
      G(2, 6, 10, 14, m[s[4]!]!, m[s[5]!]!);
      G(3, 7, 11, 15, m[s[6]!]!, m[s[7]!]!);
      G(0, 5, 10, 15, m[s[8]!]!, m[s[9]!]!);
      G(1, 6, 11, 12, m[s[10]!]!, m[s[11]!]!);
      G(2, 7, 8, 13, m[s[12]!]!, m[s[13]!]!);
      G(3, 4, 9, 14, m[s[14]!]!, m[s[15]!]!);
    }

    for (let i = 0; i < 8; i++) {
      h[i] = h[i]! ^ v[i]! ^ v[i + 8]!;
    }
  };

  let offset = 0;
  let totalBytes = 0n;

  if (data.length === 0) {
    compress(new Uint8Array(128), 0n, true);
  } else {
    while (data.length - offset > 128) {
      totalBytes += 128n;
      compress(data.subarray(offset, offset + 128), totalBytes, false);
      offset += 128;
    }
    const remaining = data.length - offset;
    totalBytes += BigInt(remaining);
    const lastBlock = new Uint8Array(128);
    lastBlock.set(data.subarray(offset), 0);
    compress(lastBlock, totalBytes, true);
  }

  const fullOut = new Uint8Array(64);
  for (let i = 0; i < 8; i++) {
    writeU64LE(h[i]!, fullOut, i * 8);
  }
  return Buffer.from(fullOut.subarray(0, digestSize));
}

// ============================================================================
// FIPS 202 SHA3-512 & RFC 2104 HMAC-SHA3-512 (Rate = 72 bytes, Capacity = 128 bytes)
// ============================================================================

const KECCAK_RC: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

const KECCAK_ROTC: readonly number[] = [
  1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
];

const KECCAK_PILN: readonly number[] = [
  10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
];

function rotl64(x: bigint, n: bigint): bigint {
  if (n === 0n) return x & MASK64;
  return ((x << n) | (x >> (64n - n))) & MASK64;
}

function keccakF1600(state: bigint[]): void {
  const bc = new Array<bigint>(5);
  for (let round = 0; round < 24; round++) {
    // Theta
    for (let i = 0; i < 5; i++) {
      bc[i] =
        state[i]! ^
        state[i + 5]! ^
        state[i + 10]! ^
        state[i + 15]! ^
        state[i + 20]!;
    }
    for (let i = 0; i < 5; i++) {
      const t = bc[(i + 4) % 5]! ^ rotl64(bc[(i + 1) % 5]!, 1n);
      for (let j = 0; j < 25; j += 5) {
        state[j + i] = (state[j + i]! ^ t) & MASK64;
      }
    }
    // Rho & Pi
    let t = state[1]!;
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i]!;
      bc[0] = state[j]!;
      state[j] = rotl64(t, BigInt(KECCAK_ROTC[i]!));
      t = bc[0]!;
    }
    // Chi
    for (let j = 0; j < 25; j += 5) {
      for (let i = 0; i < 5; i++) {
        bc[i] = state[j + i]!;
      }
      for (let i = 0; i < 5; i++) {
        state[j + i] =
          (state[j + i]! ^ (~bc[(i + 1) % 5]! & bc[(i + 2) % 5]!)) & MASK64;
      }
    }
    // Iota
    state[0] = (state[0]! ^ KECCAK_RC[round]!) & MASK64;
  }
}

/**
 * FIPS 202 SHA3-512 (rate = 72 bytes, domain suffix = 0x06, output = 64 bytes).
 */
export function sha3_512(input: Uint8Array): Buffer {
  const rateBytes = 72;
  const state = new Array<bigint>(25).fill(0n);
  const block = new Uint8Array(rateBytes);

  let offset = 0;
  while (input.length - offset >= rateBytes) {
    for (let i = 0; i < rateBytes / 8; i++) {
      state[i] = state[i]! ^ readU64LE(input, offset + i * 8);
    }
    keccakF1600(state);
    offset += rateBytes;
  }

  const rem = input.length - offset;
  block.fill(0);
  block.set(input.subarray(offset), 0);
  block[rem] = 0x06; // SHA-3 domain separation bit
  block[rateBytes - 1] = block[rateBytes - 1]! | 0x80;

  for (let i = 0; i < rateBytes / 8; i++) {
    state[i] = state[i]! ^ readU64LE(block, i * 8);
  }
  keccakF1600(state);

  const out = new Uint8Array(64);
  for (let i = 0; i < 8; i++) {
    writeU64LE(state[i]!, out, i * 8);
  }
  return Buffer.from(out);
}

/**
 * HMAC-SHA3-512 (block size = 72 bytes per FIPS 202 / NIST SP 800-107).
 * Matches Python `hmac.new(key, msg, hashlib.sha3_512).digest()` bit-for-bit.
 */
export function hmacSha3_512(key: Uint8Array, message: Uint8Array): Buffer {
  const blockSize = 72; // hashlib.sha3_512().block_size == 72
  const normalizedKey = new Uint8Array(blockSize);
  if (key.length > blockSize) {
    normalizedKey.set(sha3_512(key), 0);
  } else {
    normalizedKey.set(key, 0);
  }

  const ipad = new Uint8Array(blockSize + message.length);
  const opad = new Uint8Array(blockSize + 64);
  for (let i = 0; i < blockSize; i++) {
    ipad[i] = normalizedKey[i]! ^ 0x36;
    opad[i] = normalizedKey[i]! ^ 0x5c;
  }
  ipad.set(message, blockSize);

  const innerDigest = sha3_512(ipad);
  opad.set(innerDigest, blockSize);
  return sha3_512(opad);
}
