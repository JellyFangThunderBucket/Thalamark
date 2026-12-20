"use strict";

globalThis.ArchiveCatalog = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const currentVersion = 2;
  const lockChoices = Object.freeze([15_000, 30_000, 60_000]);
  const defaultLock = lockChoices.at(-1);
  const folderNameLimit = 255;

  function validName(name, limit) {
    return typeof name === "string" && name.trim().length > 0 && name.length <= limit &&
      !/[\u0000-\u001f\u007f]/.test(name);
  }

  function validHeader(header) {
    return (header?.version === C.version || header?.version === currentVersion) &&
      Number.isSafeInteger(header.revision) && header.revision >= 0 &&
      C.bytes(header.salt).length === C.saltBytes && C.bytes(header.catalog).length >= C.ivBytes + C.tagBytes;
  }

  function authenticate(version, revision) {
    const kind = version === C.version ? "catalog" : "catalog-v2";
    return C.aad(kind, revision);
  }

  function empty() { return {files: [], folders: [], lockAfter: defaultLock}; }

  function decode(clear, header, ids, keyIDs) {
    const value = JSON.parse(C.decoder.decode(clear));
    const legacy = header.version === C.version;
    const {files, folders} = legacy && Array.isArray(value) ? {files: value, folders: []} : value;
    const lockAfter = legacy ? defaultLock : value.lockAfter;
    const expected = new Set(ids);
    const keys = new Set(keyIDs);
    if (!Array.isArray(files) || files.length !== expected.size || !Array.isArray(folders) ||
        !lockChoices.includes(lockAfter) || (legacy && keys.size)) throw new Error();
    const byID = new Map();
    const siblings = new Map();
    for (const folder of folders) {
      if (!folder || !C.validID(folder.id) || !validName(folder.name, folderNameLimit) ||
          (folder.parentID !== null && !C.validID(folder.parentID)) ||
          byID.has(folder.id) || expected.has(folder.id)) throw new Error();
      const names = siblings.get(folder.parentID) ?? new Set();
      if (names.has(folder.name)) throw new Error();
      names.add(folder.name);
      siblings.set(folder.parentID, names);
      byID.set(folder.id, folder);
    }
    const checked = new Set([null]);
    for (const {id} of folders) {
      const path = new Set();
      let current = id;
      while (!checked.has(current)) {
        if (!byID.has(current) || path.has(current)) throw new Error();
        path.add(current);
        current = byID.get(current).parentID;
      }
      for (const parent of path) checked.add(parent);
    }
    for (const file of files) {
      if (!C.validMetadata(file) || !expected.delete(file.id) ||
          (file.folderID != null && !byID.has(file.folderID))) throw new Error();
      if (file.wrappedKey !== undefined) {
        const key = file.wrappedKey;
        if (legacy || !keys.delete(file.id) || !Array.isArray(key) || key.length !== C.keyBytes + C.ivBytes + C.tagBytes ||
            !key.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) throw new Error();
      }
    }
    if (keys.size) throw new Error();
    return {files, folders, lockAfter};
  }

  function encode(entries, version) {
    const {files, folders, lockAfter} = entries;
    const value = version === currentVersion ? {files, folders, lockAfter} : folders.length ? {files, folders} : files;
    return C.encoder.encode(JSON.stringify(value));
  }

  function folderPath(id, folders) {
    const components = [];
    for (let folder = folders.get(id); folder; folder = folders.get(folder.parentID)) components.push(folder.name);
    return components.reverse().join(" / ");
  }

  function isWithin(id, ancestor, folders) {
    for (let folder = folders.get(id); folder; folder = folders.get(folder.parentID)) {
      if (folder.id === ancestor) return true;
    }
    return false;
  }

  return {currentVersion, defaultLock, lockChoices, folderNameLimit, validHeader, validName,
    empty, authenticate, decode, encode, folderPath, isWithin};
})();

if (typeof module !== "undefined") module.exports = globalThis.ArchiveCatalog;
