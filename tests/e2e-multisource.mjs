import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "/Users/sunzhiyuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";

const appUrl = "http://127.0.0.1:4173";
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profilePath = await mkdtemp(join(tmpdir(), "wechat-ledger-multi-"));
const files = [
  resolve("微信一年.xlsx"),
  resolve("支付宝一年.csv"),
  resolve("银行一年.xls"),
];
const consoleErrors = [];
let context;

async function readResult(dialog) {
  return dialog.locator(".result-item").evaluateAll((items) => (
    Object.fromEntries(items.map((item) => [
      item.querySelector("span")?.textContent?.trim(),
      item.querySelector("strong")?.textContent?.trim(),
    ]))
  ));
}

async function importBill(page, filePath) {
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.locator("#importTrigger").click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(filePath);
  await page.waitForSelector("#resultDialog[open]", { timeout: 30000 });
  const result = await readResult(page.locator("#resultDialog"));
  await page.click("#resultClose");
  return result;
}

try {
  context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.goto(appUrl, { waitUntil: "networkidle" });

  for (const filePath of files) {
    const result = await importBill(page, filePath);
    console.log(filePath.split("/").at(-1), JSON.stringify(result));
  }

  await page.waitForSelector(".data-import-page");
  console.log(
    "classification-progress:",
    await page.locator(".classification-ring-value").textContent(),
  );
  await page.click('[data-view="overview"]');
  await page.waitForSelector(".metric-grid");
  const metrics = await page.locator(".metric-card").evaluateAll((cards) => (
    cards.map((card) => ({
      label: card.querySelector(".metric-head")?.textContent?.trim(),
      value: card.querySelector(".metric-value")?.textContent?.trim(),
      note: card.querySelector(".metric-note")?.textContent?.trim(),
    }))
  ));
  console.log("metrics:", JSON.stringify(metrics));
  console.log("legend:", (await page.locator(".legend-list").innerText()).replace(/\n/g, " | "));
  const collapsedRankingRows = await page.locator(".ranking-row").count();
  const rankingMoreText = await page.locator('[data-action="toggle-ranking"]').textContent();
  await page.click('[data-action="toggle-ranking"]');
  const expandedRankingRows = await page.locator(".ranking-row").count();
  console.log("category-ranking:", JSON.stringify({
    collapsedRankingRows,
    rankingMoreText: rankingMoreText.trim(),
    expandedRankingRows,
  }));
  await page.click('[data-action="toggle-ranking"]');

  const defaultTrendMonths = await page.locator(".trend-label").count();
  await page.click('[data-action="trend-range"][data-range="6"]');
  const sixTrendMonths = await page.locator(".trend-label").count();
  await page.click('[data-action="trend-range"][data-range="all"]');
  const allTrendMonths = await page.locator(".trend-label").count();
  const trendScrollable = await page.locator(".trend-scroll").evaluate(
    (element) => element.scrollWidth > element.clientWidth + 1,
  );
  console.log("trend-range:", JSON.stringify({
    defaultTrendMonths,
    sixTrendMonths,
    allTrendMonths,
    trendScrollable,
  }));
  await page.click('[data-action="trend-range"][data-range="12"]');

  const stored = await page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("local-wechat-ledger", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const transaction = database.transaction("app-state", "readonly");
      const request = transaction.objectStore("app-state").get("primary");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return {
      records: state.transactions.length,
      canonical: state.transactions.filter((transaction) => !transaction.duplicateOf).length,
      duplicates: state.transactions.filter((transaction) => transaction.duplicateOf).length,
      sources: Object.fromEntries(
        ["wechat", "alipay", "bank"].map((source) => [
          source,
          state.transactions.filter((transaction) => transaction.source === source).length,
        ]),
      ),
    };
  });
  console.log("stored:", JSON.stringify(stored));

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".data-import-page");
  await page.click('[data-view="overview"]');
  await page.waitForSelector(".metric-grid");
  console.log("reload:", await page.locator(".metric-card .metric-value").first().textContent());
  console.log("console-errors:", JSON.stringify(consoleErrors));
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
