import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type TokenKind = "access" | "refresh";

export const TOKEN_CIPHER_VERSION = 0x01;
export const TOKEN_CIPHER_KEY_LENGTH = 32;
export const TOKEN_CIPHER_NONCE_LENGTH = 12;
export const TOKEN_CIPHER_TAG_LENGTH = 16;
export const TOKEN_CIPHER_HEADER_LENGTH = 1 + TOKEN_CIPHER_NONCE_LENGTH;
export const TOKEN_CIPHER_MIN_LENGTH = TOKEN_CIPHER_HEADER_LENGTH + TOKEN_CIPHER_TAG_LENGTH;

export interface TokenCipher {
  encrypt(sessionId: string, kind: TokenKind, plaintext: string): Buffer;
  decrypt(sessionId: string, kind: TokenKind, sealed: Buffer): string | null;
}

function buildAad(version: number, sessionId: string, kind: TokenKind): Buffer {
  // Gắn phiên bản, id phiên và loại token vào AAD để không tráo bản mã giữa hai dòng hoặc hai cột.
  return Buffer.from(`v${version}\0${sessionId}\0${kind}`, "utf8");
}

export function createTokenCipher(key: Buffer): TokenCipher {
  if (!Buffer.isBuffer(key) || key.length !== TOKEN_CIPHER_KEY_LENGTH) {
    throw new Error(`Khóa mã hóa phiên BFF phải đúng ${TOKEN_CIPHER_KEY_LENGTH} byte.`);
  }
  const keyCopy = Buffer.from(key);

  return {
    encrypt(sessionId: string, kind: TokenKind, plaintext: string): Buffer {
      const nonce = randomBytes(TOKEN_CIPHER_NONCE_LENGTH);
      const cipher = createCipheriv("aes-256-gcm", keyCopy, nonce, {
        authTagLength: TOKEN_CIPHER_TAG_LENGTH,
      });
      cipher.setAAD(buildAad(TOKEN_CIPHER_VERSION, sessionId, kind));

      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([Buffer.from([TOKEN_CIPHER_VERSION]), nonce, ciphertext, tag]);
    },

    decrypt(sessionId: string, kind: TokenKind, sealed: Buffer): string | null {
      if (
        !Buffer.isBuffer(sealed) ||
        sealed.length < TOKEN_CIPHER_MIN_LENGTH ||
        sealed[0] !== TOKEN_CIPHER_VERSION
      ) {
        return null;
      }

      const nonce = sealed.subarray(1, TOKEN_CIPHER_HEADER_LENGTH);
      const ciphertextEnd = sealed.length - TOKEN_CIPHER_TAG_LENGTH;
      const ciphertext = sealed.subarray(TOKEN_CIPHER_HEADER_LENGTH, ciphertextEnd);
      const tag = sealed.subarray(ciphertextEnd);

      try {
        const decipher = createDecipheriv("aes-256-gcm", keyCopy, nonce, {
          authTagLength: TOKEN_CIPHER_TAG_LENGTH,
        });
        decipher.setAAD(buildAad(sealed[0], sessionId, kind));
        decipher.setAuthTag(tag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        return plaintext.toString("utf8");
      } catch {
        return null;
      }
    },
  };
}
