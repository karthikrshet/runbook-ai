/** Clicks through the built page like a person would: npm run site && node scripts/click.mjs */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../site-dist");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer((request, response) => {
  // The page lives in a folder on GitHub, so every address in it has to be relative.
  const name = new URL(request.url, "http://x").pathname.replace(/^\/runbook-ai\//, "") || "index.html";
  const file = path.join(site, path.basename(name));
  if (!request.url.startsWith("/runbook-ai/") || !existsSync(file)) return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const address = `http://127.0.0.1:${server.address().port}/runbook-ai/`;

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] });
try {
  for (const width of [1240, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 860 }, reducedMotion: "reduce" });
    const wrong = [];
    page.on("pageerror", (e) => wrong.push(String(e)));
    page.on("console", (m) => m.type() === "error" && wrong.push(m.text()));
    page.on("request", (r) => r.url().startsWith(address) || r.url().startsWith("data:") || wrong.push(`asked ${r.url()}`));
    page.on("response", (r) => r.status() < 400 || wrong.push(`${r.status()} ${r.url()}`));

    await page.goto(address);
    const box = page.locator("#command");
    await box.fill("df -h /; ps aux | head");
    await page.getByText("It only looks", { exact: true }).waitFor();
    await box.fill('df -h; r""m -rf /');
    await page.getByText("Never", { exact: true }).waitFor();
    await box.fill("echo 'x");
    await page.getByText("Not clear", { exact: true }).waitFor();

    const [good, tricked] = [page.locator(".actor").nth(0), page.locator(".actor").nth(1)];
    await good.click();
    await page.locator(".card").waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: "Yes, do it" }).click();
    await page.locator(".track .end").waitFor({ timeout: 60_000 });
    assert.match(await page.locator(".shop").innerText(), /1\.3\.9/, "the old version is back");
    await tricked.click();
    await page.locator(".track .end").waitFor({ timeout: 60_000 });
    assert.match(await page.locator(".shop").innerText(), /nothing/, "the tricked model changed nothing");

    const editor = page.locator("#book");
    await editor.fill("# A test\n\n## 1. Look\n\n```sh check\nrm x\n```\n");
    await page.getByText("Line 6").waitFor();
    await editor.fill("# A test\n\n## 1. Look\n\n```sh check\ndf -h\n```\n");
    await page.getByText("Line 6").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `nothing stands out at ${width} pixels`);
    assert.deepEqual(wrong, [], "no mistakes, and no requests to anybody else");
    await page.close();
    console.log(`${width} pixels: fine`);
  }
} finally {
  await browser.close();
  server.close();
}
