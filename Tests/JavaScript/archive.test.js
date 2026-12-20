const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createCipheriv, pbkdf2Sync} = require("node:crypto");
const C = require("../../ThalamarkExtension/Resources/vault-crypto.js");
const {Conflict} = require("../../ThalamarkExtension/Resources/vault-db.js");
const {Vault} = require("../../ThalamarkExtension/Resources/vault.js");

const passphrase = "tutor-archive-nuance-ink-fixture";
const name = "Private journal test fixture.txt";
const body = "A plaintext fragment that must stay out of persistent metadata. 🧭";

class MemoryDatabase {
  files = new Map();
  wrappingKeys = new Map();
  rejectWrites = false;
  constructor() { this.header = undefined; }
  async snapshot() { return {header: this.header, ids: [...this.files.keys()], keyIDs: [...this.wrappingKeys.keys()]}; }
  async read(expected, id) {
    if (expected !== this.header) throw new Conflict();
    return {ciphertext: this.files.get(id), wrappingKey: this.wrappingKeys.get(id)};
  }
  async commit(expected, replacement, change, active) {
    active();
    if ((this.header ?? null) !== expected) throw new Conflict();
    if (this.rejectWrites) throw new Error("Write failed.");
    if (change?.ciphertext) {
      this.files.set(change.id, change.ciphertext);
      this.wrappingKeys.set(change.id, change.wrappingKey);
    } else if (change) {
      this.files.delete(change.id);
      this.wrappingKeys.delete(change.id);
    }
    this.header = replacement;
  }
}

function read(vault, id) { return vault.withFile(id, bytes => bytes.slice()); }

test("stores an encrypted catalog and file, then authenticates both after reload", async () => {
  const db = new MemoryDatabase();
  const vault = new Vault(db);
  assert.equal(await vault.exists(), false);
  await assert.rejects(vault.unlock("too short", true), /16 characters/);
  await vault.unlock(passphrase, true);
  await vault.importFile(new File([body], name, {type: "text/plain"}));
  const [item] = vault.items;
  assert.equal(item.name, name);
  assert.deepEqual(Object.keys(db.header).sort(), ["catalog", "revision", "salt", "version"]);
  assert.equal(Buffer.from(db.header.catalog).includes(Buffer.from(name)), false);
  assert.equal(Buffer.from(db.files.get(item.id)).includes(Buffer.from(body)), false);
  vault.lock();
  assert.deepEqual(vault.items, []);
  await assert.rejects(read(vault, item.id), /Unlock/);

  const reloaded = new Vault(db);
  assert.equal(await reloaded.exists(), true);
  await assert.rejects(reloaded.unlock("incorrect passphrase"), /incorrect/);
  await assert.rejects(reloaded.unlock(passphrase, true), /already exists/);
  await reloaded.unlock(passphrase);
  let borrowed;
  const text = await reloaded.withFile(item.id, bytes => {
    borrowed = bytes;
    return new TextDecoder().decode(bytes);
  });
  assert.equal(text, body);
  assert.ok(borrowed.every(byte => byte === 0));
  await reloaded.delete(item.id);
  assert.equal(db.files.size, 0);
  assert.deepEqual(reloaded.items, []);
});

test("uses non-extractable AES keys, fresh IVs, and authenticated context", async () => {
  const key = await C.derive(passphrase, C.random(C.saltBytes));
  assert.equal(key.extractable, false);
  assert.deepEqual(key.algorithm, {name: "AES-GCM", length: 256});
  await assert.rejects(crypto.subtle.exportKey("raw", key));
  const bytes = C.encoder.encode(body);
  const context = C.aad("file", "one");
  const first = await C.seal(key, bytes, context);
  const second = await C.seal(key, bytes, context);
  assert.notDeepEqual(first.subarray(0, C.ivBytes), second.subarray(0, C.ivBytes));
  assert.deepEqual(await C.unseal(key, first, context), bytes);
  await assert.rejects(C.unseal(key, first, C.aad("file", "two")));
});

test("erases the per-file wrapping key with the file and rejects old catalog data without that key", async () => {
  const db = new MemoryDatabase();
  const vault = new Vault(db);
  await vault.unlock(passphrase, true);
  await vault.importFile(new File([body], name));
  const [item] = vault.items;
  const wrappingKey = db.wrappingKeys.get(item.id);
  assert.equal(item.erasable, true);
  assert.equal(Object.hasOwn(item, "wrappedKey"), false);
  assert.equal(wrappingKey.extractable, false);
  assert.equal(db.header.version, 2);
  assert.deepEqual(wrappingKey.algorithm, {name: "AES-GCM", length: 256});
  const beforeDeletion = new MemoryDatabase();
  beforeDeletion.header = db.header;
  beforeDeletion.files.set(item.id, db.files.get(item.id));
  db.rejectWrites = true;
  await assert.rejects(vault.delete(item.id), /Write failed/);
  assert.equal(db.wrappingKeys.get(item.id), wrappingKey);
  assert.equal(new TextDecoder().decode(await read(vault, item.id)), body);
  db.rejectWrites = false;
  await vault.delete(item.id);
  assert.equal(db.files.has(item.id), false);
  assert.equal(db.wrappingKeys.has(item.id), false);
  await assert.rejects(new Vault(beforeDeletion).unlock(passphrase), /could not be verified/);
});

test("persists stricter lock policy and expires across a wall-clock change", async () => {
  const db = new MemoryDatabase();
  let now = {wall: 100_000, steady: 100_000};
  const clock = () => now;
  const first = new Vault(db, clock);
  await first.unlock(passphrase, true);
  assert.equal(first.remaining, 60_000);
  await assert.rejects(first.setLockAfter(61_000), /available lock delay/);
  await first.setLockAfter(15_000);
  first.lock();
  const second = new Vault(db, clock);
  await second.unlock(passphrase);
  assert.equal(second.remaining, 15_000);
  now = {wall: 80_000, steady: 114_999};
  assert.equal(second.remaining, 1);
  now.steady++;
  assert.equal(second.touch(), false);
  assert.deepEqual(second.items, []);
  await assert.rejects(second.createFolder("Expired"), /locked/);
});

test("opens a legacy flat catalog and encrypts nested folders, names, and file moves without rewriting files", async () => {
  const db = new MemoryDatabase();
  const salt = C.random(C.saltBytes);
  const legacyKey = await C.derive(passphrase, salt);
  const id = crypto.randomUUID();
  const bytes = C.encoder.encode(body);
  const file = {id, name, mime: "text/plain", size: bytes.length, importedAt: "2026-12-16T04:37:00Z"};
  const original = await C.seal(legacyKey, bytes, C.aad("file", id));
  db.files.set(id, original);
  const catalog = await C.seal(legacyKey, C.encoder.encode(JSON.stringify([file])), C.aad("catalog", 5));
  db.header = {version: C.version, revision: 5, salt, catalog};
  const vault = new Vault(db);
  await vault.unlock(passphrase);
  assert.deepEqual(vault.items, [file]);
  assert.deepEqual(vault.folders, []);

  const folderName = "Private correspondence 2034";
  const subfolderName = "Drafts and revisions 2034";
  const renamed = "Renamed private journal.txt";
  await vault.createFolder(folderName);
  const [parent] = vault.folders;
  await assert.rejects(vault.createFolder(folderName), /already exists/);
  await vault.createFolder("Drafts", parent.id);
  const child = vault.folders.find(folder => folder.parentID === parent.id);
  await vault.updateFolder(child.id, subfolderName);
  await assert.rejects(vault.updateFolder(parent.id, parent.name, child.id), /own tree/);
  await assert.rejects(vault.updateFile(id, renamed, crypto.randomUUID()), /unavailable/);
  await vault.updateFile(id, renamed, child.id);
  assert.equal(db.files.get(id), original);
  assert.deepEqual(db.header.salt, salt);
  for (const text of [folderName, subfolderName, renamed, child.id]) {
    assert.equal(Buffer.from(db.header.catalog).includes(Buffer.from(text)), false);
  }
  const clear = await C.unseal(legacyKey, db.header.catalog, C.aad("catalog", db.header.revision));
  assert.equal(JSON.parse(C.decoder.decode(clear)).files[0].folderID, child.id);
  await assert.rejects(vault.deleteFolder(parent.id), /Empty the folder/);
  await assert.rejects(vault.deleteFolder(child.id), /Empty the folder/);
  vault.lock();
  assert.deepEqual(vault.folders, []);
  await assert.rejects(vault.updateFile(id, "Locked", null), /Unlock/);

  const reopened = new Vault(db);
  await reopened.unlock(passphrase);
  assert.deepEqual(reopened.folders, [parent, {...child, name: subfolderName}]);
  assert.deepEqual(reopened.items, [{...file, name: renamed, folderID: child.id}]);
  assert.deepEqual(await read(reopened, id), bytes);
  await reopened.importFile(new File(["new contents"], "new.txt"), undefined, child.id);
  assert.equal(reopened.items[0].folderID, child.id);
  await reopened.updateFolder(child.id, subfolderName, null);
  assert.equal(reopened.folders.find(folder => folder.id === child.id).parentID, null);
  assert.equal(reopened.items[0].folderID, child.id);
  await reopened.delete(reopened.items[0].id);
  await reopened.updateFile(id, renamed, null);
  await reopened.deleteFolder(child.id);
  await reopened.deleteFolder(parent.id);
  assert.deepEqual(reopened.folders, []);
  assert.deepEqual(await read(reopened, id), bytes);
  assert.equal(db.files.get(id), original);
});

test("rejects an authenticated catalog with cyclic folder relationships and keeps its data", async () => {
  const db = new MemoryDatabase();
  const salt = C.random(C.saltBytes);
  const key = await C.derive(passphrase, salt);
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const invalid = {files: [], folders: [
    {id: first, name: "First", parentID: second},
    {id: second, name: "Second", parentID: first}
  ]};
  const catalog = await C.seal(key, C.encoder.encode(JSON.stringify(invalid)), C.aad("catalog", 0));
  db.header = {version: C.version, revision: 0, salt, catalog};
  const vault = new Vault(db);
  await assert.rejects(vault.unlock(passphrase), /could not be verified/);
  assert.equal(vault.unlocked, false);
  assert.equal(db.header.catalog, catalog);
});

test("a competing tab and damaged file fail closed", async () => {
  const db = new MemoryDatabase();
  const first = new Vault(db);
  const second = new Vault(db);
  await first.unlock(passphrase, true);
  await second.unlock(passphrase);
  await first.importFile(new File([body], name));
  await assert.rejects(second.importFile(new File(["attempt"], "different.txt")), /another tab/);
  assert.equal(second.unlocked, false);
  assert.equal(db.files.size, 1);
  const [item] = first.items;
  db.files.get(item.id)[12] ^= 1;
  await assert.rejects(read(first, item.id), /could not be verified/);
  assert.equal(first.unlocked, false);
  db.files.delete(item.id);
  await assert.rejects(first.unlock(passphrase), /could not be verified/);
  assert.equal(first.unlocked, false);
});

test("checks size before reading and cancels imports if the Archive locks", async () => {
  const db = new MemoryDatabase();
  const vault = new Vault(db);
  await vault.unlock(passphrase, true);
  await assert.rejects(vault.importFile({size: C.fileLimit + 1, arrayBuffer() {
    assert.fail("An oversized file should not be read");
  }}), /25 MiB/);

  let supply;
  const sensitive = new Uint8Array([1, 2, 3]);
  const reading = new Promise(resolve => {supply = resolve;});
  const importTask = vault.importFile({size: 3, name: "test.txt", type: "text/plain", arrayBuffer: () => reading});
  vault.lock();
  supply(sensitive.buffer);
  await assert.rejects(importTask, /locked/);
  assert.equal(db.files.size, 0);
  assert.deepEqual(sensitive, new Uint8Array(3));

  db.files.set("orphaned", new Uint8Array());
  db.header = undefined;
  await assert.rejects(vault.exists(), /could not be verified/);
  await assert.rejects(vault.unlock(passphrase, true), /storage is incomplete/);
});

test("authenticates the native transfer format and preserves its metadata without duplicates", async () => {
  // Independent PBKDF2 and AES-GCM implementation using the transfer producer's wire format.
  const transferPass = "transfer test 🧭 passphrase";
  const salt = Buffer.from([...Array(16).keys()]);
  const key = pbkdf2Sync(transferPass, salt, 600_000, 32, "sha256");
  assert.equal(key.toString("hex"), "3b1c720ed77e804821cf3ecdd9b788017a4e5abd6900765e7797f6ca2e6ebfd1");
  const meta = {id: "2087b1d4-e206-4b6c-89da-68c815218112", name, mime: "text/plain", nativeType: "public.plain-text",
    size: Buffer.byteLength(body), importedAt: "2026-12-16T04:37:00Z"};
  const metadata = Buffer.from(JSON.stringify(meta));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(metadata.length);
  const header = Buffer.concat([Buffer.from("PLMX\u0001"), salt]);
  const iv = Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(header);
  const bytes = Buffer.concat([header, iv, cipher.update(Buffer.concat([length, metadata, Buffer.from(body)])),
    cipher.final(), cipher.getAuthTag()]);
  const db = new MemoryDatabase();
  const vault = new Vault(db);
  await vault.unlock(passphrase, true);
  const transfer = new File([bytes], "example.palimpsest-transfer");
  await assert.rejects(vault.importFile(transfer, "wrong transfer passphrase"), /could not be authenticated/);
  await vault.importFile(transfer, transferPass);
  const [item] = vault.items;
  assert.equal(item.name, name);
  assert.equal(item.nativeID, meta.id);
  assert.equal(item.nativeType, meta.nativeType);
  assert.notEqual(item.id, meta.id);
  assert.equal(item.importedAt, meta.importedAt);
  assert.equal(Buffer.from(await read(vault, item.id)).toString(), body);
  await assert.rejects(vault.importFile(transfer, transferPass), /already been migrated/);
  assert.equal(db.files.size, 1);
});
