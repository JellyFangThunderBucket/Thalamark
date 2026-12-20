"use strict";

globalThis.VaultCrypto = (() => {
  const version = 1;
  const fileLimit = 25 * 1024 * 1024;
  const iterations = 600_000;
  const saltBytes = 16;
  const keyBytes = 32;
  const ivBytes = 12;
  const tagBytes = 16;
  const metadataLimit = 32 * 1024;
  const transferMagic = Uint8Array.of(0x50, 0x4c, 0x4d, 0x58, 1); // PLMX, envelope version 1.
  const transferHeaderSize = transferMagic.length + saltBytes;
  const transferLimit = fileLimit + metadataLimit + 4 + transferHeaderSize + ivBytes + tagBytes;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", {fatal: true});

  function bytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    throw new Error("The encrypted Archive data is invalid.");
  }

  function join(first, second) {
    const combined = new Uint8Array(first.length + second.length);
    combined.set(first);
    combined.set(second, first.length);
    return combined;
  }

  function random(length) { return crypto.getRandomValues(new Uint8Array(length)); }

  function validPassphrase(value) {
    if (typeof value !== "string" || value.length > 1024 || Array.from(value).length < 16) return false;
    const encoded = encoder.encode(value);
    try { return encoded.length <= 1024; }
    finally { encoded.fill(0); }
  }

  async function derive(passphrase, salt) {
    if (typeof passphrase !== "string" || passphrase.length === 0 || passphrase.length > 1024) {
      throw new Error("Enter the passphrase (up to 1,024 UTF-8 bytes).");
    }
    const input = encoder.encode(passphrase);
    passphrase = "";
    try {
      if (input.length > 1024) throw new Error("Enter the passphrase (up to 1,024 UTF-8 bytes).");
      const material = await crypto.subtle.importKey("raw", input, "PBKDF2", false, ["deriveKey"]);
      return await crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations},
        material, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
    } finally {
      input.fill(0);
    }
  }

  function newFileWrappingKey() {
    return crypto.subtle.generateKey({name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
  }

  function importFileKey(raw) {
    if (raw.length !== keyBytes) throw new Error("The Archive file key is invalid.");
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  async function seal(key, plaintext, aad) {
    const iv = random(ivBytes);
    const encrypted = await crypto.subtle.encrypt(
      {name: "AES-GCM", iv, additionalData: aad, tagLength: 128}, key, plaintext);
    return join(iv, new Uint8Array(encrypted));
  }

  async function unseal(key, ciphertext, aad) {
    const sealed = bytes(ciphertext);
    if (sealed.length < ivBytes + tagBytes) throw new Error("The encrypted data is incomplete.");
    return new Uint8Array(await crypto.subtle.decrypt(
      {name: "AES-GCM", iv: sealed.subarray(0, ivBytes), additionalData: aad, tagLength: 128},
      key, sealed.subarray(ivBytes)));
  }

  function aad(kind, id) { return encoder.encode("Palimpsest web Archive v1/" + kind + "/" + id); }

  function equalBytes(a, b) {
    const left = bytes(a);
    const right = bytes(b);
    return left.length === right.length && left.every((byte, index) => byte === right[index]);
  }

  function validID(value) {
    return typeof value === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(value);
  }

  function safeMIME(value) {
    return typeof value === "string" && /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(value) &&
      value.length <= 127 ? value.toLowerCase() : "application/octet-stream";
  }

  function validMetadata(item) {
    return item && validID(item.id) && typeof item.name === "string" && item.name.length > 0 &&
      item.name.length <= 4096 && safeMIME(item.mime) === item.mime && Number.isSafeInteger(item.size) &&
      item.size >= 0 && item.size <= fileLimit && typeof item.importedAt === "string" &&
      item.importedAt.length <= 40 && Number.isFinite(Date.parse(item.importedAt)) &&
      (item.nativeID === undefined || validID(item.nativeID)) &&
      (item.nativeType === undefined || (typeof item.nativeType === "string" && item.nativeType.length <= 512));
  }

  async function openTransfer(value, passphrase) {
    const envelope = bytes(value);
    if (envelope.length > transferLimit || envelope.length < transferHeaderSize + ivBytes + tagBytes + 4 ||
        !equalBytes(envelope.subarray(0, transferMagic.length), transferMagic)) {
      throw new Error("This is not a supported native Archive transfer.");
    }
    const header = envelope.subarray(0, transferHeaderSize);
    const key = await derive(passphrase, header.subarray(transferMagic.length));
    let plaintext;
    try {
      plaintext = await unseal(key, envelope.subarray(transferHeaderSize), header);
      const length = new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength).getUint32(0);
      if (!length || length > metadataLimit || length + 4 > plaintext.length) throw new Error();
      const metadata = JSON.parse(decoder.decode(plaintext.subarray(4, length + 4)));
      const record = {
        id: metadata.id, name: metadata.name, mime: safeMIME(metadata.mime),
        size: metadata.size, importedAt: metadata.importedAt, nativeID: metadata.id, nativeType: metadata.nativeType
      };
      const contents = plaintext.subarray(length + 4);
      if (!validMetadata(record) || record.size !== contents.length) throw new Error();
      return {record, contents};
    } catch {
      plaintext?.fill(0);
      throw new Error("The transfer could not be authenticated. Check the transfer passphrase and file.");
    }
  }

  return {version, fileLimit, saltBytes, keyBytes, transferLimit, ivBytes, tagBytes, validPassphrase, derive, seal, unseal,
    newFileWrappingKey, importFileKey,
    aad, random, bytes, equalBytes, validID, validMetadata, safeMIME, openTransfer, encoder, decoder};
})();

if (typeof module !== "undefined") module.exports = globalThis.VaultCrypto;
