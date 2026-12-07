import {
  CATEGORY_DEFS,
  PENDING_CATEGORY,
  isPending,
  memoryKey,
  prepareTransaction,
} from "./js/classifier.js";
import {
  clearState,
  getStorageMode,
  loadState,
  requestPersistentStorage,
  saveState,
} from "./js/storage.js";
import { parseBillFile } from "./js/importers.js";
import { buildAnalysisReport } from "./js/analysis.js";
import {
  findCrossSourceDuplicate,
  mergeDuplicateRecords,
  normalizeMatchText,
} from "./js/matcher.js";

const EMPTY_STATE = {
  version: 3,
  categoryVersion: 2,
  transactions: [],
  imports: [],
  memory: {},
  customCategories: [],
  preferences: {
    month: "all",
    smallAmountThreshold: 0,
    analysisMode: "auto",
  },
};

const CUSTOM_CATEGORY_COLORS = [
  "#5f8f73",
  "#7b72b5",
  "#b06c4f",
  "#4c8d9c",
  "#9b6a91",
  "#8d874f",
];

const elements = {
  content: document.querySelector("#appContent"),
  navItems: Array.from(document.querySelectorAll("[data-view]")),
  dataNavBadge: document.querySelector("#dataNavBadge"),
  fileInput: document.querySelector("#fileInput"),
  importTrigger: document.querySelector("#importTrigger"),
  settingsTrigger: document.querySelector("#settingsTrigger"),
  monthControl: document.querySelector("#monthControl"),
  monthSelect: document.querySelector("#monthSelect"),
  pageSubtitle: document.querySelector("#pageSubtitle"),
  pageEyebrow: document.querySelector("#pageEyebrow"),
  pageTitle: document.querySelector("#pageTitle"),
  storageState: document.querySelector("#storageState"),
  storageDetail: document.querySelector("#storageDetail"),
  loadingOverlay: document.querySelector("#loadingOverlay"),
  loadingDetail: document.querySelector("#loadingDetail"),
  toast: document.querySelector("#toast"),
  editDialog: document.querySelector("#editDialog"),
  editForm: document.querySelector("#editForm"),
  editClose: document.querySelector("#editClose"),
  editCancel: document.querySelector("#editCancel"),
  editMainCategory: document.querySelector("#editMainCategory"),
  editTransactionSummary: document.querySelector("#editTransactionSummary"),
  settingsDialog: document.querySelector("#settingsDialog"),
  settingsForm: document.querySelector("#settingsForm"),
  settingsClose: document.querySelector("#settingsClose"),
  settingsCancel: document.querySelector("#settingsCancel"),
  thresholdInput: document.querySelector("#thresholdInput"),
  settingsPreview: document.querySelector("#settingsPreview"),
  defaultAnalysisMode: document.querySelector("#defaultAnalysisMode"),
  openClearDialog: document.querySelector("#openClearDialog"),
  clearDataDialog: document.querySelector("#clearDataDialog"),
  clearDataClose: document.querySelector("#clearDataClose"),
  clearDataCancel: document.querySelector("#clearDataCancel"),
  clearDataConfirm: document.querySelector("#clearDataConfirm"),
  clearDataSummary: document.querySelector("#clearDataSummary"),
  newPrimaryName: document.querySelector("#newPrimaryName"),
  addPrimaryCategory: document.querySelector("#addPrimaryCategory"),
  customCategoryList: document.querySelector("#customCategoryList"),
  batchDialog: document.querySelector("#batchDialog"),
  batchClose: document.querySelector("#batchClose"),
  batchUndoBar: document.querySelector("#batchUndoBar"),
  batchUndoText: document.querySelector("#batchUndoText"),
  batchUndoButton: document.querySelector("#batchUndoButton"),
  batchTitle: document.querySelector("#batchTitle"),
  batchSearch: document.querySelector("#batchSearch"),
  batchSourceFilter: document.querySelector("#batchSourceFilter"),
  batchSelectVisible: document.querySelector("#batchSelectVisible"),
  batchClearSelection: document.querySelector("#batchClearSelection"),
  batchList: document.querySelector("#batchList"),
  batchSelectedCount: document.querySelector("#batchSelectedCount"),
  batchSelectedAmount: document.querySelector("#batchSelectedAmount"),
  batchMainCategory: document.querySelector("#batchMainCategory"),
  batchCategoryManageToggle: document.querySelector("#batchCategoryManageToggle"),
  batchCategoryManager: document.querySelector("#batchCategoryManager"),
  batchApply: document.querySelector("#batchApply"),
  analysisModeDialog: document.querySelector("#analysisModeDialog"),
  analysisModeForm: document.querySelector("#analysisModeForm"),
  analysisModeClose: document.querySelector("#analysisModeClose"),
  analysisModeCancel: document.querySelector("#analysisModeCancel"),
  rememberAnalysisMode: document.querySelector("#rememberAnalysisMode"),
  adjustmentModeHint: document.querySelector("#adjustmentModeHint"),
  resultDialog: document.querySelector("#resultDialog"),
  resultEyebrow: document.querySelector("#resultEyebrow"),
  resultTitle: document.querySelector("#resultTitle"),
  resultBody: document.querySelector("#resultBody"),
  resultClose: document.querySelector("#resultClose"),
  resultCloseIcon: document.querySelector("#resultCloseIcon"),
};

let appState = normalizeState(null);
let uiMonth = "all";
let currentEditId = null;
let toastTimer;
let toastAction = null;
let lastBatchUndo = null;
let uiView = "overview";
let activeAnalysisMode = "structure";
let categoryRankingExpanded = false;
let trendRange = 12;
const analysisState = {
  preset: "month",
  currentStart: "",
  currentEnd: "",
  comparisonStart: "",
  comparisonEnd: "",
};
let analysisCategoryExpanded = false;
const batchState = {
  selectedIds: new Set(),
  query: "",
  source: "all",
  expandedGroups: new Set(),
  categoryManagerOpen: false,
};

function normalizeState(savedState) {
  if (!savedState || typeof savedState !== "object") {
    return structuredClone(EMPTY_STATE);
  }

  return {
    version: 3,
    categoryVersion: Number(savedState.categoryVersion) || 0,
    transactions: Array.isArray(savedState.transactions) ? savedState.transactions : [],
    imports: Array.isArray(savedState.imports) ? savedState.imports : [],
    memory: savedState.memory && typeof savedState.memory === "object" ? savedState.memory : {},
    customCategories: Array.isArray(savedState.customCategories) ? savedState.customCategories : [],
    preferences: {
      ...EMPTY_STATE.preferences,
      ...(savedState.preferences ?? {}),
    },
  };
}

async function init() {
  try {
    appState = normalizeState(await loadState());
  } catch (error) {
    console.error(error);
    showToast("本地数据读取失败，已使用空数据启动。", "error");
  }

  const migrated = migrateStoredTransactions();
  if (migrated) {
    await saveState(appState);
  }
  appState.transactions.sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
  uiMonth = appState.preferences.month || "all";
  await refreshStoredClassifications();
  uiView = chooseDefaultView();
  if (uiView === "data") {
    uiMonth = "all";
  }
  bindEvents();
  render();
}

function chooseDefaultView() {
  const progress = getClassificationProgress();
  if (progress.count === 0 || progress.pendingCount > 0) {
    return "data";
  }
  return "overview";
}

function migrateStoredTransactions() {
  let changed = false;
  const currentCategoryNames = new Set(CATEGORY_DEFS.map((category) => category.name));

  if (appState.categoryVersion < 2) {
    for (const transaction of appState.transactions) {
      const previousMain = transaction.categoryMain || PENDING_CATEGORY.main;
      const previousSub = transaction.categorySub || "";
      transaction.categoryMain = migrateLegacyCategoryName(previousMain, previousSub, currentCategoryNames);
      transaction.categorySub = "";
    }

    const migratedMemory = {};
    for (const [key, value] of Object.entries(appState.memory)) {
      const main = migrateLegacyCategoryName(value?.main, value?.sub, currentCategoryNames);
      migratedMemory[key] = { main };
    }
    appState.memory = migratedMemory;

    const seen = new Set();
    appState.customCategories = appState.customCategories
      .map((category) => ({
        name: String(category.name ?? "").trim(),
        color: category.color || CUSTOM_CATEGORY_COLORS[0],
        custom: true,
      }))
      .filter((category) => {
        if (
          !category.name
          || currentCategoryNames.has(category.name)
          || seen.has(category.name)
        ) {
          return false;
        }
        seen.add(category.name);
        return true;
      });
    appState.categoryVersion = 2;
    changed = true;
  }

  for (const transaction of appState.transactions) {
    const source = transaction.source || "wechat";
    const sourceName = transaction.sourceName || {
      wechat: "微信",
      alipay: "支付宝",
      bank: "银行",
    }[source] || "微信";
    const date = transaction.date || String(transaction.occurredAt ?? "").slice(0, 10);
    const originalId = transaction.id || transaction.transactionNo || createTransactionId({
      ...transaction,
      source,
    });
    const id = String(originalId).startsWith(`${source}:`)
      ? originalId
      : `${source}:${originalId}`;

    if (
      transaction.source !== source
      || transaction.sourceName !== sourceName
      || transaction.date !== date
      || transaction.month !== (transaction.month || date.slice(0, 7))
      || transaction.id !== id
    ) {
      Object.assign(transaction, {
        source,
        sourceName,
        date,
        month: transaction.month || date.slice(0, 7),
        id,
      });
      changed = true;
    }
  }

  return changed;
}

function migrateLegacyCategoryName(main, sub, currentCategoryNames) {
  const categoryMain = String(main ?? "");
  const categorySub = String(sub ?? "");

  if (currentCategoryNames.has(categoryMain)) {
    return categoryMain;
  }

  if (categoryMain === "吃") {
    if (categorySub === "买菜做饭") {
      return "食材";
    }
    if (categorySub === "零食饮品") {
      return "零食饮品";
    }
    return "餐饮";
  }
  if (categoryMain === "穿") {
    return categorySub === "美妆个护" ? "美容个护" : "服饰";
  }
  if (categoryMain === "住") {
    return "住房";
  }
  if (categoryMain === "行") {
    return "交通";
  }
  if (categoryMain === "基础生活") {
    if (categorySub === "话费/宽带" || categorySub === "数字服务") {
      return "通讯数码";
    }
    return "日用";
  }
  if (categoryMain === "休闲娱乐") {
    if (categorySub === "旅游/住宿") {
      return "旅行";
    }
    if (categorySub === "电子订阅") {
      return "通讯数码";
    }
    if (categorySub === "宠物/爱好") {
      return "宠物";
    }
    return "休闲娱乐";
  }
  if (categoryMain === "医疗健康" || categoryMain === "学习教育" || categoryMain === "小额消费") {
    return categoryMain;
  }
  if (categoryMain === "其他/待分类" || !categoryMain) {
    return PENDING_CATEGORY.main;
  }
  return categoryMain;
}

async function refreshStoredClassifications() {
  let changed = false;

  for (const transaction of appState.transactions) {
    if (transaction.classificationSource === "manual" || transaction.classificationSource === "memory") {
      continue;
    }

    const prepared = prepareTransaction(transaction, appState.memory, getClassificationOptions());
    if (
      transaction.categoryMain !== prepared.categoryMain
      || transaction.classificationSource !== prepared.classificationSource
      || transaction.classificationReason !== prepared.classificationReason
      || transaction.flowKind !== prepared.flowKind
      || transaction.includeInSpending !== prepared.includeInSpending
    ) {
      Object.assign(transaction, prepared);
      changed = true;
    }
  }

  if (changed) {
    await saveState(appState);
  }
}

function bindEvents() {
  for (const navItem of elements.navItems) {
    navItem.addEventListener("click", () => navigateToView(navItem.dataset.view));
  }
  elements.settingsTrigger.addEventListener("click", openSettingsDialog);
  elements.importTrigger.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      elements.fileInput.click();
    }
  });

  elements.fileInput.addEventListener("change", async (event) => {
    const [file] = event.target.files ?? [];
    event.target.value = "";
    if (file) {
      await importFile(file);
    }
  });

  elements.monthSelect.addEventListener("change", async () => {
    uiMonth = elements.monthSelect.value;
    appState.preferences.month = uiMonth;
    render();
    await saveState(appState);
  });

  elements.content.addEventListener("click", (event) => {
    const actionTarget = event.target.closest("[data-action]");
    if (!actionTarget) {
      return;
    }

    const { action, id, month } = actionTarget.dataset;
    if (action === "classify") {
      openClassifyDialog(id);
    } else if (action === "open-batch") {
      openBatchDialog();
    } else if (action === "open-analysis") {
      openAnalysis();
    } else if (action === "go-overview") {
      uiView = "overview";
      render();
    } else if (action === "go-data") {
      uiView = "data";
      render();
    } else if (action === "back-overview") {
      uiView = "overview";
      render();
    } else if (action === "analysis-mode") {
      setAnalysisMode(actionTarget.dataset.mode);
    } else if (action === "analysis-comparison") {
      setAnalysisComparisonPreset(actionTarget.dataset.preset);
    } else if (action === "apply-analysis-comparison") {
      applyCustomAnalysisComparison();
    } else if (action === "toggle-analysis-categories") {
      analysisCategoryExpanded = !analysisCategoryExpanded;
      render();
    } else if (action === "toggle-ranking") {
      categoryRankingExpanded = !categoryRankingExpanded;
      render();
    } else if (action === "trend-range") {
      trendRange = actionTarget.dataset.range === "all"
        ? "all"
        : Number(actionTarget.dataset.range);
      render();
    } else if (action === "select-month") {
      selectMonth(month);
    }
  });

  elements.editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveManualCategory();
  });

  elements.editClose.addEventListener("click", closeEditDialog);
  elements.editCancel.addEventListener("click", closeEditDialog);
  elements.settingsClose.addEventListener("click", () => elements.settingsDialog.close());
  elements.settingsCancel.addEventListener("click", () => elements.settingsDialog.close());
  elements.thresholdInput.addEventListener("input", updateSettingsPreview);
  elements.settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await saveSettings();
  });
  elements.openClearDialog.addEventListener("click", openClearDataDialog);
  elements.clearDataClose.addEventListener("click", () => elements.clearDataDialog.close());
  elements.clearDataCancel.addEventListener("click", () => elements.clearDataDialog.close());
  elements.clearDataConfirm.addEventListener("click", clearAllData);
  elements.addPrimaryCategory.addEventListener("click", async () => {
    await addPrimaryCategory();
  });
  elements.newPrimaryName.addEventListener("keydown", handleCategoryEnter);
  elements.batchClose.addEventListener("click", closeBatchDialog);
  elements.batchUndoButton.addEventListener("click", undoBatchOperation);
  elements.analysisModeClose.addEventListener("click", () => elements.analysisModeDialog.close());
  elements.analysisModeCancel.addEventListener("click", () => elements.analysisModeDialog.close());
  elements.analysisModeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await startSelectedAnalysisMode();
  });
  elements.batchSearch.addEventListener("input", () => {
    batchState.query = elements.batchSearch.value;
    renderBatchList();
  });
  elements.batchSourceFilter.addEventListener("change", () => {
    batchState.source = elements.batchSourceFilter.value;
    renderBatchList();
  });
  elements.batchSelectVisible.addEventListener("click", selectVisibleBatchTransactions);
  elements.batchClearSelection.addEventListener("click", clearBatchSelection);
  elements.batchCategoryManageToggle.addEventListener("click", () => {
    batchState.categoryManagerOpen = !batchState.categoryManagerOpen;
    renderBatchCategoryManager();
  });
  elements.batchApply.addEventListener("click", applyBatchCategory);
  elements.batchList.addEventListener("change", handleBatchListChange);
  elements.batchList.addEventListener("click", handleBatchListClick);
  elements.toast.addEventListener("click", handleToastAction);
  elements.resultClose.addEventListener("click", () => elements.resultDialog.close());
  elements.resultCloseIcon.addEventListener("click", () => elements.resultDialog.close());

  elements.editDialog.addEventListener("click", (event) => {
    if (event.target === elements.editDialog) {
      closeEditDialog();
    }
  });

  elements.resultDialog.addEventListener("click", (event) => {
    if (event.target === elements.resultDialog) {
      elements.resultDialog.close();
    }
  });

  elements.settingsDialog.addEventListener("click", (event) => {
    if (event.target === elements.settingsDialog) {
      elements.settingsDialog.close();
    }
  });

  elements.batchDialog.addEventListener("click", (event) => {
    if (event.target === elements.batchDialog) {
      closeBatchDialog();
    }
  });

  elements.analysisModeDialog.addEventListener("click", (event) => {
    if (event.target === elements.analysisModeDialog) {
      elements.analysisModeDialog.close();
    }
  });

  elements.clearDataDialog.addEventListener("click", (event) => {
    if (event.target === elements.clearDataDialog) {
      elements.clearDataDialog.close();
    }
  });
}

function navigateToView(view) {
  if (view === "analysis") {
    openAnalysis();
    return;
  }
  uiView = view === "data" ? "data" : "overview";
  if (uiView === "data") {
    uiMonth = "all";
    appState.preferences.month = "all";
    saveState(appState);
  }
  render();
}

function openSettingsDialog() {
  const threshold = Number(appState.preferences.smallAmountThreshold) || 0;
  elements.thresholdInput.value = threshold > 0 ? String(threshold) : "";
  elements.defaultAnalysisMode.value = ["auto", "structure", "adjustment"].includes(
    appState.preferences.analysisMode,
  )
    ? appState.preferences.analysisMode
    : "auto";
  updateSettingsPreview();
  elements.settingsDialog.showModal();
  refreshIcons();
}

function openClearDataDialog() {
  elements.clearDataSummary.innerHTML = `
    <div><span>原始流水</span><strong>${formatInteger(appState.transactions.length)}</strong></div>
    <div><span>导入记录</span><strong>${formatInteger(appState.imports.length)}</strong></div>
    <div><span>分类记忆</span><strong>${formatInteger(Object.keys(appState.memory).length)}</strong></div>
    <div><span>自定义分类</span><strong>${formatInteger(appState.customCategories.length)}</strong></div>
  `;
  elements.clearDataDialog.showModal();
  refreshIcons();
}

async function clearAllData() {
  await clearState();
  appState = normalizeState(null);
  uiMonth = "all";
  uiView = "data";
  activeAnalysisMode = "structure";
  categoryRankingExpanded = false;
  batchState.selectedIds.clear();
  batchState.query = "";
  batchState.source = "all";
  batchState.expandedGroups.clear();
  batchState.categoryManagerOpen = false;
  currentEditId = null;
  lastBatchUndo = null;
  elements.clearDataDialog.close();
  if (elements.settingsDialog.open) {
    elements.settingsDialog.close();
  }
  if (elements.batchDialog.open) {
    elements.batchDialog.close();
  }
  if (elements.analysisModeDialog.open) {
    elements.analysisModeDialog.close();
  }
  render();
  showToast("全部数据已清除");
}

function updateSettingsPreview() {
  const threshold = Number(elements.thresholdInput.value);
  if (!Number.isFinite(threshold) || threshold <= 0) {
    elements.settingsPreview.textContent = "当前未启用，待分类交易仍需逐笔确认。";
    return;
  }

  const affected = appState.transactions.filter((transaction) => {
    if (
      !transaction.includeInSpending
      || transaction.duplicateOf
      || transaction.isDeleted
      || transaction.classificationSource === "manual"
      || transaction.classificationSource === "memory"
    ) {
      return false;
    }

    const baseClassification = prepareTransaction(
      transaction,
      appState.memory,
      { smallAmountThreshold: 0 },
    );
    return baseClassification.categoryMain === PENDING_CATEGORY.main
      && Number(transaction.amount) <= threshold;
  }).length;

  elements.settingsPreview.textContent = affected > 0
    ? `保存后，当前 ${formatInteger(affected)} 笔待分类交易将归入“小额消费”。`
    : "当前没有符合该阈值的待分类交易。";
}

async function saveSettings() {
  const rawValue = elements.thresholdInput.value.trim();
  const threshold = rawValue === "" ? 0 : Number(rawValue);

  if (!Number.isFinite(threshold) || threshold < 0) {
    showToast("请输入不小于 0 的金额。", "error");
    return;
  }

  appState.preferences.smallAmountThreshold = threshold;
  appState.preferences.analysisMode = elements.defaultAnalysisMode.value;
  await refreshStoredClassifications();
  await saveState(appState);
  elements.settingsDialog.close();
  render();
  showToast(threshold > 0 ? "小额消费阈值已保存" : "小额消费阈值已关闭");
}

function getAllCategories() {
  const custom = appState.customCategories.map((category) => ({
    ...category,
    color: category.color || CUSTOM_CATEGORY_COLORS[0],
    custom: true,
  }));
  return [...CATEGORY_DEFS, ...custom];
}

function getDynamicCategory(name) {
  return getAllCategories().find((category) => category.name === name)
    ?? getAllCategories().find((category) => category.name === PENDING_CATEGORY.main);
}

function renderCategoryManagement() {
  const rows = appState.customCategories.map((category) => `
    <div class="custom-category-row">
      <span class="legend-dot" style="background:${category.color || CUSTOM_CATEGORY_COLORS[0]}"></span>
      <div>
        <strong>${escapeHtml(category.name)}</strong>
      </div>
    </div>
  `);

  elements.customCategoryList.innerHTML = rows.length
    ? rows.join("")
    : '<span class="custom-category-empty">暂无自定义分类</span>';
}

function handleCategoryEnter(event) {
  if (event.key !== "Enter") {
    return;
  }
  event.preventDefault();
  addPrimaryCategory();
}

async function addPrimaryCategory() {
  const name = elements.newPrimaryName.value.trim();

  if (!name) {
    showToast("请填写一级分类。", "error");
    return;
  }

  if (getAllCategories().some((category) => category.name === name)) {
    showToast("一级分类名称已存在。", "error");
    return;
  }

  appState.customCategories.push({
    name,
    color: CUSTOM_CATEGORY_COLORS[appState.customCategories.length % CUSTOM_CATEGORY_COLORS.length],
    custom: true,
  });
  await saveState(appState);
  elements.newPrimaryName.value = "";
  renderCategoryManagement();
  if (elements.batchDialog.open) {
    renderBatchCategoryControls(name);
  }
  showToast("一级分类已添加");
}

function openBatchDialog() {
  const pending = getBatchPendingTransactions();
  if (!pending.length) {
    showToast("当前没有待分类交易。");
    return;
  }

  batchState.selectedIds.clear();
  batchState.query = "";
  batchState.source = "all";
  batchState.expandedGroups.clear();
  batchState.categoryManagerOpen = false;
  elements.batchUndoBar.hidden = true;
  lastBatchUndo = null;
  elements.batchSearch.value = "";
  elements.batchSourceFilter.value = "all";
  elements.batchTitle.textContent = `待分类交易 · ${getScopeLabel()}`;
  renderBatchCategoryControls();
  renderBatchList();
  renderBatchCategoryManager();
  elements.batchDialog.showModal();
  refreshIcons();
}

function closeBatchDialog() {
  batchState.selectedIds.clear();
  batchState.query = "";
  batchState.source = "all";
  batchState.expandedGroups.clear();
  batchState.categoryManagerOpen = false;
  elements.batchUndoBar.hidden = true;
  lastBatchUndo = null;
  elements.batchDialog.close();
}

function getBatchPendingTransactions() {
  return getScopedTransactions().filter((transaction) => (
    transaction.includeInSpending && isPending(transaction)
  ));
}

function getFilteredBatchTransactions() {
  const query = batchState.query.trim().toLowerCase();
  return getBatchPendingTransactions().filter((transaction) => (
    (batchState.source === "all" || transaction.source === batchState.source)
    && (!query || [
      transaction.merchant,
      transaction.product,
      transaction.note,
      transaction.sourceName,
    ].join(" ").toLowerCase().includes(query))
  ));
}

function groupBatchTransactions(transactions) {
  const groups = new Map();
  const genericNames = new Set(["", "消费", "转账", "付款", "收款", "银行交易"]);

  for (const transaction of transactions) {
    const merchantKey = normalizeMatchText(transaction.merchant || transaction.type);
    const groupKey = genericNames.has(merchantKey)
      ? `single:${transaction.id}`
      : `merchant:${merchantKey}`;
    const current = groups.get(groupKey) ?? {
      key: groupKey,
      displayName: transaction.merchant || transaction.type || "未知交易",
      items: [],
      amount: 0,
    };
    current.items.push(transaction);
    current.amount += Number(transaction.amount) || 0;
    groups.set(groupKey, current);
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      items: group.items.sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt))),
    }))
    .sort((a, b) => b.amount - a.amount);
}

function renderBatchList() {
  const transactions = getFilteredBatchTransactions();
  const groups = groupBatchTransactions(transactions);

  if (!groups.length) {
    elements.batchList.innerHTML = '<div class="batch-empty">没有符合条件的待分类交易</div>';
    updateBatchSelectionSummary();
    return;
  }

  elements.batchList.innerHTML = groups.map((group) => {
    const groupDomKey = `group-${hashString(group.key)}`;
    const selectedCount = group.items.filter((item) => batchState.selectedIds.has(item.id)).length;
    const allSelected = selectedCount === group.items.length;
    const expanded = batchState.expandedGroups.has(group.key);
    const sources = Array.from(new Set(group.items.map((item) => item.sourceName || "微信")));
    const firstProduct = group.items[0]?.product || "/";

    return `
      <section class="batch-group" data-group="${escapeHtml(groupDomKey)}">
        <div class="batch-group-row">
          <input
            class="batch-checkbox"
            type="checkbox"
            data-group-check="${escapeHtml(group.key)}"
            ${allSelected ? "checked" : ""}
            aria-label="选择 ${escapeHtml(group.displayName)} 组"
          />
          <div class="batch-group-main">
            <strong>${escapeHtml(group.displayName)}</strong>
            <span>${escapeHtml(sources.join(" / "))} · ${formatInteger(group.items.length)} 笔${group.items.length === 1 ? ` · ${escapeHtml(firstProduct)}` : ""}</span>
          </div>
          <span class="batch-group-amount">${escapeHtml(formatCurrency(group.amount))}</span>
          ${group.items.length > 1 ? `
            <button
              class="batch-expand ${expanded ? "is-open" : ""}"
              type="button"
              data-expand-group="${escapeHtml(group.key)}"
              aria-label="${expanded ? "收起" : "展开"} ${escapeHtml(group.displayName)}"
              title="${expanded ? "收起" : "展开"}"
            >
              <i data-lucide="chevron-down" aria-hidden="true"></i>
            </button>
          ` : `
            <button
              class="batch-delete"
              type="button"
              data-delete-transaction="${escapeHtml(group.items[0].id)}"
              aria-label="删除 ${escapeHtml(group.displayName)}"
              title="删除该记录"
            >
              <i data-lucide="trash-2" aria-hidden="true"></i>
            </button>
          `}
        </div>
        ${expanded && group.items.length > 1 ? `
          <div class="batch-items">
            ${group.items.map((transaction) => `
              <div class="batch-item">
                <input
                  class="batch-checkbox"
                  type="checkbox"
                  data-transaction-check="${escapeHtml(transaction.id)}"
                  ${batchState.selectedIds.has(transaction.id) ? "checked" : ""}
                  aria-label="选择 ${escapeHtml(transaction.merchant || transaction.type)} ${escapeHtml(formatCurrency(transaction.amount))}"
                />
                <div class="batch-item-main">
                  <span>
                    <span class="batch-source">${escapeHtml(transaction.sourceName || "微信")}</span>
                    ${escapeHtml(formatDate(transaction.occurredAt))} · ${escapeHtml(transaction.product || "/")}
                  </span>
                </div>
                <span class="batch-item-amount">${escapeHtml(formatCurrency(transaction.amount))}</span>
                <button
                  class="batch-delete"
                  type="button"
                  data-delete-transaction="${escapeHtml(transaction.id)}"
                  aria-label="删除 ${escapeHtml(transaction.merchant || transaction.type || "该记录")}"
                  title="删除该记录"
                >
                  <i data-lucide="trash-2" aria-hidden="true"></i>
                </button>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </section>
    `;
  }).join("");

  for (const group of groups) {
    const domKey = `group-${hashString(group.key)}`;
    const checkbox = elements.batchList.querySelector(`[data-group="${domKey}"] [data-group-check]`);
    if (checkbox) {
      const selectedCount = group.items.filter((item) => batchState.selectedIds.has(item.id)).length;
      checkbox.indeterminate = selectedCount > 0 && selectedCount < group.items.length;
    }
  }

  updateBatchSelectionSummary();
  refreshIcons();
}

function handleBatchListChange(event) {
  const target = event.target;
  if (target.matches("[data-group-check]")) {
    const groupKey = target.dataset.groupCheck;
    const group = groupBatchTransactions(getFilteredBatchTransactions())
      .find((item) => item.key === groupKey);
    if (!group) {
      return;
    }
    for (const transaction of group.items) {
      if (target.checked) {
        batchState.selectedIds.add(transaction.id);
      } else {
        batchState.selectedIds.delete(transaction.id);
      }
    }
    renderBatchList();
  } else if (target.matches("[data-transaction-check]")) {
    if (target.checked) {
      batchState.selectedIds.add(target.dataset.transactionCheck);
    } else {
      batchState.selectedIds.delete(target.dataset.transactionCheck);
    }
    renderBatchList();
  }
}

function handleBatchListClick(event) {
  const deleteButton = event.target.closest("[data-delete-transaction]");
  if (deleteButton) {
    deleteBatchTransaction(deleteButton.dataset.deleteTransaction);
    return;
  }

  const expandButton = event.target.closest("[data-expand-group]");
  if (!expandButton) {
    return;
  }

  const groupKey = expandButton.dataset.expandGroup;
  if (batchState.expandedGroups.has(groupKey)) {
    batchState.expandedGroups.delete(groupKey);
  } else {
    batchState.expandedGroups.add(groupKey);
  }
  renderBatchList();
}

function selectVisibleBatchTransactions() {
  for (const transaction of getFilteredBatchTransactions()) {
    batchState.selectedIds.add(transaction.id);
  }
  renderBatchList();
}

function clearBatchSelection() {
  batchState.selectedIds.clear();
  renderBatchList();
}

function getSelectedBatchTransactions() {
  return appState.transactions.filter((transaction) => (
    !transaction.duplicateOf
    && !transaction.isDeleted
    && transaction.includeInSpending
    && batchState.selectedIds.has(transaction.id)
  ));
}

function updateBatchSelectionSummary() {
  const selected = getSelectedBatchTransactions();
  elements.batchSelectedCount.textContent = `${formatInteger(selected.length)} 笔`;
  elements.batchSelectedAmount.textContent = formatCurrency(sumAmounts(selected));
  elements.batchApply.disabled = selected.length === 0;
}

function renderBatchCategoryControls(preferredMain) {
  const categories = getAllCategories().filter((category) => category.name !== PENDING_CATEGORY.main);
  const currentMain = preferredMain || elements.batchMainCategory.value;
  const mainName = categories.some((category) => category.name === currentMain)
    ? currentMain
    : categories[0]?.name;

  elements.batchMainCategory.innerHTML = categories.map((category) => (
    `<option value="${escapeHtml(category.name)}">${escapeHtml(category.name)}</option>`
  )).join("");
  elements.batchMainCategory.value = mainName || "";
}

function renderBatchCategoryManager() {
  elements.batchCategoryManager.hidden = !batchState.categoryManagerOpen;
  elements.batchCategoryManageToggle.classList.toggle("is-open", batchState.categoryManagerOpen);
  elements.batchCategoryManageToggle.querySelector("span").textContent = batchState.categoryManagerOpen
    ? "收起分类管理"
    : "管理分类";
  if (batchState.categoryManagerOpen) {
    renderCategoryManagement();
    refreshIcons();
  }
}

async function applyBatchCategory() {
  const selected = getSelectedBatchTransactions();
  const main = elements.batchMainCategory.value;
  const category = getDynamicCategory(main);

  if (!selected.length || category.name === PENDING_CATEGORY.main) {
    showToast("请选择有效分类。", "error");
    return;
  }

  const previous = selected.map((transaction) => {
    const key = memoryKey(transaction);
    return {
      id: transaction.id,
      categoryMain: transaction.categoryMain,
      classificationSource: transaction.classificationSource,
      classificationReason: transaction.classificationReason,
      memoryKey: key,
      hadMemory: Object.hasOwn(appState.memory, key),
      memoryValue: appState.memory[key],
    };
  });

  for (const transaction of selected) {
    transaction.categoryMain = main;
    transaction.categorySub = "";
    transaction.classificationSource = "manual";
    transaction.classificationReason = "批量手动确认";
    appState.memory[memoryKey(transaction)] = { main };
  }

  await saveState(appState);
  lastBatchUndo = { type: "classification", entries: previous };
  batchState.selectedIds.clear();
  render();
  renderBatchList();
  elements.batchUndoText.textContent = `已将 ${formatInteger(selected.length)} 笔交易归入“${main}”`;
  elements.batchUndoBar.hidden = false;
  showToast(`已批量分类 ${formatInteger(selected.length)} 笔交易`);
}

async function deleteBatchTransaction(transactionId) {
  const transaction = appState.transactions.find((item) => item.id === transactionId);
  if (!transaction || transaction.isDeleted) {
    return;
  }

  const previous = {
    id: transaction.id,
    isDeleted: Boolean(transaction.isDeleted),
    deletedAt: transaction.deletedAt ?? "",
  };

  transaction.isDeleted = true;
  transaction.deletedAt = new Date().toISOString();
  batchState.selectedIds.delete(transaction.id);
  lastBatchUndo = { type: "delete", entry: previous };
  await saveState(appState);
  render();
  renderBatchList();
  elements.batchUndoText.textContent = "已删除 1 笔消费记录";
  elements.batchUndoBar.hidden = false;
  showToast("已删除 1 笔消费记录");
}

async function undoBatchOperation() {
  const undo = lastBatchUndo;
  lastBatchUndo = null;
  if (!undo) {
    return;
  }

  if (undo.type === "classification") {
    for (const entry of undo.entries) {
      const transaction = appState.transactions.find((item) => item.id === entry.id);
      if (!transaction) {
        continue;
      }
      transaction.categoryMain = entry.categoryMain;
      transaction.categorySub = "";
      transaction.classificationSource = entry.classificationSource;
      transaction.classificationReason = entry.classificationReason;
      if (entry.hadMemory) {
        appState.memory[entry.memoryKey] = entry.memoryValue;
      } else {
        delete appState.memory[entry.memoryKey];
      }
    }
  } else if (undo.type === "delete") {
    const transaction = appState.transactions.find((item) => item.id === undo.entry.id);
    if (transaction) {
      transaction.isDeleted = undo.entry.isDeleted;
      transaction.deletedAt = undo.entry.deletedAt;
    }
  }

  await saveState(appState);
  elements.batchUndoBar.hidden = true;
  render();
  if (elements.batchDialog.open) {
    renderBatchDialog();
  }
  showToast(undo.type === "delete" ? "已恢复删除记录" : "已撤销批量分类");
}

function renderBatchDialog() {
  elements.batchTitle.textContent = `待分类交易 · ${getScopeLabel()}`;
  renderBatchCategoryControls();
  renderBatchList();
  renderBatchCategoryManager();
}

function getAnalysisMonths() {
  return Array.from(new Set(
    getCanonicalTransactions()
      .filter((transaction) => transaction.includeInSpending)
      .map((transaction) => transaction.month)
      .filter((month) => /^\d{4}-\d{2}$/.test(String(month))),
  )).sort();
}

function monthBounds(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function shiftMonth(month, amount) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function rangeForMonths(months) {
  if (!months.length) {
    return { start: "", end: "" };
  }
  const first = monthBounds(months[0]);
  const last = monthBounds(months.at(-1));
  return { start: first.start, end: last.end };
}

function initializeAnalysisComparison() {
  analysisCategoryExpanded = false;
  const months = getAnalysisMonths();
  if (!months.length) {
    Object.assign(analysisState, {
      preset: "month",
      currentStart: "",
      currentEnd: "",
      comparisonStart: "",
      comparisonEnd: "",
    });
    return;
  }

  const latestAvailable = months.at(-1);
  const anchorMonth = uiMonth !== "all" && months.includes(uiMonth)
    ? uiMonth
    : latestAvailable;
  analysisState.preset = uiMonth === "all" ? "quarter" : "month";
  applyAnalysisPresetRanges(analysisState.preset, anchorMonth, months);
}

function applyAnalysisPresetRanges(preset, anchorMonth, months = getAnalysisMonths()) {
  const latestAvailable = months.at(-1);
  const anchor = anchorMonth ?? (uiMonth !== "all" ? uiMonth : latestAvailable);
  if (!anchor) {
    return;
  }

  if (preset === "quarter") {
    const currentMonths = months
      .filter((month) => month <= anchor)
      .slice(-3);
    const comparisonMonths = Array.from(
      { length: currentMonths.length },
      (_, index) => shiftMonth(currentMonths[0], index - currentMonths.length),
    );
    Object.assign(analysisState, {
      preset: "quarter",
      ...prefixRange(rangeForMonths(currentMonths), "current"),
      ...prefixRange(rangeForMonths(comparisonMonths), "comparison"),
    });
    return;
  }

  const currentRange = monthBounds(anchor);
  const comparisonRange = monthBounds(shiftMonth(anchor, -1));
  Object.assign(analysisState, {
    preset: "month",
    ...prefixRange(currentRange, "current"),
    ...prefixRange(comparisonRange, "comparison"),
  });
}

function prefixRange(range, prefix) {
  return {
    [`${prefix}Start`]: range.start,
    [`${prefix}End`]: range.end,
  };
}

function setAnalysisComparisonPreset(preset) {
  analysisCategoryExpanded = false;
  if (preset === "custom") {
    analysisState.preset = "custom";
    render();
    return;
  }
  applyAnalysisPresetRanges(preset, uiMonth !== "all" ? uiMonth : getAnalysisMonths().at(-1));
  render();
}

function applyCustomAnalysisComparison() {
  const currentStart = document.querySelector("#analysisCurrentStart")?.value ?? "";
  const currentEnd = document.querySelector("#analysisCurrentEnd")?.value ?? "";
  const comparisonStart = document.querySelector("#analysisComparisonStart")?.value ?? "";
  const comparisonEnd = document.querySelector("#analysisComparisonEnd")?.value ?? "";
  const report = getAnalysisReport();

  if (
    !currentStart
    || !currentEnd
    || !comparisonStart
    || !comparisonEnd
    || currentStart > currentEnd
    || comparisonStart > comparisonEnd
    || currentStart < report.availableStart
    || currentEnd > report.availableEnd
    || comparisonStart < report.availableStart
    || comparisonEnd > report.availableEnd
  ) {
    showToast("请选择账单覆盖范围内的有效日期。", "error");
    return;
  }

  Object.assign(analysisState, {
    preset: "custom",
    currentStart,
    currentEnd,
    comparisonStart,
    comparisonEnd,
  });
  analysisCategoryExpanded = false;
  render();
}

function getAnalysisReport() {
  if (!analysisState.currentStart) {
    initializeAnalysisComparison();
  }
  return buildAnalysisReport(appState.transactions, {
    currentStart: analysisState.currentStart,
    currentEnd: analysisState.currentEnd,
    comparisonStart: analysisState.comparisonStart,
    comparisonEnd: analysisState.comparisonEnd,
    smallAmountThreshold: Number(appState.preferences.smallAmountThreshold) || 50,
    categories: getAllCategories(),
  });
}

function openAnalysis() {
  if (uiView === "analysis") {
    render();
    return;
  }
  if (getClassificationProgress().count === 0) {
    uiView = "data";
    render();
    return;
  }
  initializeAnalysisComparison();
  const report = getAnalysisReport();
  if (report.completionRate < 90) {
    activeAnalysisMode = "structure";
    uiView = "analysis";
    render();
    return;
  }

  const preferredMode = appState.preferences.analysisMode;
  if (preferredMode === "structure" || preferredMode === "adjustment") {
    activeAnalysisMode = preferredMode === "adjustment" && report.completionRate < 100
      ? "structure"
      : preferredMode;
    uiView = "analysis";
    render();
    return;
  }

  showAnalysisModeDialog(report);
}

function showAnalysisModeDialog(report) {
  const adjustmentInput = elements.analysisModeForm.querySelector(
    'input[name="analysisMode"][value="adjustment"]',
  );
  const structureInput = elements.analysisModeForm.querySelector(
    'input[name="analysisMode"][value="structure"]',
  );
  const adjustmentAvailable = report.completionRate >= 100;
  adjustmentInput.disabled = !adjustmentAvailable;
  structureInput.checked = true;
  adjustmentInput.checked = false;
  elements.rememberAnalysisMode.checked = false;
  elements.adjustmentModeHint.textContent = adjustmentAvailable
    ? "关注弹性支出、持续增长和高频小额消费"
    : "需完成全部分类后可用";
  elements.analysisModeDialog.showModal();
  refreshIcons();
}

async function startSelectedAnalysisMode() {
  const selected = elements.analysisModeForm.querySelector(
    'input[name="analysisMode"]:checked',
  )?.value ?? "structure";
  const report = getAnalysisReport();

  if (selected === "adjustment" && report.completionRate < 100) {
    showToast("请先完成全部分类。", "error");
    return;
  }

  if (elements.rememberAnalysisMode.checked) {
    appState.preferences.analysisMode = selected;
    await saveState(appState);
  }

  activeAnalysisMode = selected;
  elements.analysisModeDialog.close();
  uiView = "analysis";
  render();
}

function setAnalysisMode(mode) {
  const report = getAnalysisReport();
  if (mode === "adjustment" && report.completionRate < 100) {
    showToast("发现可调整空间需要先完成全部分类。", "error");
    return;
  }
  activeAnalysisMode = mode === "adjustment" ? "adjustment" : "structure";
  render();
}

function renderAnalysisView(report) {
  const blocked = report.completionRate < 90;
  const mode = activeAnalysisMode;

  return `
    <div class="analysis-view">
      <div class="analysis-toolbar-row">
        ${renderAnalysisQuality(report)}
        ${blocked ? "" : `
          ${renderAnalysisModeSwitch(report, mode)}
        `}
      </div>

      ${blocked ? renderAnalysisBlocked(report) : mode === "adjustment"
        ? renderAdjustmentAnalysis(report)
        : renderStructureAnalysis(report)}
    </div>
  `;
}

function renderAnalysisModeSwitch(report, mode) {
  const adjustmentDisabled = report.completionRate < 100;
  return `
    <div class="analysis-mode-switch" role="group" aria-label="分析模式">
      <button
        class="analysis-mode-button ${mode === "structure" ? "is-active" : ""}"
        type="button"
        data-action="analysis-mode"
        data-mode="structure"
        aria-pressed="${mode === "structure"}"
      >
        <i data-lucide="chart-pie" aria-hidden="true"></i>
        <span>看懂钱花到哪里</span>
      </button>
      <button
        class="analysis-mode-button ${mode === "adjustment" ? "is-active" : ""}"
        type="button"
        data-action="analysis-mode"
        data-mode="adjustment"
        aria-pressed="${mode === "adjustment"}"
        ${adjustmentDisabled ? "disabled" : ""}
        title="${adjustmentDisabled ? "完成全部分类后可用" : "发现可调整空间"}"
      >
        <i data-lucide="scan-search" aria-hidden="true"></i>
        <span>发现可调整空间</span>
      </button>
    </div>
  `;
}

function renderAnalysisQuality(report) {
  if (report.completionRate >= 100) {
    return `
      <div class="analysis-quality is-good">
        <i data-lucide="circle-check" aria-hidden="true"></i>
        <span>分类完成度 100%，当前分析结果完整。</span>
      </div>
    `;
  }
  if (report.completionRate >= 90) {
    return `
      <div class="analysis-quality is-warning">
        <i data-lucide="circle-alert" aria-hidden="true"></i>
        <span>已分类 ${formatPercent(report.completionRate)}，仍有 ${formatInteger(report.pendingCount)} 笔待分类；可查看消费结构，完成全部分类后才能查看可调整空间。</span>
      </div>
    `;
  }
  return `
    <div class="analysis-quality is-blocked">
      <i data-lucide="triangle-alert" aria-hidden="true"></i>
      <span>分类完成度仅 ${formatPercent(report.completionRate)}，低于 90%，当前不生成分析结论。</span>
    </div>
  `;
}

function renderAnalysisBlocked(report) {
  return `
    <section class="panel analysis-blocked-panel">
      <div class="empty-panel">
        <div>
          <i data-lucide="list-checks" aria-hidden="true"></i>
          <strong>请先完成待分类交易</strong>
          <span>还有 ${formatInteger(report.pendingCount)} 笔待分类，完成后即可生成消费分析。</span>
          <button class="button button-secondary analysis-gate-button" type="button" data-action="go-data">
            前往数据导入及分类
          </button>
        </div>
      </div>
    </section>
  `;
}

function renderStructureAnalysis(report) {
  return `
    <div class="analysis-top-grid">
      ${renderAnalysisComparisonHero(report)}
      ${renderChangeWaterfall(report)}
    </div>

    <div class="analysis-primary-grid">
      <section class="panel analysis-category-panel">
        <header class="panel-header">
          <div>
            <h2>分类消费对比</h2>
            <p>${escapeHtml(report.comparisonLabel)}</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderCategoryConsumptionComparison(report)}
        </div>
      </section>

      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>消费结构与集中度</h2>
            <p>必要、可调整支出及金额集中范围</p>
          </div>
        </header>
        <div class="structure-concentration-body">
          <div class="structure-concentration-section">
            <h3>必要 / 可调整支出</h3>
            ${renderNatureComparison(report)}
          </div>
          <div class="structure-concentration-section">
            <h3>消费集中度</h3>
            ${renderConcentrationVisual(report)}
          </div>
        </div>
      </section>
    </div>

    <div class="dashboard-grid is-even">
      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>主要消费对象</h2>
            <p>金额排序和消费次数</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderTopMerchants(report.topMerchants)}
        </div>
      </section>

      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>大额交易</h2>
            <p>前 5 笔交易占本期消费的 ${escapeHtml(formatPercent(report.topFiveTransactionShare))}</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderLargestTransactions(report.topTransactions, report.largestTransaction?.amount ?? 0)}
        </div>
      </section>
    </div>
  `;
}

function renderAnalysisStat(label, value, note, icon) {
  return `
    <article class="analysis-stat">
      <span><i data-lucide="${icon}" aria-hidden="true"></i>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
      <small>${escapeHtml(note)}</small>
    </article>
  `;
}

function renderAnalysisComparisonHero(report) {
  const maxAmount = Math.max(report.comparisonCurrentTotal, report.comparisonPreviousTotal, 1);
  const currentHeight = Math.max((report.comparisonCurrentTotal / maxAmount) * 100, 3);
  const previousHeight = Math.max((report.comparisonPreviousTotal / maxAmount) * 100, 3);
  const changeLabel = report.monthChangeRate === null
    ? "暂无对比"
    : `${report.monthChangeRate >= 0 ? "+" : ""}${report.monthChangeRate.toFixed(1)}%`;

  return `
    <section class="analysis-compare-hero">
      <div class="analysis-compare-topline">
        <span>本期 / 对比期总额对比</span>
        ${renderComparisonPresetControls()}
      </div>
      <div class="analysis-compare-copy">
        <span>${escapeHtml(report.comparisonLabel)}</span>
        <strong>${escapeHtml(formatCurrency(report.comparisonCurrentTotal))}</strong>
        <small>对比期 ${escapeHtml(formatCurrency(report.comparisonPreviousTotal))}</small>
        <em class="${report.monthChangeRate !== null && report.monthChangeRate < 0 ? "is-down" : ""}">
          ${escapeHtml(changeLabel)}
        </em>
      </div>
      <div class="comparison-total-chart" aria-label="本期与对比期消费总额比较">
        <div class="comparison-total-column">
          <span class="comparison-total-value">${escapeHtml(formatCompactCurrency(report.comparisonCurrentTotal))}</span>
          <span class="comparison-total-track"><i class="is-current" style="height:${currentHeight}%"></i></span>
          <b>本期</b>
        </div>
        <div class="comparison-total-column">
          <span class="comparison-total-value">${escapeHtml(formatCompactCurrency(report.comparisonPreviousTotal))}</span>
          <span class="comparison-total-track"><i style="height:${previousHeight}%"></i></span>
          <b>对比期</b>
        </div>
      </div>
      ${analysisState.preset === "custom" ? renderCustomAnalysisRangeForm(report) : ""}
    </section>
  `;
}

function renderCustomAnalysisRangeForm(report) {
  return `
    <div class="custom-comparison-form analysis-hero-custom-form">
      <div class="comparison-date-group">
        <span>本期</span>
        <div>
          <input
            id="analysisCurrentStart"
            type="date"
            value="${escapeHtml(analysisState.currentStart)}"
            min="${escapeHtml(report.availableStart)}"
            max="${escapeHtml(report.availableEnd)}"
          />
          <em>至</em>
          <input
            id="analysisCurrentEnd"
            type="date"
            value="${escapeHtml(analysisState.currentEnd)}"
            min="${escapeHtml(report.availableStart)}"
            max="${escapeHtml(report.availableEnd)}"
          />
        </div>
      </div>
      <div class="comparison-date-group">
        <span>对比期</span>
        <div>
          <input
            id="analysisComparisonStart"
            type="date"
            value="${escapeHtml(analysisState.comparisonStart)}"
            min="${escapeHtml(report.availableStart)}"
            max="${escapeHtml(report.availableEnd)}"
          />
          <em>至</em>
          <input
            id="analysisComparisonEnd"
            type="date"
            value="${escapeHtml(analysisState.comparisonEnd)}"
            min="${escapeHtml(report.availableStart)}"
            max="${escapeHtml(report.availableEnd)}"
          />
        </div>
      </div>
      <button class="button button-secondary" type="button" data-action="apply-analysis-comparison">
        应用对比范围
      </button>
    </div>
  `;
}

function renderComparisonPresetControls() {
  return `
    <div class="comparison-presets" role="group" aria-label="选择对比范围">
      <button
        type="button"
        data-action="analysis-comparison"
        data-preset="month"
        class="${analysisState.preset === "month" ? "is-active" : ""}"
      >单月对比</button>
      <button
        type="button"
        data-action="analysis-comparison"
        data-preset="quarter"
        class="${analysisState.preset === "quarter" ? "is-active" : ""}"
      >近 3 个月对比</button>
      <button
        type="button"
        data-action="analysis-comparison"
        data-preset="custom"
        class="${analysisState.preset === "custom" ? "is-active" : ""}"
      >自定义</button>
    </div>
  `;
}

function renderChangeWaterfall(report) {
  const increases = report.changeDrivers
    .filter((row) => row.change > 0)
    .sort((a, b) => b.change - a.change)
    .slice(0, 2);
  const decreases = report.changeDrivers
    .filter((row) => row.change < 0)
    .sort((a, b) => a.change - b.change)
    .slice(0, 2);
  const selectedChanges = [...increases, ...decreases];
  const selectedAmount = selectedChanges.reduce((sum, row) => sum + row.change, 0);
  const otherChange = (report.comparisonCurrentTotal - report.comparisonPreviousTotal) - selectedAmount;
  const steps = [
    {
      label: "对比期",
      fullAmount: report.comparisonPreviousTotal,
      change: null,
      type: "total",
    },
    ...increases.map((row) => ({
      label: row.category,
      change: row.change,
      type: "up",
    })),
    ...decreases.map((row) => ({
      label: row.category,
      change: row.change,
      type: "down",
    })),
  ];

  if (Math.abs(otherChange) >= 0.01) {
    steps.push({
      label: "其他",
      change: otherChange,
      type: otherChange >= 0 ? "up" : "down",
    });
  }
  steps.push({
    label: "本期",
    fullAmount: report.comparisonCurrentTotal,
    change: null,
    type: "total",
  });

  const positions = [];
  let running = report.comparisonPreviousTotal;
  for (const step of steps) {
    if (step.type === "total") {
      positions.push({ ...step, start: 0, end: step.fullAmount });
    } else {
      const start = running;
      running += step.change;
      positions.push({ ...step, start, end: running });
    }
  }

  const chartWidth = 360;
  const chartHeight = 185;
  const margin = { top: 20, right: 10, bottom: 34, left: 10 };
  const plotHeight = chartHeight - margin.top - margin.bottom;
  const maxValue = Math.max(
    report.comparisonCurrentTotal,
    report.comparisonPreviousTotal,
    ...positions.flatMap((step) => [step.start, step.end]),
    1,
  );
  const slotWidth = (chartWidth - margin.left - margin.right) / positions.length;
  const barWidth = Math.min(slotWidth * 0.56, 30);
  const y = (value) => margin.top + ((maxValue - value) / maxValue) * plotHeight;
  const bars = positions.map((step, index) => {
    const x = margin.left + slotWidth * index + (slotWidth - barWidth) / 2;
    const top = y(Math.max(step.start, step.end));
    const height = Math.max(Math.abs(y(step.start) - y(step.end)), 2);
    const color = step.type === "total" ? "#3f7cac" : step.type === "up" ? "#dc654f" : "#3aa981";
    const label = String(step.label).length > 4 ? `${String(step.label).slice(0, 4)}…` : step.label;
    const valueLabel = step.type === "total"
      ? formatCompactCurrency(step.end)
      : `${step.change >= 0 ? "+" : "-"}${formatCompactCurrency(Math.abs(step.change))}`;
    return `
      <g>
        <rect x="${x}" y="${top}" width="${barWidth}" height="${height}" rx="3" fill="${color}">
          <title>${escapeHtml(step.label)} ${escapeHtml(valueLabel)}</title>
        </rect>
        <text class="waterfall-value" x="${x + barWidth / 2}" y="${top - 5}" text-anchor="middle">${escapeHtml(valueLabel)}</text>
        <text class="waterfall-label" x="${x + barWidth / 2}" y="${chartHeight - 12}" text-anchor="middle">${escapeHtml(label)}</text>
      </g>
    `;
  }).join("");
  const connectors = positions.slice(0, -1).map((step, index) => {
    const x1 = margin.left + slotWidth * index + slotWidth / 2 + barWidth / 2;
    const x2 = margin.left + slotWidth * (index + 1) + slotWidth / 2 - barWidth / 2;
    const connectorY = y(step.end);
    return `<line x1="${x1}" y1="${connectorY}" x2="${x2}" y2="${connectorY}" stroke="#b8c4ca" stroke-width="1" stroke-dasharray="3 3"></line>`;
  }).join("");

  return `
    <section class="panel analysis-waterfall-panel">
      <header class="panel-header">
        <div>
          <h2>消费变化</h2>
          <p>从对比期到本期的分类贡献</p>
        </div>
      </header>
      <div class="waterfall-body">
        <svg class="waterfall-chart" viewBox="0 0 ${chartWidth} ${chartHeight}" role="img" aria-label="消费变化瀑布图">
          <line x1="${margin.left}" y1="${chartHeight - margin.bottom}" x2="${chartWidth - margin.right}" y2="${chartHeight - margin.bottom}" stroke="#dfe5e8"></line>
          ${connectors}
          ${bars}
        </svg>
      </div>
    </section>
  `;
}

function renderNatureComparison(report) {
  const amountCurrent = report.natureTotals.essential
    + report.natureTotals.adjustable
    + report.natureTotals.unknown;
  const amountPrevious = report.comparisonNatureTotals.essential
    + report.comparisonNatureTotals.adjustable
    + report.comparisonNatureTotals.unknown;
  const segments = [
    { key: "essential", label: "必要支出", color: "#3f7cac" },
    { key: "adjustable", label: "可调整支出", color: "#d25d7e" },
    { key: "unknown", label: "未划分", color: "#9aa5ad" },
  ];

  return `
    <div class="nature-comparison">
      <div class="chart-top-legend">
        ${segments.map((segment) => `
          <span><i style="background:${segment.color}"></i>${escapeHtml(segment.label)}</span>
        `).join("")}
      </div>
      ${[
        { label: "本期", values: report.natureTotals, amount: amountCurrent, total: Math.max(amountCurrent, 1) },
        { label: "对比期", values: report.comparisonNatureTotals, amount: amountPrevious, total: Math.max(amountPrevious, 1) },
      ].map((row) => `
        <div class="nature-stack-row">
          <div>
            <strong>${row.label}</strong>
            <span>${escapeHtml(formatCurrency(row.amount))}</span>
          </div>
          <div class="nature-stack">
            ${segments.map((segment) => {
              const amount = row.values[segment.key] ?? 0;
              const percent = (amount / row.total) * 100;
              return amount > 0
                ? `<span style="width:${percent}%;background:${segment.color}" title="${escapeHtml(segment.label)} ${escapeHtml(formatPercent(percent))}"></span>`
                : "";
            }).join("")}
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderCategoryConsumptionComparison(report) {
  const rows = [...report.categoryComparisons].sort(
    (a, b) => b.currentAmount - a.currentAmount,
  );
  if (!rows.length) {
    return renderEmptyPanel("暂无可比较的分类数据", "chart-no-axes-column-decreasing");
  }
  const visibleRows = analysisCategoryExpanded ? rows : rows.slice(0, 8);
  const hiddenCount = Math.max(rows.length - 8, 0);
  const maxAmount = Math.max(...rows.map((row) => Math.max(row.currentAmount, row.previousAmount)), 1);
  return `
    <div class="category-comparison-toolbar">
      <div class="chart-top-legend">
        <span><i class="is-current"></i>本期</span>
        <span><i class="is-comparison"></i>对比期</span>
      </div>
    </div>
    <div class="category-comparison-list">
      ${visibleRows.map((row) => {
        return `
        <div class="category-comparison-row">
          <strong>${escapeHtml(row.category)}</strong>
          <div class="category-comparison-bars">
            <div class="category-comparison-line">
              <span><i class="is-current" style="width:${Math.max((row.currentAmount / maxAmount) * 100, 1)}%"></i></span>
              <small>${escapeHtml(formatCurrency(row.currentAmount))}</small>
            </div>
            <div class="category-comparison-line">
              <span><i class="is-comparison" style="width:${Math.max((row.previousAmount / maxAmount) * 100, 1)}%"></i></span>
              <small>${escapeHtml(formatCurrency(row.previousAmount))}</small>
            </div>
          </div>
        </div>
      `;
      }).join("")}
    </div>
    ${hiddenCount > 0 ? `
      <button
        class="ranking-more"
        type="button"
        data-action="toggle-analysis-categories"
        aria-expanded="${analysisCategoryExpanded}"
      >
        <span>${analysisCategoryExpanded ? "收起分类对比" : `展开其余 ${formatInteger(hiddenCount)} 类`}</span>
        <i data-lucide="${analysisCategoryExpanded ? "chevron-up" : "chevron-down"}" aria-hidden="true"></i>
      </button>
    ` : ""}
  `;
}

function renderConcentrationVisual(report) {
  return `
    <div class="concentration-visual">
      ${renderMiniProgress("前 3 类", report.topThreeCategoryShare, "#0f766e")}
      ${renderMiniProgress("最大消费对象", report.topMerchantShare, "#d25d7e")}
      ${renderMiniProgress("前 5 笔交易", report.topFiveTransactionShare, "#3f7cac")}
    </div>
  `;
}

function renderMiniProgress(label, percent, color) {
  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const length = Math.max((Math.min(percent, 100) / 100) * circumference, 0);
  return `
    <div class="concentration-ring-item">
      <svg viewBox="0 0 80 80" role="img" aria-label="${escapeHtml(label)} ${escapeHtml(formatPercent(percent))}">
        <circle cx="40" cy="40" r="${radius}" fill="none" stroke="#edf1f3" stroke-width="9"></circle>
        <circle
          cx="40"
          cy="40"
          r="${radius}"
          fill="none"
          stroke="${color}"
          stroke-width="9"
          stroke-linecap="round"
          stroke-dasharray="${length} ${circumference - length}"
          transform="rotate(-90 40 40)"
        ></circle>
        <text x="40" y="44" text-anchor="middle">${escapeHtml(formatPercent(percent))}</text>
      </svg>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function renderLargestTransactions(rows, maxAmount = 0) {
  if (!rows.length) {
    return renderEmptyPanel("暂无消费数据", "receipt-text");
  }

  const chartMax = Math.max(maxAmount, ...rows.map((transaction) => transaction.amount), 1);
  return `
    <div class="large-transaction-list">
      ${rows.map((transaction, index) => `
        <div class="large-transaction-row">
          <span>${String(index + 1).padStart(2, "0")}</span>
          <div>
            <strong>${escapeHtml(transaction.merchant || transaction.type || "未知交易")}</strong>
            <small>${escapeHtml(formatDate(transaction.occurredAt))} · ${escapeHtml(transaction.categoryMain)}</small>
          </div>
          <div class="large-transaction-bar">
            <span style="width:${Math.max((transaction.amount / chartMax) * 100, 2)}%"></span>
          </div>
          <b>${escapeHtml(formatCurrency(transaction.amount))}</b>
        </div>
      `).join("")}
    </div>
  `;
}

function renderTopMerchants(rows) {
  if (!rows.length) {
    return renderEmptyPanel("暂无商户数据", "store");
  }
  const maxAmount = Math.max(...rows.map((row) => row.amount), 1);
  return `
    <div class="merchant-ranking">
      ${rows.slice(0, 6).map((row, index) => `
        <div class="merchant-row">
          <span>${String(index + 1).padStart(2, "0")}</span>
          <div>
            <strong>${escapeHtml(row.merchant)}</strong>
            <small>${formatInteger(row.count)} 笔</small>
          </div>
          <div class="merchant-bar"><span style="width:${Math.max((row.amount / maxAmount) * 100, 2)}%"></span></div>
          <b>${escapeHtml(formatCurrency(row.amount))}</b>
        </div>
      `).join("")}
    </div>
  `;
}

function renderAdjustmentAnalysis(report) {
  const leadingCategory = report.adjustableRows[0];
  const leadingIncrease = report.largestAdjustmentIncrease;
  return `
    <div class="analysis-summary-grid">
      ${renderAnalysisStat("可调整支出", formatCurrency(report.adjustableTotal), report.adjustmentPeriodLabel, "scan-search")}
      ${renderAnalysisStat("可调整占比", formatPercent(report.adjustableShare), "占同时段分析范围", "chart-pie")}
      ${renderAnalysisStat("可调整交易", `${formatInteger(report.adjustableCount)} 笔`, "仅统计指定类别", "receipt-text")}
      ${renderAnalysisStat("分类完成度", formatPercent(report.completionRate), "全部分类已完成", "circle-check")}
    </div>

    <div class="analysis-insight-grid adjustment-highlight-grid">
      <article class="analysis-insight-card">
        <span>金额最高</span>
        <strong>${escapeHtml(leadingCategory?.main ?? "暂无")}</strong>
        <small>${leadingCategory ? `${formatInteger(leadingCategory.count)} 笔 · ${escapeHtml(formatCurrency(leadingCategory.amount))}` : "暂无可调整消费"}</small>
      </article>
      <article class="analysis-insight-card">
        <span>较对比期增加最多</span>
        <strong>${escapeHtml(leadingIncrease?.main ?? "暂无")}</strong>
        <small>${leadingIncrease ? `+${escapeHtml(formatCurrency(leadingIncrease.increase))}` : "暂无明显增加"}</small>
      </article>
      <article class="analysis-insight-card">
        <span>高频小额</span>
        <strong>${formatInteger(report.smallFlexibleCount)} 笔</strong>
        <small>${escapeHtml(formatCurrency(report.smallFlexibleAmount))}</small>
      </article>
    </div>

    <div class="dashboard-grid is-even">
      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>可调整项目构成</h2>
            <p>按同时段累计金额排序</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderAdjustmentRows(report.adjustableRows)}
        </div>
      </section>

      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>可调整消费对象</h2>
            <p>出现次数和累计金额</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderTopMerchants(report.adjustmentMerchants)}
        </div>
      </section>
    </div>

    ${report.natureTotals.unknown > 0 ? `
      <div class="analysis-quality is-warning">
        <i data-lucide="circle-help" aria-hidden="true"></i>
        <span>自定义分类、人情往来或待分类暂不参与“必要/可调整”判断，因此不会出现在调整空间结论中。</span>
      </div>
    ` : ""}
  `;
}

function renderAdjustmentRows(rows) {
  if (!rows.length) {
    return renderEmptyPanel("暂无有效数据", "scan-search");
  }
  const maxAmount = Math.max(...rows.map((row) => row.amount), 1);
  return `
    <div class="ranking-list">
      ${rows.slice(0, 8).map((row, index) => `
        <div class="ranking-row">
          <span class="ranking-index">${String(index + 1).padStart(2, "0")}</span>
          <div class="ranking-name">
            <strong>${escapeHtml(row.main)}</strong>
            <span>${formatInteger(row.count)} 笔</span>
          </div>
          <div class="ranking-bar" aria-hidden="true">
            <span style="width:${Math.max((row.amount / maxAmount) * 100, 2)}%;background:${row.color}"></span>
          </div>
          <span class="ranking-amount">${escapeHtml(formatCurrency(row.amount))}</span>
        </div>
      `).join("")}
    </div>
  `;
}

async function importFile(file) {
  const extension = file.name.toLowerCase().split(".").pop();
  if (!["xlsx", "xls", "csv"].includes(extension)) {
    showMessageDialog("无法导入", "支持微信或银行 .xlsx、银行 .xls 和支付宝 .csv 账单。");
    return;
  }

  setLoading(true, file.name);

  try {
    const parsed = await parseBillFile(file);
    const importedAt = new Date().toISOString();
    const knownIds = new Set(appState.transactions.map((transaction) => transaction.id));
    const newTransactions = [];
    let sameSourceDuplicateCount = 0;
    let crossSourceDuplicateCount = 0;

    for (const record of parsed.records) {
      const id = createTransactionId(record);
      if (knownIds.has(id)) {
        sameSourceDuplicateCount += 1;
        continue;
      }

      knownIds.add(id);
      const transaction = prepareTransaction(record, appState.memory, getClassificationOptions());
      const preparedTransaction = {
        ...transaction,
        id,
        importedAt,
        sourceFile: file.name,
      };

      const existingDuplicate = findCrossSourceDuplicate(preparedTransaction, appState.transactions);
      if (existingDuplicate) {
        mergeDuplicateRecords(preparedTransaction, existingDuplicate);
        crossSourceDuplicateCount += 1;
      }

      newTransactions.push(preparedTransaction);
    }

    appState.transactions.push(...newTransactions);
    appState.transactions.sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)));
    appState.preferences.month = "all";
    uiMonth = "all";
    uiView = "data";
    appState.imports.unshift({
      id: createImportId(),
      fileName: file.name,
      importedAt,
      total: parsed.records.length,
      added: newTransactions.length,
      sameSourceDuplicates: sameSourceDuplicateCount,
      crossSourceDuplicates: crossSourceDuplicateCount,
      startAt: parsed.metadata.startAt,
      endAt: parsed.metadata.endAt,
    });

    await saveState(appState);
    await requestPersistentStorage();
    render();

    showImportResult({
      fileName: file.name,
      total: parsed.records.length,
      added: newTransactions.length,
      sameSourceDuplicates: sameSourceDuplicateCount,
      crossSourceDuplicates: crossSourceDuplicateCount,
      startAt: parsed.metadata.startAt,
      endAt: parsed.metadata.endAt,
      nickname: parsed.metadata.nickname,
    });
  } catch (error) {
    console.error(error);
    showMessageDialog("账单导入失败", error instanceof Error ? error.message : "文件无法解析。");
  } finally {
    setLoading(false);
  }
}

function render() {
  const monthOptions = getMonthOptions();
  if (uiMonth !== "all" && !monthOptions.some((option) => option.value === uiMonth)) {
    uiMonth = "all";
  }

  renderMonthSelect(monthOptions);
  const canonicalTransactions = getCanonicalTransactions();
  const hasData = canonicalTransactions.length > 0;
  const progress = getClassificationProgress();
  if (!hasData && uiView === "analysis") {
    uiView = "data";
  }
  const isAnalysis = hasData && uiView === "analysis";
  const isData = uiView === "data";
  let analysisReport = null;
  elements.pageSubtitle.hidden = false;

  elements.navItems.forEach((item) => {
    const active = item.dataset.view === uiView;
    item.classList.toggle("is-active", active);
    if (active) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });
  elements.dataNavBadge.hidden = progress.pendingCount === 0;
  elements.dataNavBadge.textContent = progress.pendingCount > 0
    ? formatInteger(progress.pendingCount)
    : "";
  elements.importTrigger.hidden = !isData;
  elements.settingsTrigger.hidden = false;
  elements.monthControl.hidden = !hasData || uiView !== "overview";

  if (hasData) {
    const newest = canonicalTransactions[0];
    const canonicalCount = canonicalTransactions.length;
    elements.storageState.textContent = "本地已保存";
    elements.storageDetail.textContent = `${formatInteger(canonicalCount)} 笔独立流水 · ${getStorageMode() === "localstorage" ? "浏览器存储" : "IndexedDB"}`;
    if (isAnalysis) {
      analysisReport = getAnalysisReport();
      if (activeAnalysisMode === "adjustment" && analysisReport.completionRate < 100) {
        activeAnalysisMode = "structure";
      }
      elements.pageEyebrow.textContent = "第三步 · 消费分析";
      elements.pageTitle.textContent = "消费分析";
      elements.pageSubtitle.textContent = "";
      elements.pageSubtitle.hidden = true;
    } else if (isData) {
      elements.pageEyebrow.textContent = "第一步 · 本地账单";
      elements.pageTitle.textContent = "数据导入及分类";
      elements.pageSubtitle.textContent = `分类完成 ${formatPercent(progress.rate)} · 待分类 ${formatInteger(progress.pendingCount)} 笔`;
    } else {
      elements.pageEyebrow.textContent = "第二步 · 统计结果";
      elements.pageTitle.textContent = "消费概览";
      elements.pageSubtitle.textContent = `${formatDate(newest.occurredAt)} · 共 ${formatInteger(canonicalCount)} 笔独立流水`;
    }
  } else {
    elements.pageEyebrow.textContent = "第一步 · 本地账单";
    elements.pageTitle.textContent = "数据导入及分类";
    elements.pageSubtitle.textContent = "暂无账单数据";
    elements.storageState.textContent = "本地存储";
    elements.storageDetail.textContent = "等待导入账单";
  }

  elements.content.innerHTML = !hasData
    ? renderDataImportPage(progress)
    : isAnalysis
      ? renderAnalysisView(analysisReport)
      : isData
        ? renderDataImportPage(progress)
      : renderOverview();
  refreshIcons();
}

function renderMonthSelect(options) {
  elements.monthSelect.innerHTML = [
    '<option value="all">全部时间</option>',
    ...options.map((option) => (
      `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`
    )),
  ].join("");
  elements.monthSelect.value = uiMonth;
}

function renderOverview() {
  const scopedTransactions = getScopedTransactions();
  const spending = scopedTransactions.filter((transaction) => transaction.includeInSpending);
  const pending = spending.filter(isPending);
  const totalSpend = sumAmounts(spending);
  const pendingAmount = sumAmounts(pending);
  const classifiedRate = totalSpend > 0
    ? ((totalSpend - pendingAmount) / totalSpend) * 100
    : 100;
  const dateRange = getDateRange(spending);
  const categoryTotals = aggregateCategories(spending);

  return `
    <div class="metric-grid">
      ${renderMetricCard("总消费", formatCurrency(totalSpend), `${formatInteger(spending.length)} 笔消费`, "wallet-cards", "")}
      ${renderMetricCard("消费笔数", `${formatInteger(spending.length)} 笔`, `已分类 ${formatPercent(classifiedRate)}`, "receipt-text", "")}
      ${renderMetricCard("消费日期", dateRange, "当前统计范围", "calendar-range", "is-date")}
      ${renderMetricCard("待分类", `${formatInteger(pending.length)} 笔`, `${formatCurrency(pendingAmount)} 等待确认`, "circle-help", "accent-pending")}
    </div>

    <div class="dashboard-grid overview-main-grid">
      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>消费构成</h2>
            <p>${getScopeLabel()} · 前 7 类与其余分类</p>
          </div>
          <span class="panel-kicker">${formatInteger(spending.length)} 笔</span>
        </header>
        <div class="panel-body">
          ${renderDonutPanel(categoryTotals, totalSpend)}
        </div>
      </section>

      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>月度支出</h2>
            <p>点击月份可切换统计范围</p>
          </div>
          <div class="trend-range-switch" role="group" aria-label="选择月度支出范围">
            <button type="button" data-action="trend-range" data-range="6" class="${trendRange === 6 ? "is-active" : ""}">近 6 个月</button>
            <button type="button" data-action="trend-range" data-range="12" class="${trendRange === 12 ? "is-active" : ""}">近 12 个月</button>
            <button type="button" data-action="trend-range" data-range="all" class="${trendRange === "all" ? "is-active" : ""}">全部</button>
          </div>
        </header>
        ${renderTrendPanel()}
      </section>
    </div>

    <div class="dashboard-grid overview-main-grid overview-lower-grid">
      <section class="panel">
        <header class="panel-header">
          <div>
            <h2>分类排行</h2>
            <p>${getScopeLabel()}的全部消费分类</p>
          </div>
        </header>
        <div class="panel-body">
          ${renderCategoryRanking(categoryTotals, totalSpend)}
        </div>
      </section>

      <section class="panel fund-panel">
        ${renderFundSummary(scopedTransactions)}
      </section>
    </div>
  `;
}

function renderDataImportPage(progress) {
  if (progress.count === 0) {
    return renderEmptyState();
  }

  const canonical = getCanonicalTransactions();
  const pending = canonical.filter((transaction) => (
    transaction.includeInSpending && isPending(transaction)
  ));
  const sourceCounts = ["微信", "支付宝", "银行"].map((sourceName) => ({
    sourceName,
    count: canonical.filter((transaction) => transaction.sourceName === sourceName).length,
  }));
  const latestImport = appState.imports[0];

  return `
    <div class="data-import-page">
      <div class="data-import-grid">
        <section class="panel import-source-panel">
          <header class="panel-header">
            <div>
              <h2>导入账单</h2>
              <p>${latestImport ? `最近导入 ${escapeHtml(formatDate(latestImport.importedAt))}` : "尚未导入"}</p>
            </div>
          </header>
          <div class="panel-body">
            <label class="data-import-button" for="fileInput" tabindex="0">
              <span class="data-import-icon">
                <i data-lucide="file-up" aria-hidden="true"></i>
              </span>
              <span>
                <strong>选择账单文件</strong>
                <small>微信 .xlsx · 支付宝 .csv · 银行 .xls</small>
              </span>
            </label>
            <div class="source-counts">
              ${sourceCounts.map((source) => `
                <div>
                  <span>${escapeHtml(source.sourceName)}</span>
                  <strong>${formatInteger(source.count)}</strong>
                </div>
              `).join("")}
            </div>
          </div>
        </section>

        <section class="panel classification-progress-panel">
          <header class="panel-header">
            <div>
              <h2>分类完成度</h2>
              <p>按消费金额计算</p>
            </div>
          </header>
          <div class="classification-progress-body">
            ${renderClassificationProgressRing(progress)}
            <div class="classification-progress-stats">
              <div><span>已分类金额</span><strong>${escapeHtml(formatCurrency(progress.classifiedAmount))}</strong></div>
              <div><span>待分类金额</span><strong>${escapeHtml(formatCurrency(progress.pendingAmount))}</strong></div>
              <div><span>已分类笔数</span><strong>${formatInteger(progress.classifiedCount)}</strong></div>
              <div><span>待分类笔数</span><strong>${formatInteger(progress.pendingCount)}</strong></div>
            </div>
          </div>
        </section>
      </div>

      ${pending.length ? `
        <section class="panel data-pending-panel">
          <header class="panel-header">
            <div>
              <h2>待分类交易</h2>
              <p>${formatInteger(pending.length)} 笔 · ${escapeHtml(formatCurrency(progress.pendingAmount))}</p>
            </div>
            <button class="button button-secondary pending-batch-button" type="button" data-action="open-batch">
              <i data-lucide="list-checks" aria-hidden="true"></i>
              <span>批量分类</span>
            </button>
          </header>
          ${renderPendingPanel(pending)}
        </section>
      ` : `
        <section class="classification-complete">
          <span class="data-import-icon">
            <i data-lucide="circle-check" aria-hidden="true"></i>
          </span>
          <div>
            <strong>分类已完成</strong>
            <span>可以查看完整的消费统计和分析。</span>
          </div>
          <button class="button button-primary" type="button" data-action="go-overview">
            <span>查看消费概览</span>
            <i data-lucide="arrow-right" aria-hidden="true"></i>
          </button>
        </section>
      `}
    </div>
  `;
}

function renderClassificationProgressRing(progress) {
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const length = Math.max((progress.rate / 100) * circumference, 0);
  return `
    <svg class="classification-ring" viewBox="0 0 160 160" role="img" aria-label="分类完成度 ${escapeHtml(formatPercent(progress.rate))}">
      <circle cx="80" cy="80" r="${radius}" fill="none" stroke="#edf1f3" stroke-width="16"></circle>
      <circle
        cx="80"
        cy="80"
        r="${radius}"
        fill="none"
        stroke="#0f766e"
        stroke-width="16"
        stroke-linecap="round"
        stroke-dasharray="${length} ${circumference - length}"
        transform="rotate(-90 80 80)"
      ></circle>
      <text class="classification-ring-value" x="80" y="78" text-anchor="middle">${escapeHtml(formatPercent(progress.rate))}</text>
      <text class="classification-ring-label" x="80" y="96" text-anchor="middle">已分类金额</text>
    </svg>
  `;
}

function renderEmptyState() {
  return `
    <div class="empty-state">
      <div class="empty-card">
        <div class="empty-icon">
          <i data-lucide="file-spreadsheet" aria-hidden="true"></i>
        </div>
        <h2>暂无消费数据</h2>
        <p>支持微信、支付宝和银行账单</p>
        <label class="button button-primary" for="fileInput" tabindex="0">
          <i data-lucide="upload" aria-hidden="true"></i>
          <span>导入账单</span>
        </label>
      </div>
    </div>
  `;
}

function renderMetricCard(label, value, note, icon, extraClass) {
  return `
    <article class="metric-card ${extraClass}">
      <div class="metric-head">
        <i data-lucide="${icon}" aria-hidden="true"></i>
        <span>${escapeHtml(label)}</span>
      </div>
      <div class="metric-value ${extraClass === "is-date" ? "is-date" : ""}">${escapeHtml(value)}</div>
      <div class="metric-note">${escapeHtml(note)}</div>
    </article>
  `;
}

function renderDonutPanel(rows, total) {
  if (!rows.length || total <= 0) {
    return renderEmptyPanel("暂无消费数据", "bookmark-x");
  }

  const visibleRows = rows.length > 7
    ? [
        ...rows.slice(0, 7),
        {
          name: "其余分类",
          color: "#c3cbd0",
          amount: rows.slice(7).reduce((sum, row) => sum + row.amount, 0),
          percent: rows.slice(7).reduce((sum, row) => sum + (row.percent ?? 0), 0),
        },
      ]
    : rows;
  const size = 220;
  const radius = 76;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const segments = visibleRows.map((row) => {
    const rawLength = (row.amount / total) * circumference;
    const length = Math.max(rawLength - 2, 0.4);
    const segment = `
      <circle
        class="donut-segment"
        cx="${size / 2}"
        cy="${size / 2}"
        r="${radius}"
        fill="none"
        stroke="${row.color}"
        stroke-width="26"
        stroke-dasharray="${length} ${circumference - length}"
        stroke-dashoffset="${-offset}"
        transform="rotate(-90 ${size / 2} ${size / 2})"
      >
        <title>${escapeHtml(row.name)}：${escapeHtml(formatCurrency(row.amount))}，${escapeHtml(formatPercent(row.percent))}</title>
      </circle>
    `;
    offset += rawLength;
    return segment;
  }).join("");

  const legend = visibleRows.map((row) => `
    <div class="legend-row">
      <span class="legend-dot" style="background:${row.color}"></span>
      <span class="legend-name">${escapeHtml(row.name)}</span>
      <span class="legend-amount">${escapeHtml(formatCurrency(row.amount))}</span>
      <span class="legend-percent">${escapeHtml(formatPercent(row.percent))}</span>
    </div>
  `).join("");

  return `
    <div class="donut-layout">
      <div class="donut-wrap">
        <svg class="donut-chart" viewBox="0 0 ${size} ${size}" role="img" aria-label="一级消费分类占比">
          <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="#edf1f3" stroke-width="26"></circle>
          ${segments}
          <text class="donut-center-value" x="${size / 2}" y="${size / 2 - 3}" text-anchor="middle">${escapeHtml(formatCompactCurrency(total))}</text>
          <text class="donut-center-label" x="${size / 2}" y="${size / 2 + 17}" text-anchor="middle">消费总计</text>
        </svg>
      </div>
      <div class="legend-list">${legend}</div>
    </div>
  `;
}

function renderTrendPanel() {
  const monthTotals = aggregateMonths(
    getCanonicalTransactions().filter((transaction) => transaction.includeInSpending),
  );
  const availableMonths = monthTotals.map((month) => month.month);
  let visibleMonths = [];

  if (availableMonths.length) {
    const latestMonth = availableMonths.at(-1);
    if (trendRange === "all") {
      const earliestMonth = availableMonths[0];
      let cursor = earliestMonth;
      while (cursor <= latestMonth) {
        visibleMonths.push(cursor);
        cursor = shiftMonth(cursor, 1);
      }
    } else {
      const requestedCount = Math.max(Number(trendRange) || 12, 1);
      const availableSpan = monthSpanCount(availableMonths[0], latestMonth);
      const count = Math.min(requestedCount, availableSpan);
      visibleMonths = Array.from(
        { length: count },
        (_, index) => shiftMonth(latestMonth, index - count + 1),
      );
    }
  }

  if (!visibleMonths.length) {
    return `<div class="empty-panel">暂无月度数据</div>`;
  }

  const amountByMonth = new Map(monthTotals.map((month) => [month.month, month.amount]));
  const chartMonths = visibleMonths.map((month) => ({
    month,
    amount: amountByMonth.get(month) ?? 0,
  }));
  const maxAmount = Math.max(...chartMonths.map((month) => month.amount), 1);
  const bars = chartMonths.map((month) => {
    const selected = uiMonth === month.month;
    const height = month.amount > 0 ? Math.max((month.amount / maxAmount) * 100, 5) : 0;
    return `
      <button
        class="trend-column ${selected ? "is-selected" : ""}"
        type="button"
        data-action="select-month"
        data-month="${escapeHtml(month.month)}"
        aria-pressed="${selected}"
        title="${escapeHtml(formatMonth(month.month))}：${escapeHtml(formatCurrency(month.amount))}"
      >
        <span class="trend-value">${escapeHtml(formatCompactCurrency(month.amount))}</span>
        <span class="trend-track">
          <span class="trend-fill" style="height:${height}%"></span>
        </span>
        <span class="trend-label">${escapeHtml(formatShortMonth(month.month))}</span>
      </button>
    `;
  }).join("");

  return `
    <div class="trend-body">
      <div class="trend-scroll">
        <div class="trend-chart" style="min-width:${Math.max(chartMonths.length * 44, 320)}px">${bars}</div>
      </div>
    </div>
  `;
}

function monthSpanCount(startMonth, endMonth) {
  const [startYear, startNumber] = startMonth.split("-").map(Number);
  const [endYear, endNumber] = endMonth.split("-").map(Number);
  return (endYear - startYear) * 12 + endNumber - startNumber + 1;
}

function renderCategoryRanking(rows, total) {
  if (!rows.length) {
    return renderEmptyPanel("暂无分类数据", "list-filter");
  }

  const visibleRows = categoryRankingExpanded ? rows : rows.slice(0, 7);
  const hiddenCount = Math.max(rows.length - 7, 0);
  const maxAmount = Math.max(...rows.map((row) => row.amount), 1);
  return `
    <div class="ranking-list">
      ${visibleRows.map((row, index) => `
        <div class="ranking-row">
          <span class="ranking-index">${String(index + 1).padStart(2, "0")}</span>
          <div class="ranking-name">
            <strong>${escapeHtml(row.name)}</strong>
            <span>${formatInteger(row.count)} 笔 · ${escapeHtml(formatPercent(row.percent))}</span>
          </div>
          <div class="ranking-bar" aria-hidden="true">
            <span style="width:${Math.max((row.amount / maxAmount) * 100, 2)}%;background:${row.color}"></span>
          </div>
          <span class="ranking-amount">${escapeHtml(formatCurrency(row.amount))}</span>
        </div>
      `).join("")}
    </div>
    ${hiddenCount > 0 ? `
      <button
        class="ranking-more"
        type="button"
        data-action="toggle-ranking"
        aria-expanded="${categoryRankingExpanded}"
      >
        <span>${categoryRankingExpanded ? "收起分类排行" : `展开其余 ${formatInteger(hiddenCount)} 项`}</span>
        <i data-lucide="${categoryRankingExpanded ? "chevron-up" : "chevron-down"}" aria-hidden="true"></i>
      </button>
    ` : ""}
  `;
}

function renderPendingPanel(pending) {
  if (!pending.length) {
    return `
      <div class="empty-panel">
        <div>
          <i data-lucide="circle-check" aria-hidden="true"></i>
          <strong>没有待分类交易</strong>
        </div>
      </div>
    `;
  }

  return `
    <div class="panel-body">
      <div class="pending-list">
        ${pending.slice(0, 5).map((transaction) => `
          <div class="pending-row">
            <div class="pending-main">
              <strong title="${escapeHtml(transaction.merchant || transaction.type)}">${escapeHtml(transaction.merchant || transaction.type || "未知交易")}</strong>
              <span title="${escapeHtml(transaction.product || "/")}">${escapeHtml(formatDate(transaction.occurredAt))} · ${escapeHtml(transaction.product || "/")}</span>
            </div>
            <span class="pending-amount">${escapeHtml(formatCurrency(transaction.amount))}</span>
            <button
              class="pending-action"
              type="button"
              data-action="classify"
              data-id="${escapeHtml(transaction.id)}"
              aria-label="为 ${escapeHtml(transaction.merchant || "交易")} 设置分类"
              title="设置分类"
            >
              <i data-lucide="tag" aria-hidden="true"></i>
            </button>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderFundSummary(transactions) {
  const items = [
    { kind: "income", label: "收入", icon: "arrow-down-left" },
    { kind: "refund", label: "退款", icon: "rotate-ccw" },
    { kind: "recharge", label: "零钱充值", icon: "wallet-minimal" },
    { kind: "credit-repayment", label: "信用卡还款", icon: "credit-card" },
    { kind: "transfer", label: "普通转账", icon: "send" },
  ];

  return `
    <div class="fund-summary-vertical">
      <div class="fund-summary-head">
        <h2>其他资金</h2>
        <p>不计入消费占比</p>
      </div>
      <div class="fund-list">
        ${items.map((item) => {
          const matches = transactions.filter((transaction) => transaction.flowKind === item.kind);
          return `
            <div class="fund-row">
              <span class="fund-row-icon">
                <i data-lucide="${item.icon}" aria-hidden="true"></i>
              </span>
              <div class="fund-row-name">
                <strong>${escapeHtml(item.label)}</strong>
                <small>${formatInteger(matches.length)} 笔</small>
              </div>
              <b>${escapeHtml(formatCurrency(sumAmounts(matches)))}</b>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderEmptyPanel(message, icon) {
  return `
    <div class="empty-panel">
      <div>
        <i data-lucide="${icon}" aria-hidden="true"></i>
        <strong>${escapeHtml(message)}</strong>
      </div>
    </div>
  `;
}

function getScopedTransactions() {
  const canonical = getCanonicalTransactions();
  return uiMonth === "all"
    ? canonical
    : canonical.filter((transaction) => transaction.month === uiMonth);
}

function getCanonicalTransactions() {
  return appState.transactions.filter((transaction) => (
    !transaction.duplicateOf && !transaction.isDeleted
  ));
}

function getClassificationProgress() {
  const spending = getCanonicalTransactions().filter((transaction) => transaction.includeInSpending);
  const pending = spending.filter(isPending);
  const totalAmount = sumAmounts(spending);
  const pendingAmount = sumAmounts(pending);
  return {
    count: spending.length,
    pendingCount: pending.length,
    classifiedCount: spending.length - pending.length,
    totalAmount,
    pendingAmount,
    classifiedAmount: totalAmount - pendingAmount,
    rate: totalAmount > 0
      ? ((totalAmount - pendingAmount) / totalAmount) * 100
      : 100,
  };
}

function getClassificationOptions() {
  return {
    smallAmountThreshold: Number(appState.preferences.smallAmountThreshold) || 0,
  };
}

function aggregateCategories(transactions) {
  const totals = new Map();

  for (const transaction of transactions) {
    const category = getDynamicCategory(transaction.categoryMain);
    const current = totals.get(category.name) ?? {
      name: category.name,
      color: category.color,
      amount: 0,
      count: 0,
    };
    current.amount += Number(transaction.amount) || 0;
    current.count += 1;
    totals.set(category.name, current);
  }

  const total = sumAmounts(Array.from(totals.values()));
  return Array.from(totals.values())
    .map((row) => ({
      ...row,
      percent: total > 0 ? (row.amount / total) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

function aggregateMonths(transactions) {
  const totals = new Map();
  for (const transaction of transactions) {
    const month = transaction.month || String(transaction.occurredAt).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      continue;
    }
    totals.set(month, (totals.get(month) ?? 0) + (Number(transaction.amount) || 0));
  }

  return Array.from(totals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, amount]) => ({ month, amount }));
}

function getMonthOptions() {
  return Array.from(new Set(
    getCanonicalTransactions()
      .map((transaction) => transaction.month)
      .filter((month) => /^\d{4}-\d{2}$/.test(String(month))),
  ))
    .sort((a, b) => b.localeCompare(a))
    .map((month) => ({ value: month, label: formatMonth(month) }));
}

function getDateRange(transactions) {
  if (!transactions.length) {
    return "暂无消费";
  }

  const dates = transactions
    .map((transaction) => String(transaction.occurredAt).slice(0, 10))
    .filter(Boolean)
    .sort();
  const first = dates[0];
  const last = dates.at(-1);
  if (first === last) {
    return formatShortDate(first);
  }
  if (first.slice(0, 4) !== last.slice(0, 4)) {
    return `${first.replaceAll("-", "/")} - ${last.replaceAll("-", "/")}`;
  }
  return `${formatShortDate(first)} - ${formatShortDate(last)}`;
}

function getScopeLabel() {
  return uiMonth === "all" ? "全部时间" : formatMonth(uiMonth);
}

function openClassifyDialog(transactionId) {
  const transaction = appState.transactions.find((item) => item.id === transactionId);
  if (!transaction) {
    return;
  }

  currentEditId = transactionId;
  elements.editMainCategory.innerHTML = getAllCategories().map((category) => (
    `<option value="${escapeHtml(category.name)}">${escapeHtml(category.name)}</option>`
  )).join("");
  elements.editMainCategory.value = transaction.categoryMain || PENDING_CATEGORY.main;
  elements.editTransactionSummary.innerHTML = `
    <strong>${escapeHtml(transaction.merchant || transaction.type || "未知交易")}</strong>
    <span>${escapeHtml(formatDate(transaction.occurredAt))} · ${escapeHtml(transaction.product || "/")}</span>
    <span class="summary-money">${escapeHtml(formatCurrency(transaction.amount))}</span>
  `;
  elements.editDialog.showModal();
}

function closeEditDialog() {
  currentEditId = null;
  elements.editDialog.close();
}

async function saveManualCategory() {
  const transaction = appState.transactions.find((item) => item.id === currentEditId);
  if (!transaction) {
    closeEditDialog();
    return;
  }

  const main = elements.editMainCategory.value;
  const category = getDynamicCategory(main);
  if (!category) {
    showToast("请选择有效分类。", "error");
    return;
  }

  transaction.categoryMain = main;
  transaction.categorySub = "";
  transaction.classificationSource = "manual";
  transaction.classificationReason = "手动确认";

  const key = memoryKey(transaction);
  if (main === PENDING_CATEGORY.main) {
    delete appState.memory[key];
  } else {
    appState.memory[key] = { main };
  }

  await saveState(appState);
  elements.editDialog.close();
  currentEditId = null;
  render();
  showToast("分类已更新");
}

function selectMonth(month) {
  if (!month) {
    return;
  }
  uiMonth = month;
  categoryRankingExpanded = false;
  appState.preferences.month = month;
  render();
  saveState(appState);
}

function showImportResult(result) {
  const title = result.added > 0 ? "导入完成" : "没有新增记录";
  elements.resultEyebrow.textContent = "账单导入";
  elements.resultTitle.textContent = title;
  elements.resultBody.innerHTML = `
    <div class="result-grid">
      <div class="result-item"><span>总记录数</span><strong>${formatInteger(result.total)}</strong></div>
      <div class="result-item"><span>新增来源记录</span><strong>${formatInteger(result.added)}</strong></div>
      <div class="result-item"><span>完全重复</span><strong>${formatInteger(result.sameSourceDuplicates)}</strong></div>
      <div class="result-item"><span>跨账单去重</span><strong>${formatInteger(result.crossSourceDuplicates)}</strong></div>
    </div>
    <p class="result-note">
      ${escapeHtml(formatResultRange(result.startAt, result.endAt))}
      · ${escapeHtml(result.fileName)}
      ${result.nickname ? ` · ${escapeHtml(result.nickname)}` : ""}
    </p>
  `;
  elements.resultDialog.showModal();
  refreshIcons();
}

function showMessageDialog(title, message) {
  elements.resultEyebrow.textContent = "操作未完成";
  elements.resultTitle.textContent = title;
  elements.resultBody.innerHTML = `<p class="message-copy">${escapeHtml(message)}</p>`;
  elements.resultDialog.showModal();
  refreshIcons();
}

function setLoading(isLoading, detail = "请稍候") {
  elements.loadingOverlay.hidden = !isLoading;
  elements.loadingDetail.textContent = detail;
}

function showToast(message, type = "success", action = null) {
  clearTimeout(toastTimer);
  elements.toast.replaceChildren();
  const messageNode = document.createElement("span");
  messageNode.textContent = message;
  elements.toast.append(messageNode);
  toastAction = action?.onClick ?? null;

  if (action && toastAction) {
    const actionButton = document.createElement("button");
    actionButton.type = "button";
    actionButton.className = "toast-action";
    actionButton.dataset.toastAction = "true";
    actionButton.textContent = action.label;
    elements.toast.append(actionButton);
  }

  elements.toast.className = `toast is-visible${type === "error" ? " is-error" : ""}`;
  toastTimer = setTimeout(() => {
    elements.toast.className = "toast";
    toastAction = null;
  }, action ? 6500 : 2600);
}

async function handleToastAction(event) {
  if (!event.target.closest("[data-toast-action]") || !toastAction) {
    return;
  }

  const action = toastAction;
  toastAction = null;
  elements.toast.className = "toast";
  await action();
}

function refreshIcons() {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({
      attrs: {
        "stroke-width": 1.8,
      },
    });
  }
}

function createTransactionId(record) {
  const source = record.source || "wechat";
  const base = record.transactionNo || `generated-${hashString([
    record.occurredAt,
    record.type,
    record.merchant,
    record.product,
    record.direction,
    record.amount,
    record.merchantNo,
  ].join("|"))}`;
  return String(base).startsWith(`${source}:`) ? base : `${source}:${base}`;
}

function createImportId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `import-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function sumAmounts(items) {
  return items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function formatCompactCurrency(value) {
  const amount = Number(value) || 0;
  if (amount >= 10000) {
    return `¥${(amount / 10000).toFixed(amount >= 100000 ? 0 : 1)}万`;
  }
  if (amount >= 1000) {
    return `¥${formatInteger(Math.round(amount))}`;
  }
  return `¥${amount.toFixed(amount < 100 ? 2 : 0)}`;
}

function formatInteger(value) {
  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

function formatPercent(value) {
  const rounded = Number(value) || 0;
  return `${rounded.toFixed(rounded >= 10 || rounded === 0 ? 0 : 1)}%`;
}

function formatMonth(month) {
  const [year, monthNumber] = String(month).split("-");
  return `${year}年${Number(monthNumber)}月`;
}

function formatShortMonth(month) {
  const [, monthNumber] = String(month).split("-");
  return `${Number(monthNumber)}月`;
}

function formatDate(value) {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    return `${text.slice(5, 10)} ${text.slice(11, 16)}`.trim();
  }
  return text || "未知日期";
}

function formatShortDate(value) {
  const text = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? `${text.slice(5, 7)}/${text.slice(8, 10)}` : text;
}

function formatResultRange(startAt, endAt) {
  if (!startAt || !endAt) {
    return "以账单为准";
  }
  return `${String(startAt).slice(0, 10)} 至 ${String(endAt).slice(0, 10)}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

init();
