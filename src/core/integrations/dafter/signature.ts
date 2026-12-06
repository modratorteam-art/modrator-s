const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Signs the exact raw JSON text without parsing or reserializing it. */
export async function createDafterSignature(payloadRaw: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(payloadRaw));
  return `sha256=${toHex(new Uint8Array(signature))}`;
}

/** Verifies the exact raw request body. Invalid or missing signatures are rejected. */
export async function verifyDafterSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string,
): Promise<boolean> {
  if (!signatureHeader || !/^sha256=[0-9a-f]{64}$/.test(signatureHeader)) return false;

  try {
    const key = await importHmacKey(secret);
    const signatureBytes = fromHex(signatureHeader.slice("sha256=".length));
    const signatureBuffer = new ArrayBuffer(signatureBytes.byteLength);
    new Uint8Array(signatureBuffer).set(signatureBytes);
    return await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      signatureBuffer,
      encoder.encode(rawBody),
    );
  } catch {
    return false;
  }
}
