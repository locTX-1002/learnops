import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createTokenCipher,
  TOKEN_CIPHER_MIN_LENGTH,
  TOKEN_CIPHER_VERSION,
} from "@/server/token-cipher";

describe("token-cipher", () => {
  it("mã hóa và giải mã đúng access/refresh, mỗi lần dùng nonce 12 byte khác nhau", () => {
    const cipher = createTokenCipher(randomBytes(32));
    const sessionId = randomUUID();

    const sealed1 = cipher.encrypt(sessionId, "access", "jwt-access-sample");
    const sealed2 = cipher.encrypt(sessionId, "access", "jwt-access-sample");
    const sealedRefresh = cipher.encrypt(sessionId, "refresh", "rt_sample_token");

    expect(sealed1[0]).toBe(TOKEN_CIPHER_VERSION);
    expect(sealed1.length).toBeGreaterThanOrEqual(TOKEN_CIPHER_MIN_LENGTH);
    expect(sealed1.equals(sealed2)).toBe(false);

    expect(cipher.decrypt(sessionId, "access", sealed1)).toBe("jwt-access-sample");
    expect(cipher.decrypt(sessionId, "access", sealed2)).toBe("jwt-access-sample");
    expect(cipher.decrypt(sessionId, "refresh", sealedRefresh)).toBe("rt_sample_token");
  });

  it.each([
    [31, false],
    [32, true],
    [33, false],
  ])("mốc biên khóa mã hóa %i byte", (length, shouldPass) => {
    const key = randomBytes(length);
    if (shouldPass) {
      expect(() => createTokenCipher(key)).not.toThrow();
    } else {
      expect(() => createTokenCipher(key)).toThrow();
    }
  });

  it("sửa 1 bit ở bất kỳ vị trí nào của bản mã đều trả null", () => {
    const cipher = createTokenCipher(randomBytes(32));
    const sessionId = randomUUID();
    const sealed = cipher.encrypt(sessionId, "access", "jwt-token-bit-flip");

    for (const index of [0, 1, 12, 13, sealed.length - 1]) {
      const tampered = Buffer.from(sealed);
      tampered[index] ^= 0x01;
      expect(cipher.decrypt(sessionId, "access", tampered)).toBeNull();
    }
  });

  it("tráo access với refresh, tráo giữa hai phiên hoặc sai khóa đều trả null", () => {
    const cipher = createTokenCipher(randomBytes(32));
    const otherCipher = createTokenCipher(randomBytes(32));
    const sessionA = randomUUID();
    const sessionB = randomUUID();

    const accessA = cipher.encrypt(sessionA, "access", "access-a");
    const refreshA = cipher.encrypt(sessionA, "refresh", "refresh-a");

    expect(cipher.decrypt(sessionA, "refresh", accessA)).toBeNull();
    expect(cipher.decrypt(sessionA, "access", refreshA)).toBeNull();
    expect(cipher.decrypt(sessionB, "access", accessA)).toBeNull();
    expect(cipher.decrypt(sessionB, "refresh", refreshA)).toBeNull();
    expect(otherCipher.decrypt(sessionA, "access", accessA)).toBeNull();
  });

  it("mốc biên độ dài bản mã 0, 28 và 29 byte không ném ngoại lệ và trả null", () => {
    const cipher = createTokenCipher(randomBytes(32));
    const sessionId = randomUUID();

    expect(cipher.decrypt(sessionId, "access", Buffer.alloc(0))).toBeNull();
    const len28 = Buffer.alloc(TOKEN_CIPHER_MIN_LENGTH - 1);
    len28[0] = TOKEN_CIPHER_VERSION;
    expect(cipher.decrypt(sessionId, "access", len28)).toBeNull();

    const len29 = Buffer.alloc(TOKEN_CIPHER_MIN_LENGTH);
    len29[0] = TOKEN_CIPHER_VERSION;
    expect(cipher.decrypt(sessionId, "access", len29)).toBeNull();
  });
});
