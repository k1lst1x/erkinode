import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  appBaseDirectory,
  ensureExplicitStorageDirs,
  resolveStoragePaths,
} from "../electron/storage-paths.js";

test("resolveStoragePaths honors test mode, custom dir, and Windows portable env", () => {
  const testDir = path.resolve(os.tmpdir(), "erkinode-test-vault");
  const testStorage = resolveStoragePaths({
    env: { ERKINODE_TEST_MODE: "1", ERKINODE_TEST_DATA: testDir },
    isPackaged: false,
    appDataDir: "/unused",
  });
  assert.equal(testStorage.mode, "test");
  assert.equal(testStorage.userDataDir, testDir);

  // Test mode is ignored when packaged.
  const packagedStandard = resolveStoragePaths({
    env: { ERKINODE_TEST_MODE: "1", ERKINODE_TEST_DATA: testDir },
    isPackaged: true,
    platform: "darwin",
    execPath: "/Applications/Erkinode.app/Contents/MacOS/Erkinode",
    appDataDir: "/Users/demo/Library/Application Support",
    exists: () => false,
    isDirectory: () => false,
  });
  assert.equal(packagedStandard.mode, "standard");
  assert.equal(
    packagedStandard.userDataDir,
    path.join("/Users/demo/Library/Application Support", "Erkinode"),
  );

  // Explicit custom directory.
  const customDir = path.resolve(os.tmpdir(), "erkinode-custom-data");
  assert.deepEqual(
    resolveStoragePaths({
      env: { ERKINODE_DATA_DIR: customDir },
      isPackaged: true,
      appDataDir: "/unused",
    }),
    { mode: "custom", userDataDir: customDir, explicit: true },
  );
  assert.throws(
    () =>
      resolveStoragePaths({
        env: { ERKINODE_DATA_DIR: "relative/path" },
        isPackaged: true,
        appDataDir: "/unused",
      }),
    /absolute path/,
  );

  // Windows electron-builder portable wrapper env.
  const portableRoot = path.resolve(os.tmpdir(), "usb-stick");
  const winPortable = resolveStoragePaths({
    env: { PORTABLE_EXECUTABLE_DIR: portableRoot },
    isPackaged: true,
    platform: "win32",
    appDataDir: "/unused",
  });
  assert.deepEqual(winPortable, {
    mode: "portable",
    userDataDir: path.join(portableRoot, "Erkinode-data"),
    explicit: true,
  });
});

test("resolveStoragePaths supports sidecar markers, AppImage dir, and portable.json safely", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erkinode-portable-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const macExec = path.join(
    dir,
    "Erkinode.app",
    "Contents",
    "MacOS",
    "Erkinode",
  );
  assert.equal(
    appBaseDirectory({ platform: "darwin", execPath: macExec, env: {} }),
    dir,
  );
  assert.equal(
    appBaseDirectory({
      platform: "linux",
      execPath: "/tmp/.mount_abc/erkinode",
      env: { APPIMAGE: path.join(dir, "Erkinode.AppImage") },
    }),
    dir,
  );

  // .portable marker creates sidecar Erkinode-data next to app.
  fs.writeFileSync(path.join(dir, ".portable"), "");
  const marked = resolveStoragePaths({
    env: {},
    isPackaged: true,
    platform: "darwin",
    execPath: macExec,
    appDataDir: "/unused",
  });
  assert.equal(marked.mode, "portable");
  assert.equal(marked.userDataDir, path.join(dir, "Erkinode-data"));

  // portable.json with custom relative dir.
  const cfgPath = path.join(dir, "portable.json");
  fs.writeFileSync(cfgPath, JSON.stringify({ dataDir: "my-data" }));
  const customRelative = resolveStoragePaths({
    env: {},
    isPackaged: true,
    platform: "darwin",
    execPath: macExec,
    appDataDir: "/unused",
  });
  assert.equal(customRelative.userDataDir, path.join(dir, "my-data"));

  // Reject relative traversal outside app folder.
  fs.writeFileSync(cfgPath, JSON.stringify({ dataDir: "../escape" }));
  assert.throws(
    () =>
      resolveStoragePaths({
        env: {},
        isPackaged: true,
        platform: "darwin",
        execPath: macExec,
        appDataDir: "/unused",
      }),
    /stay inside/,
  );

  // Reject invalid JSON instead of silently falling back to appData.
  fs.writeFileSync(cfgPath, "{bad json");
  assert.throws(
    () =>
      resolveStoragePaths({
        env: {},
        isPackaged: true,
        platform: "darwin",
        execPath: macExec,
        appDataDir: "/unused",
      }),
    /valid JSON/,
  );

  // Ensure explicit dirs creates session, crashes, logs under userData.
  const dirs = ensureExplicitStorageDirs({
    mode: "portable",
    userDataDir: path.join(dir, "Erkinode-data"),
  });
  for (const created of Object.values(dirs)) {
    assert.equal(fs.statSync(created).isDirectory(), true);
  }
});

test("portable startup preserves a pre-existing probe file", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storage-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const existing = path.join(dir, `.write-test-${process.pid}`);
  fs.writeFileSync(existing, "keep");
  ensureExplicitStorageDirs({ mode: "portable", userDataDir: dir });
  assert.equal(fs.readFileSync(existing, "utf8"), "keep");
  assert.deepEqual(fs.readdirSync(dir).sort(), [path.basename(existing), "crashes", "logs", "session"]);
});
