import { _electron as electron } from "playwright";
import { fixture } from "../tests/fixture.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const outDir = path.resolve(import.meta.dirname, "../docs/screenshots");
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "erkinode-shots-"));
const dataDir = path.join(tempRoot, "Erkinode-data");
const server = await fixture();

await fs.mkdir(path.join(server.root, "etc"), { recursive: true });
await fs.writeFile(
  path.join(server.root, "etc", "os-release"),
  'ID=ubuntu\nPRETTY_NAME="Ubuntu 24.04 LTS"\nVERSION_ID="24.04"\nID_LIKE=debian\n',
);
await fs.mkdir(path.join(server.root, "app"), { recursive: true });
await fs.writeFile(path.join(server.root, "docker-compose.yml"), "services:\n  web:\n    image: nginx:alpine\n");
await fs.writeFile(path.join(server.root, ".env.example"), "PORT=8000\n");

let desktop;
try {
  await fs.mkdir(outDir, { recursive: true });
  const env = {
    ...process.env,
    ERKINODE_TEST_MODE: "1",
    ERKINODE_TEST_DATA: dataDir,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  desktop = await electron.launch({
    args: ["."],
    env,
    timeout: 60000,
  });
  await desktop.evaluate(async ({ dialog }) => {
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    });
  });
  const page = await desktop.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Add host", exact: true }).waitFor();

  await page.evaluate(async (port) => {
    await window.erkinode.invoke("host:save", {
      name: "prod-web-01",
      address: "127.0.0.1",
      port,
      username: "tester",
      group: "Production",
      tags: ["web", "nginx"],
      favorite: true,
      color: "mint",
      auth: "password",
      password: "test-password",
    });
    await window.erkinode.invoke("host:save", {
      name: "staging-api",
      address: "10.0.12.8",
      port: 22,
      username: "deploy",
      group: "Staging",
      tags: ["api", "docker"],
      favorite: false,
      color: "blue",
      auth: "key",
    });
    await window.erkinode.invoke("host:save", {
      name: "db-replica-01",
      address: "10.0.14.21",
      port: 22,
      username: "postgres",
      group: "Production",
      tags: ["postgres"],
      favorite: true,
      color: "violet",
      auth: "agent",
    });
    await window.erkinode.invoke("snippet:save", {
      name: "Service status",
      command: "systemctl status nginx --no-pager",
    });
    await window.erkinode.invoke("snippet:save", {
      name: "Tail logs",
      command: "journalctl -u app -n 100 -f",
    });
  }, server.port);
  await page.reload();
  await page.getByText("prod-web-01", { exact: true }).waitFor();

  // Connect to prod-web-01 so Ubuntu icon & terminal are live.
  await page
    .locator(".host-card")
    .filter({ hasText: "prod-web-01" })
    .getByRole("button", { name: "SSH", exact: true })
    .click();
  await page
    .getByText("Secure connection", { exact: false })
    .waitFor({ timeout: 15000 });
  await page.locator(".terminal .xterm").waitFor();
  await page.waitForFunction(async () =>
    (await window.erkinode.invoke("state")).hosts.some(
      (host) => host.system?.id === "ubuntu",
    ),
  );

  // 1. Hosts view
  await page.getByRole("button", { name: "All hosts", exact: false }).click();
  await page.locator('.host-card svg[data-system-icon="ubuntu"]').waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, "hosts.png") });

  // 2. Terminal with URL and context menu open
  await page.getByRole("button", { name: "Connections", exact: false }).click();
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("python3 manage.py runserver");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Starting development server at http://127.0.0.1:8000/");
  await page.waitForTimeout(200);
  await page.locator(".terminal-view").click({
    button: "right",
    position: { x: 420, y: 210 },
  });
  await page.getByRole("menu").waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, "terminal-menu.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "detached" });

  // 3. SFTP view
  await page.getByRole("button", { name: "SFTP", exact: true }).click();
  await page
    .getByText("docker-compose.yml", { exact: true })
    .waitFor({ timeout: 10000 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, "sftp.png") });

  // 4. Settings -> Security & Data storage
  await page.getByRole("button", { name: "Settings", exact: false }).click();
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await page.getByRole("button", { name: "4 digits", exact: true }).click();
  await page.getByLabel("New PIN", { exact: true }).fill("4321");
  await page.getByLabel("Confirm PIN", { exact: true }).fill("4321");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("button", { name: "Lock now", exact: true }).waitFor();
  const closeToast = page.locator(".toast button");
  if (await closeToast.isVisible().catch(() => false)) {
    await closeToast.click();
    await page.locator(".toast").waitFor({ state: "detached" }).catch(() => {});
  }
  await page
    .getByRole("heading", { name: "Backups", exact: true })
    .scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("main, .content, .page")) {
      if (el.scrollHeight > el.clientHeight) el.scrollTop += 260;
    }
  });
  await page.waitForTimeout(250);
  // Keep machine-specific temporary paths out of the public documentation.
  await page.locator(".storage-path").evaluate((el) => {
    el.textContent = "/Users/demo/Erkinode-data";
  });
  await page.screenshot({ path: path.join(outDir, "settings-security.png") });

  console.log("Captured 4 clean demo screenshots in docs/screenshots/");
} finally {
  await desktop?.close();
  await server.close();
  await fs.rm(tempRoot, { recursive: true, force: true });
}
