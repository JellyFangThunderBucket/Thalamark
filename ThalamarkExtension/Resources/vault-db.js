"use strict";

globalThis.VaultDatabase = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const catalogStore = "catalog";
  const fileStore = "files";
  const headKey = "head";
  const fileKeyPrefix = "file-key:";

  class Conflict extends Error {
    constructor() { super("The Archive changed in another tab. Unlock again to reload it."); }
  }

  function matchesHeader(stored, expected) {
    try {
      return stored?.version === expected.version && stored?.revision === expected.revision &&
        C.equalBytes(stored.salt, expected.salt) && C.equalBytes(stored.catalog, expected.catalog);
    } catch { return false; }
  }

  class Database {
    #connection;
    constructor() { this.#connection = null; }

    #open() {
      if (this.#connection) return this.#connection;
      this.#connection = new Promise((resolve, reject) => {
        const request = indexedDB.open("palimpsest-archive", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(catalogStore);
          request.result.createObjectStore(fileStore);
        };
        request.onerror = request.onblocked = () => reject(new Error("The Archive database is unavailable."));
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            this.#connection = null;
          };
          resolve(request.result);
        };
      }).catch(error => {
        this.#connection = null;
        throw error;
      });
      return this.#connection;
    }

    async #transaction(mode, run, signal) {
      const db = await this.#open();
      signal?.throwIfAborted();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([catalogStore, fileStore], mode, mode === "readwrite" ? {durability: "strict"} : undefined);
        let result;
        let error;
        function abort() {
          try { tx.abort(); }
          catch (problem) { if (problem.name !== "InvalidStateError") throw problem; }
        }
        const fail = problem => {
          error = problem;
          abort();
        };
        signal?.addEventListener("abort", abort, {once: true});
        tx.oncomplete = () => {
          signal?.removeEventListener("abort", abort);
          resolve(result);
        };
        tx.onabort = () => {
          signal?.removeEventListener("abort", abort);
          reject(signal?.reason ?? error ?? new Error("Archive storage could not complete the transaction."));
        };
        // Queue dependent requests inside IndexedDB callbacks so Safari does not auto-close the transaction.
        function read(request, next) {
          request.onsuccess = () => {
            try { next(request.result); }
            catch (problem) { fail(problem); }
          };
        }
        try {
          run(tx.objectStore(catalogStore), tx.objectStore(fileStore), read, value => { result = value; });
        } catch (problem) {
          fail(problem);
        }
      });
    }

    snapshot(signal) {
      return this.#transaction("readonly", (catalog, files, read, done) => {
        read(catalog.get(headKey), header => {
          read(files.getAllKeys(), ids => {
            read(catalog.getAllKeys(), keys => {
              const keyIDs = keys.filter(key => key !== headKey).map(key =>
                typeof key === "string" && key.startsWith(fileKeyPrefix) ? key.slice(fileKeyPrefix.length) : null);
              done({header, ids, keyIDs});
            });
          });
        });
      }, signal);
    }

    read(expected, id, keyed, signal) {
      return this.#transaction("readonly", (catalog, files, read, done) => {
        read(catalog.get(headKey), stored => {
          if (!matchesHeader(stored, expected)) throw new Conflict();
          read(files.get(id), ciphertext => {
            if (keyed) read(catalog.get(fileKeyPrefix + id), wrappingKey => done({ciphertext, wrappingKey}));
            else done({ciphertext});
          });
        });
      }, signal);
    }

    commit(expected, replacement, change, verifyActive, signal) {
      return this.#transaction("readwrite", (catalog, files, read) => {
        read(catalog.get(headKey), stored => {
          if (expected === null) {
            read(files.count(), count => {
              read(catalog.count(), catalogCount => {
                verifyActive();
                if (stored !== undefined || count !== 0 || catalogCount !== 0) throw new Conflict();
                catalog.add(replacement, headKey);
              });
            });
          } else {
            verifyActive();
            if (!matchesHeader(stored, expected)) throw new Conflict();
            if (change?.ciphertext) {
              files.add(change.ciphertext, change.id);
              catalog.add(change.wrappingKey, fileKeyPrefix + change.id);
            } else if (change) {
              files.delete(change.id);
              catalog.delete(fileKeyPrefix + change.id);
            }
            catalog.put(replacement, headKey);
          }
        });
      }, signal);
    }
  }

  return {Database, Conflict};
})();

if (typeof module !== "undefined") module.exports = globalThis.VaultDatabase;
