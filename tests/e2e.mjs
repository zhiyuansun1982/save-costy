import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "/Users/sunzhiyuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";

const appUrl = "http://127.0.0.1:4173";
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const billPath = resolve("1.xlsx");
const screenshotPath = "/private/tmp/wechat-ledger-overview.png";
const profilePath = await mkdtemp(join(tmpdir(), "wechat-ledger-e2e-"));
const consoleErrors = [];

function readResult(dialog) {
  return dialog.locator(".result-item").evaluateAll((items) => (
    Object.fromEntries(items.map((item) => [
      item.querySelector("span")?.textContent?.trim(),
      item.querySelector("strong")?.textContent?.trim(),
    ]))
  ));
}

async function openApp(context) {
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  await page.goto(appUrl, { waitUntil: "networkidle" });
  return page;
}

let context;

try {
  context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
  });

  let page = await openApp(context);
  await page.waitForSelector(".empty-card");
  console.log("empty-state:", await page.locator(".empty-card h2").textContent());

  let chooserPromise = page.waitForEvent("filechooser");
  await page.locator("#importTrigger").click();
  let chooser = await chooserPromise;
  await chooser.setFiles(billPath);
  await page.waitForSelector("#resultDialog[open]", { timeout: 20000 });
  const firstResult = await readResult(page.locator("#resultDialog"));
  console.log("first-import:", JSON.stringify(firstResult));
  await page.click("#resultClose");
  await page.waitForSelector(".data-import-page");
  console.log("pending-rows:", await page.locator(".pending-row").count());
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
  console.log("donut-segments:", await page.locator(".donut-segment").count());

  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
    overflowingPanels: [...document.querySelectorAll(".panel, .metric-card")]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.className),
    overviewColumnsAligned: (() => {
      const top = [...document.querySelectorAll(".overview-main-grid:not(.overview-lower-grid) > .panel")];
      const lower = [...document.querySelectorAll(".overview-lower-grid > .panel")];
      if (top.length !== 2 || lower.length !== 2) {
        return false;
      }
      const topLeft = top[0].getBoundingClientRect();
      const topRight = top[1].getBoundingClientRect();
      const lowerLeft = lower[0].getBoundingClientRect();
      const lowerRight = lower[1].getBoundingClientRect();
      return Math.abs(topLeft.left - lowerLeft.left) < 1
        && Math.abs(topLeft.width - lowerLeft.width) < 1
        && Math.abs(topRight.left - lowerRight.left) < 1
        && Math.abs(topRight.width - lowerRight.width) < 1;
    })(),
  }));
  console.log("layout:", JSON.stringify(layout));
  await page.screenshot({ path: screenshotPath, fullPage: true });

  await page.evaluate(async () => {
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
    const sample = state.transactions.find((transaction) => transaction.merchant === "欧亚");
    sample.categoryMain = "其他/待分类";
    sample.classificationSource = "pending";
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("app-state", "readwrite");
      transaction.objectStore("app-state").put(state, "primary");
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  });

  const totalBeforeReload = metrics[0]?.value;
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".data-import-page");
  await page.click('[data-view="overview"]');
  await page.waitForSelector(".metric-grid");
  const totalAfterReload = await page.locator(".metric-card .metric-value").first().textContent();
  console.log("reload-persisted:", totalBeforeReload === totalAfterReload.trim(), totalAfterReload.trim());
  console.log("stored-rules-recomputed:", (await page.locator(".metric-card .metric-value").nth(3).textContent()).trim());

  await page.click('[data-view="data"]');
  chooserPromise = page.waitForEvent("filechooser");
  await page.locator("#importTrigger").click();
  chooser = await chooserPromise;
  await chooser.setFiles(billPath);
  await page.waitForSelector("#resultDialog[open]", { timeout: 20000 });
  const secondResult = await readResult(page.locator("#resultDialog"));
  console.log("second-import:", JSON.stringify(secondResult));
  await page.click("#resultClose");
  await page.waitForSelector(".data-import-page");

  let classifiedMerchant = "";
  const firstPending = page.locator(".pending-row").filter({ hasText: "南少" });
  if (await firstPending.count()) {
    classifiedMerchant = (await firstPending.locator(".pending-main strong").textContent()).trim();
    await firstPending.locator(".pending-action").click();
    await page.waitForSelector("#editDialog[open]");
    await page.selectOption("#editMainCategory", "日用");
    await page.click("#editForm button[type=submit]");
    await page.waitForFunction(() => !document.querySelector("#editDialog")?.open);
    console.log("classified-pending:", classifiedMerchant);
  }

  const pendingAfterClassify = await page.locator(".pending-row").count();
  console.log("pending-rows-after-classify:", pendingAfterClassify);
  await page.click('[data-view="overview"]');
  await page.waitForSelector(".metric-grid");
  console.log("pending-metric-after-classify:", await page.locator(".metric-card .metric-value").nth(3).textContent());
  console.log("classified-name-removed:", !(await page.locator("#appContent").textContent()).includes(classifiedMerchant));

  await page.click("#settingsTrigger");
  await page.waitForSelector("#settingsDialog[open]");
  await page.fill("#thresholdInput", "50");
  console.log("settings-preview:", (await page.locator("#settingsPreview").textContent()).trim());
  await page.click("#settingsForm button[type=submit]");
  await page.waitForFunction(() => !document.querySelector("#settingsDialog")?.open);
  console.log("pending-metric-after-threshold:", await page.locator(".metric-card .metric-value").nth(3).textContent());
  await page.click('[data-action="toggle-ranking"]');
  console.log(
    "small-category-visible:",
    (await page.locator("#appContent").textContent()).includes("小额消费"),
  );
  await page.click('[data-action="toggle-ranking"]');

  await page.click('[data-view="data"]');
  await page.click('[data-action="open-batch"]');
  await page.waitForSelector("#batchDialog[open]");
  const deleteGroup = page.locator(".batch-group").filter({ hasText: "财务" }).first();
  await deleteGroup.locator("[data-delete-transaction]").click();
  await page.waitForFunction(() => document.querySelector("#batchUndoText")?.textContent.includes("已删除"));
  console.log("delete-record:", await page.locator("#dataNavBadge").textContent());
  await page.click("#batchUndoButton");
  await page.waitForFunction(() => document.querySelector("#batchList")?.textContent.includes("财务"));

  await page.click("#batchCategoryManageToggle");
  await page.fill("#newPrimaryName", "旅行装备");
  await page.click("#addPrimaryCategory");
  await page.waitForFunction(() => document.querySelector("#customCategoryList")?.textContent.includes("旅行装备"));
  await page.click("#batchCategoryManageToggle");

  let batchGroup = page.locator(".batch-group").filter({ hasText: "欧亚" }).first();
  await batchGroup.locator("[data-group-check]").check();
  console.log("batch-selected:", await page.locator("#batchSelectedCount").textContent());
  await page.click("#batchApply");
  await page.waitForFunction(() => !document.querySelector("#batchUndoBar")?.hidden);
  console.log("batch-apply-visible:", await page.locator("#batchUndoBar").isVisible());
  await page.click("#batchUndoButton");
  await page.waitForFunction(() => document.querySelector("#batchList")?.textContent.includes("欧亚"));

  batchGroup = page.locator(".batch-group").filter({ hasText: "欧亚" }).first();
  await batchGroup.locator("[data-group-check]").check();
  await page.click("#batchApply");
  await page.waitForFunction(() => !document.querySelector("#batchUndoBar")?.hidden);
  await page.click("#batchClose");
  await page.waitForFunction(() => !document.querySelector("#batchDialog")?.open);
  await page.click('[data-view="overview"]');
  await page.click('[data-action="toggle-ranking"]');
  console.log("custom-category-visible:", (await page.locator("#appContent").textContent()).includes("旅行装备"));
  await page.click('[data-action="toggle-ranking"]');

  await page.setViewportSize({ width: 1100, height: 900 });
  await page.waitForTimeout(150);
  const compactLayout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    overflowingPanels: [...document.querySelectorAll(".panel, .metric-card")]
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.className),
  }));
  console.log("compact-layout:", JSON.stringify(compactLayout));
  await page.click('[data-view="data"]');
  await page.click('[data-action="open-batch"]');
  await page.waitForSelector("#batchDialog[open]");
  const batchLayout = await page.evaluate(() => {
    const card = document.querySelector(".batch-modal-card").getBoundingClientRect();
    const layout = document.querySelector(".batch-layout");
    return {
      cardWidth: Math.round(card.width),
      cardLeft: Math.round(card.left),
      cardRight: Math.round(card.right),
      horizontalOverflow: layout.scrollWidth > layout.clientWidth + 1,
    };
  });
  console.log("batch-layout:", JSON.stringify(batchLayout));
  await page.click("#batchClose");
  await context.close();
  context = null;

  context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
  });
  page = await openApp(context);
  await page.waitForSelector(".data-import-page");
  console.log("classification-persisted:", !(await page.locator("#appContent").textContent()).includes(classifiedMerchant));
  await page.click('[data-view="overview"]');
  await page.waitForSelector(".metric-grid");
  console.log("restart-persisted:", await page.locator(".metric-card .metric-value").first().textContent());
  await page.click('[data-view="data"]');
  await page.click("#settingsTrigger");
  await page.waitForSelector("#settingsDialog[open]");
  console.log("threshold-persisted:", await page.inputValue("#thresholdInput"));
  await page.click("#settingsCancel");
  await page.click('[data-action="open-batch"]');
  await page.waitForSelector("#batchDialog[open]");
  await page.click("#batchCategoryManageToggle");
  console.log(
    "custom-category-persisted:",
    (await page.locator("#customCategoryList").textContent()).includes("旅行装备"),
  );
  await page.click("#batchClose");
  await page.click("#settingsTrigger");
  await page.waitForSelector("#settingsDialog[open]");
  await page.click("#openClearDialog");
  await page.waitForSelector("#clearDataDialog[open]");
  console.log("clear-summary:", (await page.locator("#clearDataSummary").textContent()).replace(/\s+/g, " ").trim());
  await page.click("#clearDataConfirm");
  await page.waitForSelector(".empty-card");
  console.log("clear-result:", await page.locator(".empty-card h2").textContent());
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".empty-card");
  console.log("clear-persisted:", await page.locator(".empty-card h2").textContent());
  console.log("console-errors:", JSON.stringify(consoleErrors));
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
