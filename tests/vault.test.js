import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { Vault } from "../electron/vault.js";
const key = randomBytes(32);
const protector = {
  async encrypt(text) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv),
      data = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), data]);
  },
  async decrypt(buffer) {
    const d = createDecipheriv("aes-256-gcm", key, buffer.subarray(0, 12));
    d.setAuthTag(buffer.subarray(12, 28));
    return Buffer.concat([d.update(buffer.subarray(28)), d.final()]).toString();
  },
};
const sample = {
  name: "Production",
  address: "example.com",
  username: "deploy",
  password: "secret-NEVER-PLAINTEXT",
};

test("vault encrypts at rest, redacts secrets, preserves secrets during edits and survives reload", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-vault-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json"),
    v = new Vault(file, protector);
  await v.load();
  const h = await v.saveHost(sample);
  assert.equal(h.hasPassword, true);
  assert.equal(h.password, undefined);
  const raw = await fs.readFile(file, "utf8");
  assert.ok(!raw.includes(sample.password));
  assert.ok(!raw.includes("example.com"));
  await v.saveHost({ ...h, name: "Renamed" });
  assert.equal(v.host(h.id).password, sample.password);
  const other = new Vault(file, protector);
  await other.load();
  assert.equal(other.host(h.id).name, "Renamed");
  if (process.platform !== "win32")
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
});
test("concurrent edits are serialized and persistence failures roll back", async (t) => {
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "erkinode-concurrent-"),
  );
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const v = new Vault(path.join(folder, "vault.json"), protector);
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      v.saveHost({ ...sample, name: `host-${i}` }),
    ),
  );
  const reloaded = new Vault(v.file, protector);
  await reloaded.load();
  assert.equal(reloaded.data.hosts.length, 8);
  v.protector = {
    encrypt: async () => {
      throw new Error("Keychain unavailable");
    },
  };
  await assert.rejects(v.saveHost(sample), /Keychain/);
  assert.equal(v.data.hosts.length, 8);
});
test("portable backup authenticates ciphertext, validates password, restores all data", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-backup-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const v = new Vault(path.join(folder, "a"), protector);
  await v.saveHost(sample);
  await v.saveSnippet({ name: "status", command: "uptime" });
  assert.throws(() => v.backup("short"), /12/);
  const blob = v.backup("a-very-long-test-password");
  assert.ok(!blob.includes(sample.password));
  const envelope = JSON.parse(blob);
  assert.equal(envelope.format, "erkinode-backup");
  assert.equal(envelope.formatVersion, 1);
  assert.equal(typeof envelope.createdAt, "string");
  const other = new Vault(path.join(folder, "b"), protector);
  await assert.rejects(
    async () => other.restore(blob, "wrong-password"),
    /Incorrect password/,
  );
  await other.restore(blob, "a-very-long-test-password");
  assert.equal(other.data.hosts.length, 1);
  assert.equal(other.data.snippets.length, 1);
  const tampered = JSON.parse(blob);
  const bytes = Buffer.from(tampered.data, "base64");
  bytes[0] ^= 1;
  tampered.data = bytes.toString("base64");
  await assert.rejects(
    async () =>
      other.restore(JSON.stringify(tampered), "a-very-long-test-password"),
    /corrupted/,
  );
  const changedMetadata = JSON.parse(blob);
  changedMetadata.createdAt = "2020-01-01T00:00:00.000Z";
  await assert.rejects(
    async () =>
      other.restore(
        JSON.stringify(changedMetadata),
        "a-very-long-test-password",
      ),
    /corrupted/,
  );
});
test("legacy backup fixtures remain restorable and unsupported formats fail clearly", async (t) => {
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "erkinode-legacy-backup-"),
  );
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const legacy = await fs.readFile(
    new URL("./fixtures/harbor-backup-v1.json", import.meta.url),
    "utf8",
  );
  const vault = new Vault(path.join(folder, "vault"), protector);
  await vault.restore(legacy, "legacy-test-password");
  assert.deepEqual(vault.data.hosts, []);
  assert.equal(vault.data.version, 1);

  const renamedLegacy = JSON.parse(legacy);
  renamedLegacy.format = "erkinode-backup-v1";
  await vault.restore(JSON.stringify(renamedLegacy), "legacy-test-password");
  await vault.saveHost(sample);

  const unsupported = JSON.parse(legacy);
  unsupported.format = "erkinode-backup";
  unsupported.formatVersion = 999;
  assert.throws(
    () => vault.restore(JSON.stringify(unsupported), "legacy-test-password"),
    /not supported/,
  );
  assert.equal(vault.data.hosts.length, 1);
});
test("host schema rejects malformed input; clearSecret and deleting jump host are explicit", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-schema-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const v = new Vault(path.join(folder, "vault"), protector);
  assert.throws(() => v.saveHost({ ...sample, port: -1 }));
  assert.throws(() => v.saveHost({ ...sample, address: "host; touch bad" }));
  const a = await v.saveHost(sample),
    b = await v.saveHost({ ...sample, jumpId: a.id });
  await assert.rejects(v.saveHost({ ...a, jumpId: a.id }), /own jump host/);
  await v.saveHost({ ...a, clearSecret: true });
  assert.equal(v.host(a.id).password, undefined);
  await v.deleteHost(a.id);
  assert.equal(v.host(b.id).jumpId, "");
});
test("legacy address formats cannot lock users out of an existing vault", async (t) => {
  const folder = await fs.mkdtemp(
    path.join(os.tmpdir(), "erkinode-legacy-host-"),
  );
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json"),
    original = new Vault(file, protector);
  const host = await original.saveHost(sample);
  original.data.hosts[0].address = "deploy@example.com:2222";
  await original.persist();

  const migrated = new Vault(file, protector);
  await migrated.load();
  assert.equal(migrated.host(host.id).address, "example.com");
  assert.equal(migrated.host(host.id).port, 2222);
  assert.equal(migrated.host(host.id).username, "deploy");

  migrated.data.hosts[0].address = "127.0.0.1вй";
  await migrated.persist();
  const recoverable = new Vault(file, protector);
  await recoverable.load();
  assert.equal(recoverable.host(host.id).address, "127.0.0.1вй");
  assert.throws(() => recoverable.saveHost(recoverable.host(host.id)));
});

test("language preferences survive reload, old vaults default to English, and partial settings preserve values", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-language-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json");
  const vault = new Vault(file, protector);
  await vault.load();
  await vault.settings({ fontSize: 18 });
  await vault.settings({ language: "ru" });
  assert.deepEqual(vault.snapshot().settings, {
    fontSize: 18,
    language: "ru",
    pinLock: { enabled: false, idleMinutes: 0, digits: 6 },
  });
  const reloaded = new Vault(file, protector);
  await reloaded.load();
  assert.deepEqual(reloaded.snapshot().settings, {
    fontSize: 18,
    language: "ru",
    pinLock: { enabled: false, idleMinutes: 0, digits: 6 },
  });
  await reloaded.settings({ fontSize: 16 });
  assert.equal(reloaded.snapshot().settings.language, "ru");
  await assert.rejects(
    reloaded.settings({ language: "unsupported" }),
    /Unsupported language/,
  );
  assert.equal(reloaded.snapshot().settings.language, "ru");
  delete reloaded.data.settings.language;
  await reloaded.persist();
  const legacy = new Vault(file, protector);
  await legacy.load();
  assert.deepEqual(legacy.snapshot().settings, {
    fontSize: 16,
    language: "en",
    pinLock: { enabled: false, idleMinutes: 0, digits: 6 },
  });
});

test("detected systems are cached across reloads, cannot be forged by host edits and expire when connection identity changes", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-system-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json"),
    vault = new Vault(file, protector);
  const host = await vault.saveHost(sample);
  const system = {
    id: "ubuntu",
    family: "linux",
    name: "Ubuntu 24.04 LTS",
    version: "24.04",
    like: ["debian"],
    detectedAt: new Date().toISOString(),
  };
  assert.equal(await vault.rememberSystem(host.id, system, host), true);
  const loaded = new Vault(file, protector);
  await loaded.load();
  assert.equal(loaded.snapshot().hosts[0].system.id, "ubuntu");
  await loaded.saveHost({
    ...loaded.snapshot().hosts[0],
    system: { ...system, id: "windows" },
  });
  assert.equal(loaded.host(host.id).system.id, "ubuntu");
  await loaded.saveHost({
    ...loaded.snapshot().hosts[0],
    address: "another.example.com",
  });
  assert.equal(loaded.host(host.id).system, undefined);
  assert.equal(await loaded.rememberSystem(host.id, system, host), false);
  assert.equal(loaded.host(host.id).system, undefined);
  await loaded.deleteHost(host.id);
  assert.equal(await loaded.rememberSystem(host.id, system, host), false);
});

test("Kazakh language preference survives encrypted save and reload", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-kk-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json");
  const vault = new Vault(file, protector);
  await vault.settings({ language: "kk" });
  const loaded = new Vault(file, protector);
  await loaded.load();
  assert.equal(loaded.snapshot().settings.language, "kk");
  await loaded.settings({ fontSize: 18 });
  assert.equal(loaded.snapshot().settings.language, "kk");
});

test("PIN lock stores only a salted verifier and preserves settings across reloads", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-pin-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const file = path.join(folder, "vault.json");
  const vault = new Vault(file, protector);
  await vault.setPin("123456", 15);
  assert.equal(vault.pinEnabled(), true);
  assert.equal(vault.pinDigits(), 6);
  assert.equal(vault.verifyPin("123456"), true);
  assert.equal(vault.verifyPin("654321"), false);
  assert.equal(vault.verifyPin("1234"), false);
  assert.equal(vault.verifyPin(null), false);
  assert.equal(vault.verifyPin(123456), false);
  assert.deepEqual(vault.snapshot().settings.pinLock, {
    enabled: true,
    idleMinutes: 15,
    digits: 6,
  });
  assert.equal(vault.snapshot().settings.pinLock.hash, undefined);
  assert.throws(() => vault.setPin("12345", 0));
  assert.throws(() => vault.setPin("abcd", 0));
  assert.throws(() => vault.setPin("1234", 7));
  assert.throws(() => vault.setPin("1234", 15.5));
  assert.throws(() => vault.setPin(null, 0));

  const loaded = new Vault(file, protector);
  await loaded.load();
  assert.equal(loaded.pinDigits(), 6);
  assert.equal(loaded.verifyPin("123456"), true);
  await loaded.setPinIdleMinutes(30);
  assert.equal(loaded.snapshot().settings.pinLock.idleMinutes, 30);
  await loaded.disablePin();
  assert.equal(loaded.pinEnabled(), false);
  assert.equal(loaded.pinDigits(), 6);
  assert.equal(loaded.verifyPin("123456"), false);

  await loaded.setPin("4321", 5);
  assert.equal(loaded.pinEnabled(), true);
  assert.equal(loaded.pinDigits(), 4);
  assert.equal(loaded.verifyPin("4321"), true);
  assert.equal(loaded.verifyPin("1234"), false);
  assert.equal(loaded.verifyPin("004321"), false);

  const reloadedFourDigit = new Vault(file, protector);
  await reloadedFourDigit.load();
  assert.equal(reloadedFourDigit.pinEnabled(), true);
  assert.equal(reloadedFourDigit.pinDigits(), 4);
  assert.deepEqual(reloadedFourDigit.snapshot().settings.pinLock, {
    enabled: true,
    idleMinutes: 5,
    digits: 4,
  });
  assert.equal(reloadedFourDigit.verifyPin("4321"), true);
  assert.equal(reloadedFourDigit.verifyPin("123456"), false);

  await reloadedFourDigit.disablePin();
  const afterDisable = new Vault(file, protector);
  await afterDisable.load();
  assert.equal(afterDisable.pinEnabled(), false);
  assert.equal(afterDisable.pinDigits(), 6);
});

test("export never produces an oversized file rejected by restore", () => {
  const vault = new Vault("unused", protector);
  vault.data = { notes: "я".repeat(6 * 1024 * 1024) };
  assert.throws(() => vault.backup("sample passphrase"), /too large/i);
});

test("backup replaces only after a complete write and restores into a fresh vault", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "backup-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "copy.vault");
  const source = new Vault(path.join(dir, "source.json"), protector);
  await source.load();
  const host = await source.saveHost(sample);
  const password = " тест пароль 🔑 ";
  await fs.writeFile(file, "previous");
  await assert.rejects(source.exportBackup(file, "short"));
  assert.equal(await fs.readFile(file, "utf8"), "previous");
  await assert.rejects(source.exportBackup(dir, password));
  assert.ok(!(await fs.readdir(dir)).some((name) => name.endsWith(".tmp")));
  await source.exportBackup(file, password);
  const target = new Vault(path.join(dir, "target.json"), protector);
  await target.load();
  await target.restore(await fs.readFile(file, "utf8"), password);
  await target.load();
  assert.equal(target.host(host.id).password, sample.password);
});

test("restore preserves the current vault and PIN if system storage fails, then retries", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "restore-retry-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "current.json");
  const current = new Vault(file, protector);
  const original = await current.saveHost(sample);
  await current.setPin("123456", 15);
  const before = await fs.readFile(file);
  const incoming = new Vault(path.join(dir, "incoming.json"), protector);
  const other = await incoming.saveHost({ ...sample, name: "Imported" });
  const password = "test passphrase only";
  const backup = incoming.backup(password);
  current.protector = {
    ...protector,
    async encrypt() {
      throw new Error("System storage unavailable");
    },
  };
  await assert.rejects(current.restore(backup, password), /storage unavailable/);
  assert.deepEqual(await fs.readFile(file), before);
  assert.equal(current.verifyPin("123456"), true);
  assert.equal(current.host(original.id).password, sample.password);
  current.protector = protector;
  await current.restore(backup, password);
  const reopened = new Vault(file, protector);
  await reopened.load();
  assert.equal(reopened.host(other.id).name, "Imported");
  assert.equal(reopened.snapshot().hosts.length, 1);
});

test("exporting twice to one file retains only the latest snapshot with private POSIX permissions", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "export-replace-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "copy.vault");
  const source = new Vault(path.join(dir, "source.json"), protector);
  const password = "test passphrase only";
  await source.saveHost(sample);
  await source.exportBackup(file, password);
  await source.saveSnippet({ name: "status", command: "uptime" });
  await source.exportBackup(file, password);
  if (process.platform !== "win32")
    assert.equal((await fs.stat(file)).mode & 0o077, 0);
  const restored = new Vault(path.join(dir, "restored.json"), protector);
  await restored.restore(await fs.readFile(file, "utf8"), password);
  assert.equal(restored.snapshot().snippets[0].command, "uptime");
});
