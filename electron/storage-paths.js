import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PORTABLE_MARKER = ".portable";
export const PORTABLE_CONFIG = "portable.json";

export function appBaseDirectory({
  platform = process.platform,
  execPath = process.execPath,
  env = process.env,
} = {}) {
  if (platform === "linux" && env.APPIMAGE)
    return path.dirname(path.resolve(env.APPIMAGE));
  const resolvedExec = path.resolve(execPath);
  if (platform === "darwin") {
    const macOsDir = path.dirname(resolvedExec);
    const contentsDir = path.dirname(macOsDir);
    const bundleDir = path.dirname(contentsDir);
    if (
      path.basename(macOsDir) === "MacOS" &&
      path.basename(contentsDir) === "Contents" &&
      bundleDir.endsWith(".app")
    ) {
      return path.dirname(bundleDir);
    }
  }
  return path.dirname(resolvedExec);
}

function readPortableConfig(configPath, baseDir, storageName, readFile) {
  let parsed;
  try {
    parsed = JSON.parse(readFile(configPath));
  } catch {
    throw new Error(
      `Invalid ${PORTABLE_CONFIG} at ${configPath}: expected valid JSON.`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      `Invalid ${PORTABLE_CONFIG} at ${configPath}: expected a JSON object.`,
    );
  }
  if (parsed.dataDir === undefined) {
    return path.join(baseDir, `${storageName}-data`);
  }
  if (typeof parsed.dataDir !== "string" || !parsed.dataDir.trim()) {
    throw new Error(
      `Invalid ${PORTABLE_CONFIG} at ${configPath}: dataDir must be a non-empty string.`,
    );
  }
  const rawDir = parsed.dataDir.trim();
  if (path.isAbsolute(rawDir)) return path.resolve(rawDir);
  const resolved = path.resolve(baseDir, rawDir);
  const rel = path.relative(baseDir, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(
      `Invalid ${PORTABLE_CONFIG} at ${configPath}: relative dataDir must stay inside the application folder.`,
    );
  }
  return resolved;
}

export function resolveStoragePaths({
  env = process.env,
  platform = process.platform,
  execPath = process.execPath,
  isPackaged = false,
  appDataDir,
  storageName = "Erkinode",
  exists = fs.existsSync,
  readFile = (filePath) => fs.readFileSync(filePath, "utf8"),
  isDirectory = (filePath) => {
    try {
      return fs.statSync(filePath).isDirectory();
    } catch {
      return false;
    }
  },
} = {}) {
  if (!isPackaged && env.ERKINODE_TEST_MODE === "1" && env.ERKINODE_TEST_DATA) {
    return {
      mode: "test",
      userDataDir: path.resolve(env.ERKINODE_TEST_DATA),
      explicit: true,
    };
  }
  if (typeof env.ERKINODE_DATA_DIR === "string" && env.ERKINODE_DATA_DIR.trim()) {
    const customDir = env.ERKINODE_DATA_DIR.trim();
    if (!path.isAbsolute(customDir)) {
      throw new Error(
        "ERKINODE_DATA_DIR must be an absolute path.",
      );
    }
    return {
      mode: "custom",
      userDataDir: path.resolve(customDir),
      explicit: true,
    };
  }
  if (
    typeof env.PORTABLE_EXECUTABLE_DIR === "string" &&
    env.PORTABLE_EXECUTABLE_DIR.trim()
  ) {
    return {
      mode: "portable",
      userDataDir: path.join(
        path.resolve(env.PORTABLE_EXECUTABLE_DIR.trim()),
        `${storageName}-data`,
      ),
      explicit: true,
    };
  }
  if (isPackaged) {
    const baseDir = appBaseDirectory({ platform, execPath, env });
    const configPath = path.join(baseDir, PORTABLE_CONFIG);
    if (exists(configPath)) {
      return {
        mode: "portable",
        userDataDir: readPortableConfig(
          configPath,
          baseDir,
          storageName,
          readFile,
        ),
        explicit: true,
      };
    }
    const markerPath = path.join(baseDir, PORTABLE_MARKER);
    const sidecarDir = path.join(baseDir, `${storageName}-data`);
    if (exists(markerPath) || isDirectory(sidecarDir)) {
      return {
        mode: "portable",
        userDataDir: sidecarDir,
        explicit: true,
      };
    }
  }
  return {
    mode: "standard",
    userDataDir: path.join(appDataDir, storageName),
    explicit: false,
  };
}

export function ensureExplicitStorageDirs(storage) {
  if (!storage || (storage.mode !== "portable" && storage.mode !== "custom"))
    return null;
  const userDataDir = storage.userDataDir;
  const sessionDataDir = path.join(userDataDir, "session");
  const crashDumpsDir = path.join(userDataDir, "crashes");
  const logsDir = path.join(userDataDir, "logs");
  for (const dir of [userDataDir, sessionDataDir, crashDumpsDir, logsDir]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const probe = path.join(userDataDir, `.write-test-${randomUUID()}`);
  fs.writeFileSync(probe, "", { mode: 0o600, flag: "wx" });
  fs.unlinkSync(probe);
  return { userDataDir, sessionDataDir, crashDumpsDir, logsDir };
}
