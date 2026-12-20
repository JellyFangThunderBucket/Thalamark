"use strict";

globalThis.ArchiveVault = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const {Conflict} = globalThis.VaultDatabase ?? require("./vault-db.js");
  const T = globalThis.ArchiveCatalog ?? require("./vault-catalog.js");
  const invalid = "The encrypted Archive could not be verified. Its data has been preserved.";
  const locked = () => new Error("The Archive locked. Unlock it and try again.");

  function keepUntilLock(signal, bytes) {
    let present = true;
    const clear = () => {
      if (!present) return;
      present = false;
      bytes.fill(0);
    };
    if (signal.aborted) clear();
    else signal.addEventListener("abort", clear, {once: true});
    return () => {
      signal.removeEventListener("abort", clear);
      clear();
    };
  }

  class Vault {
    #db;
    #key;
    #header;
    #catalog = T.empty();
    #session = new AbortController();
    #lastActivity;
    #clock;
    #busy = false;

    constructor(database, clock = () => ({wall: Date.now(), steady: performance.now()})) {
      this.#db = database;
      this.#clock = clock;
    }

    get lockAfter() { return this.#catalog.lockAfter; }

    get remaining() {
      if (!this.#key) return 0;
      const now = this.#clock();
      const elapsed = Math.max(0, now.wall - this.#lastActivity.wall, now.steady - this.#lastActivity.steady);
      return Math.max(0, this.lockAfter - elapsed);
    }

    get unlocked() { return this.remaining > 0; }
    get items() {
      return this.unlocked ? this.#catalog.files.map(({wrappedKey, ...file}) => wrappedKey ? {...file, erasable: true} : file) : [];
    }
    get folders() { return this.unlocked ? this.#catalog.folders.map(folder => ({...folder})) : []; }

    async exists() {
      const {header, ids, keyIDs} = await this.#db.snapshot(this.#session.signal);
      if (header === undefined && (ids.length || keyIDs.length)) throw new Error(invalid);
      return header !== undefined;
    }

    lock() {
      this.#session.abort(locked());
      this.#session = new AbortController();
      this.#key = undefined;
      this.#header = undefined;
      this.#catalog = T.empty();
      this.#lastActivity = undefined;
    }

    touch() {
      if (!this.unlocked) {
        if (this.#key) this.lock();
        return false;
      }
      this.#lastActivity = this.#clock();
      return true;
    }

    #active(signal) {
      signal.throwIfAborted();
      if (!this.unlocked) {
        this.lock();
        throw locked();
      }
    }

    async #run(operation) {
      if (this.#busy) throw new Error("Wait for the current Archive operation to finish.");
      this.#busy = true;
      try {
        return await operation(this.#session.signal);
      } finally {
        this.#busy = false;
      }
    }

    async unlock(passphrase, initialize = false) {
      return this.#run(async signal => {
        if (this.#key) throw new Error("The Archive is already unlocked.");
        const {header, ids, keyIDs} = await this.#db.snapshot(signal);
        signal.throwIfAborted();
        let key;
        let head;
        let catalog;
        if (initialize && header === undefined && ids.length === 0 && keyIDs.length === 0) {
          if (!C.validPassphrase(passphrase)) {
            throw new Error("Use a strong passphrase of at least 16 characters and at most 1,024 UTF-8 bytes.");
          }
          const salt = C.random(C.saltBytes);
          const derivation = C.derive(passphrase, salt);
          passphrase = "";
          key = await derivation;
          signal.throwIfAborted();
          catalog = T.empty();
          head = await this.#sealCatalog(catalog, key, salt, 0, C.version, signal);
          signal.throwIfAborted();
          await this.#db.commit(null, head, null, () => signal.throwIfAborted(), signal);
        } else {
          if (initialize) throw new Error("An Archive already exists or its storage is incomplete.");
          if (header === undefined) throw new Error(ids.length || keyIDs.length ? invalid : "Set up the Archive first.");
          try {
            if (!T.validHeader(header)) throw new Error();
            const derivation = C.derive(passphrase, header.salt);
            passphrase = "";
            key = await derivation;
            signal.throwIfAborted();
            const clear = await C.unseal(key, header.catalog, T.authenticate(header.version, header.revision));
            try {
              signal.throwIfAborted();
              catalog = T.decode(clear, header, ids, keyIDs);
            } finally {
              clear.fill(0);
            }
            head = header;
          } catch {
            signal.throwIfAborted();
            throw new Error("The passphrase was incorrect or the encrypted Archive could not be verified.");
          }
        }
        signal.throwIfAborted();
        this.#header = head;
        this.#key = key;
        this.#catalog = catalog;
        this.#lastActivity = this.#clock();
      });
    }

    async #sealCatalog(entries, key, salt, revision, version, signal) {
      const bytes = T.encode(entries, version);
      const release = keepUntilLock(signal, bytes);
      try {
        signal.throwIfAborted();
        const catalog = await C.seal(key, bytes, T.authenticate(version, revision));
        return {version, revision, salt, catalog};
      } finally {
        release();
      }
    }

    async #commit(signal, entries, change) {
      this.#active(signal);
      const head = this.#header;
      const version = change?.wrappingKey || entries.lockAfter !== T.defaultLock ? T.currentVersion : head.version;
      const next = await this.#sealCatalog(entries, this.#key, head.salt, head.revision + 1, version, signal);
      this.#active(signal);
      try {
        await this.#db.commit(head, next, change, () => this.#active(signal), signal);
      } catch (error) {
        if (error instanceof Conflict) this.lock();
        throw error;
      }
      this.#active(signal);
      this.#header = next;
      this.#catalog = entries;
    }

    async setLockAfter(milliseconds) {
      return this.#run(async signal => {
        this.#active(signal);
        if (!T.lockChoices.includes(milliseconds)) throw new Error("Choose an available lock delay.");
        if (milliseconds !== this.lockAfter) await this.#commit(signal, {...this.#catalog, lockAfter: milliseconds});
      });
    }

    #folder(id) {
      const folder = this.#catalog.folders.find(entry => entry.id === id);
      if (!folder) throw new Error("The folder is unavailable.");
      return folder;
    }

    #folderName(name, parentID, id) {
      if (!T.validName(name, T.folderNameLimit)) throw new Error("Enter a valid folder name.");
      const clean = name.trim();
      if (this.#catalog.folders.some(folder => folder.parentID === parentID && folder.name === clean && folder.id !== id)) {
        throw new Error("A folder with that name already exists here.");
      }
      return clean;
    }

    async createFolder(name, parentID = null) {
      return this.#run(async signal => {
        this.#active(signal);
        if (parentID !== null) this.#folder(parentID);
        const folder = {id: crypto.randomUUID(), name: this.#folderName(name, parentID), parentID};
        await this.#commit(signal, {...this.#catalog, folders: [...this.#catalog.folders, folder]});
      });
    }

    async updateFolder(id, name, parentID) {
      return this.#run(async signal => {
        this.#active(signal);
        const folder = this.#folder(id);
        const destination = parentID === undefined ? folder.parentID : parentID;
        if (destination !== null) this.#folder(destination);
        const byID = new Map(this.#catalog.folders.map(entry => [entry.id, entry]));
        if (T.isWithin(destination, id, byID)) throw new Error("Choose a folder outside this folder’s own tree.");
        const clean = this.#folderName(name, destination, id);
        if (clean === folder.name && destination === folder.parentID) return;
        const folders = this.#catalog.folders.map(entry => entry === folder ? {...entry, name: clean, parentID: destination} : entry);
        await this.#commit(signal, {...this.#catalog, folders});
      });
    }

    async deleteFolder(id) {
      return this.#run(async signal => {
        this.#active(signal);
        this.#folder(id);
        if (this.#catalog.folders.some(folder => folder.parentID === id) ||
            this.#catalog.files.some(file => file.folderID === id)) throw new Error("Empty the folder before deleting it.");
        const folders = this.#catalog.folders.filter(folder => folder.id !== id);
        await this.#commit(signal, {...this.#catalog, folders});
      });
    }

    async updateFile(id, name, folderID) {
      return this.#run(async signal => {
        this.#active(signal);
        if (folderID != null) this.#folder(folderID);
        const original = this.#catalog.files.find(file => file.id === id);
        if (!original) throw new Error("The file is unavailable.");
        if (name !== original.name && !T.validName(name, 4096)) throw new Error("Enter a valid file name.");
        const clean = name === original.name ? name : name.trim();
        if (clean === original.name && (original.folderID ?? null) === (folderID ?? null)) return;
        const files = this.#catalog.files.map(file => file === original ?
          {...file, name: clean, folderID: folderID ?? undefined} : file);
        await this.#commit(signal, {...this.#catalog, files});
      });
    }

    async importFile(file, transferPassphrase, folderID = null) {
      return this.#run(async signal => {
        this.#active(signal);
        if (folderID !== null) this.#folder(folderID);
        const migrating = transferPassphrase !== undefined;
        if (file.size > (migrating ? C.transferLimit : C.fileLimit)) {
          throw new Error(migrating ? "The native transfer exceeds the supported size." : "Files must be 25 MiB or smaller.");
        }
        const original = new Uint8Array(await file.arrayBuffer());
        const releaseOriginal = keepUntilLock(signal, original);
        let releaseTransfer;
        try {
          this.#active(signal);
          let contents = original;
          const mime = !file.type && /\.(?:txt|text|md|csv|log)$/i.test(file.name) ? "text/plain" : C.safeMIME(file.type);
          let item = {name: file.name, mime, size: contents.length, importedAt: new Date().toISOString()};
          if (migrating) {
            const opening = C.openTransfer(original, transferPassphrase);
            transferPassphrase = undefined;
            const transfer = await opening;
            item = transfer.record;
            contents = transfer.contents;
            releaseTransfer = keepUntilLock(signal, new Uint8Array(contents.buffer));
            this.#active(signal);
            if (this.#catalog.files.some(entry => entry.nativeID === item.nativeID)) {
              throw new Error("This native file has already been migrated to this Archive.");
            }
          }
          item.id = crypto.randomUUID();
          if (folderID !== null) item.folderID = folderID;
          if (!C.validMetadata(item)) throw new Error("The selected file information is unsupported or the file is too large.");
          const {wrapped, wrappingKey, ciphertext} = await this.#sealFile(item.id, contents, signal);
          releaseOriginal();
          releaseTransfer?.();
          item.wrappedKey = wrapped;
          await this.#commit(signal, {...this.#catalog, files: [item, ...this.#catalog.files]},
            {id: item.id, ciphertext, wrappingKey});
        } finally {
          releaseOriginal();
          releaseTransfer?.();
        }
      });
    }

    async #sealFile(id, bytes, signal) {
      const wrappingKey = await C.newFileWrappingKey();
      this.#active(signal);
      const raw = C.random(C.keyBytes);
      const release = keepUntilLock(signal, raw);
      let dataKey;
      let wrapped;
      try {
        dataKey = await C.importFileKey(raw);
        this.#active(signal);
        wrapped = Array.from(await C.seal(wrappingKey, raw, C.aad("file-key", id)));
      } finally {
        release();
      }
      this.#active(signal);
      const ciphertext = await C.seal(dataKey, bytes, C.aad("file", id));
      return {wrapped, wrappingKey, ciphertext};
    }

    async #fileKey(item, wrappingKey, signal) {
      if (!item.wrappedKey) return this.#key;
      const raw = await C.unseal(wrappingKey, Uint8Array.from(item.wrappedKey), C.aad("file-key", item.id));
      try {
        this.#active(signal);
        return C.importFileKey(raw);
      } finally {
        raw.fill(0);
      }
    }

    // The consumer uses the plaintext synchronously. Only its result may outlive this call.
    async withFile(id, consume) {
      return this.#run(async signal => {
        this.#active(signal);
        const item = this.#catalog.files.find(value => value.id === id);
        if (!item) throw new Error("The file is unavailable.");
        let bytes;
        try {
          const {ciphertext, wrappingKey} = await this.#db.read(this.#header, id, Boolean(item.wrappedKey), signal);
          this.#active(signal);
          const key = await this.#fileKey(item, wrappingKey, signal);
          this.#active(signal);
          bytes = await C.unseal(key, ciphertext, C.aad("file", id));
          if (bytes.length !== item.size) throw new Error();
        } catch (error) {
          bytes?.fill(0);
          signal.throwIfAborted();
          this.lock();
          if (error instanceof Conflict) throw error;
          throw new Error(invalid);
        }
        try {
          this.#active(signal);
          return consume(bytes);
        } finally {
          bytes.fill(0);
        }
      });
    }

    async delete(id) {
      return this.#run(async signal => {
        this.#active(signal);
        const files = this.#catalog.files.filter(item => item.id !== id);
        if (files.length === this.#catalog.files.length) throw new Error("The file is unavailable.");
        await this.#commit(signal, {...this.#catalog, files}, {id});
      });
    }
  }

  return {Vault};
})();

if (typeof module !== "undefined") module.exports = globalThis.ArchiveVault;
