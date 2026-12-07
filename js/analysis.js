import { PENDING_CATEGORY } from "./classifier.js";

const ESSENTIAL_MAINS = new Set([
  "食材",
  "日用",
  "交通",
  "住房",
  "通讯数码",
  "书籍",
  "学习教育",
  "医疗健康",
  "办公",
]);

const ADJUSTABLE_MAINS = new Set([
  "餐饮",
  "零食饮品",
  "烟酒",
  "旅行",
  "服饰",
  "美容个护",
  "运动健身",
  "休闲娱乐",
  "宠物",
  "小额消费",
]);

export function getSpendingNature(transaction) {
  const main = transaction.categoryMain;

  if (ESSENTIAL_MAINS.has(main)) {
    return "essential";
  }
  if (ADJUSTABLE_MAINS.has(main)) {
    return "adjustable";
  }
  if (main === PENDING_CATEGORY.main) {
    return "unknown";
  }
  return "unknown";
}

function groupAmounts(transactions, getKey) {
  const rows = new Map();
  for (const transaction of transactions) {
    const { key, main, sub, color } = getKey(transaction);
    const current = rows.get(key) ?? {
      key,
      main,
      sub,
      color,
      amount: 0,
      count: 0,
    };
    current.amount += Number(transaction.amount) || 0;
    current.count += 1;
    rows.set(key, current);
  }
  return Array.from(rows.values()).sort((a, b) => b.amount - a.amount);
}

function getMonthFromTransaction(transaction) {
  const month = transaction.month || String(transaction.occurredAt ?? "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(month) ? month : "";
}

function getDateFromTransaction(transaction) {
  return String(transaction.date || transaction.occurredAt || "").slice(0, 10);
}

function isInRange(transaction, start, end) {
  const date = getDateFromTransaction(transaction);
  return Boolean(date) && (!start || date >= start) && (!end || date <= end);
}

function sumAmount(transactions) {
  return transactions.reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
}

function formatDateLabel(date) {
  const [year, month, day] = String(date).split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function formatDateRange(start, end) {
  if (!start && !end) {
    return "全部时间";
  }
  if (start === end || !end) {
    return formatDateLabel(start);
  }
  if (!start) {
    return `截至${formatDateLabel(end)}`;
  }
  return `${formatDateLabel(start)} - ${formatDateLabel(end)}`;
}

export function buildAnalysisReport(transactions, options = {}) {
  const currentStart = options.currentStart || "";
  const currentEnd = options.currentEnd || "";
  const comparisonStart = options.comparisonStart || "";
  const comparisonEnd = options.comparisonEnd || "";
  const smallAmountThreshold = Number(options.smallAmountThreshold) || 50;
  const categoryColors = new Map(
    (options.categories ?? []).map((category) => [category.name, category.color]),
  );
  const colorFor = (transaction) => (
    categoryColors.get(transaction.categoryMain) || "#8b98a5"
  );

  const consumption = transactions.filter((transaction) => (
    !transaction.duplicateOf
    && !transaction.isDeleted
    && transaction.includeInSpending
  ));
  const availableDates = consumption
    .map(getDateFromTransaction)
    .filter(Boolean)
    .sort();
  const scoped = consumption.filter((transaction) => (
    isInRange(transaction, currentStart, currentEnd)
  ));
  const comparisonTransactions = consumption.filter((transaction) => (
    isInRange(transaction, comparisonStart, comparisonEnd)
  ));
  const pending = scoped.filter((transaction) => transaction.categoryMain === PENDING_CATEGORY.main);
  const total = sumAmount(scoped);
  const pendingAmount = sumAmount(pending);
  const completionRate = total > 0
    ? ((total - pendingAmount) / total) * 100
    : 100;
  const structuredMonths = Array.from(new Set(scoped.map(getMonthFromTransaction).filter(Boolean)));
  const averagePerMonth = structuredMonths.length ? total / structuredMonths.length : 0;

  const categories = groupAmounts(scoped, (transaction) => ({
    key: transaction.categoryMain,
    main: transaction.categoryMain,
    sub: "",
    color: colorFor(transaction),
  })).map((row) => ({
    ...row,
    percent: total > 0 ? (row.amount / total) * 100 : 0,
  }));

  const subcategories = groupAmounts(scoped, (transaction) => ({
    key: transaction.categoryMain,
    main: transaction.categoryMain,
    sub: transaction.categoryMain,
    color: colorFor(transaction),
  })).map((row) => ({
    ...row,
    percent: total > 0 ? (row.amount / total) * 100 : 0,
  }));

  const merchantMap = new Map();
  for (const transaction of scoped) {
    const merchant = transaction.merchant || transaction.type || "未知交易";
    const current = merchantMap.get(merchant) ?? { merchant, amount: 0, count: 0 };
    current.amount += Number(transaction.amount) || 0;
    current.count += 1;
    merchantMap.set(merchant, current);
  }
  const topMerchants = Array.from(merchantMap.values())
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  const natureTotals = {
    essential: 0,
    adjustable: 0,
    unknown: 0,
  };
  for (const transaction of scoped) {
    natureTotals[getSpendingNature(transaction)] += Number(transaction.amount) || 0;
  }
  const comparisonNatureTotals = {
    essential: 0,
    adjustable: 0,
    unknown: 0,
  };
  for (const transaction of comparisonTransactions) {
    comparisonNatureTotals[getSpendingNature(transaction)] += Number(transaction.amount) || 0;
  }

  const adjustmentSource = scoped;
  const adjustableTransactions = adjustmentSource.filter((transaction) => (
    getSpendingNature(transaction) === "adjustable"
  ));
  const adjustableTotal = sumAmount(adjustableTransactions);
  const adjustmentScopeTotal = sumAmount(adjustmentSource);
  const adjustableRows = groupAmounts(adjustableTransactions, (transaction) => ({
    key: transaction.categoryMain,
    main: transaction.categoryMain,
    sub: transaction.categoryMain,
    color: colorFor(transaction),
  })).map((row) => ({
    ...row,
    percent: adjustableTotal > 0 ? (row.amount / adjustableTotal) * 100 : 0,
  }));

  const adjustmentMerchantMap = new Map();
  for (const transaction of adjustableTransactions) {
    const merchant = transaction.merchant || transaction.type || "未知交易";
    const current = adjustmentMerchantMap.get(merchant) ?? { merchant, amount: 0, count: 0 };
    current.amount += Number(transaction.amount) || 0;
    current.count += 1;
    adjustmentMerchantMap.set(merchant, current);
  }
  const adjustmentMerchants = Array.from(adjustmentMerchantMap.values())
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const latestTransactions = scoped;
  const previous = {
    transactions: comparisonTransactions,
    amount: sumAmount(comparisonTransactions),
  };

  const latestAdjustableRows = groupAmounts(
    latestTransactions.filter((transaction) => getSpendingNature(transaction) === "adjustable"),
    (transaction) => ({
      key: transaction.categoryMain,
      main: transaction.categoryMain,
      sub: transaction.categoryMain,
      color: colorFor(transaction),
    }),
  );
  const previousAdjustableRows = groupAmounts(
    previous.transactions.filter((transaction) => getSpendingNature(transaction) === "adjustable"),
    (transaction) => ({
      key: transaction.categoryMain,
      main: transaction.categoryMain,
      sub: transaction.categoryMain,
      color: colorFor(transaction),
    }),
  );
  const previousByKey = new Map(previousAdjustableRows.map((row) => [row.key, row]));
  const increases = latestAdjustableRows
    .map((row) => ({
      ...row,
      previousAmount: previousByKey.get(row.key)?.amount ?? 0,
      increase: row.amount - (previousByKey.get(row.key)?.amount ?? 0),
    }))
    .filter((row) => row.increase > 0)
    .sort((a, b) => b.increase - a.increase);

  const comparisonCurrentTransactions = latestTransactions;
  const comparisonCurrentTotal = sumAmount(latestTransactions);
  const comparisonPreviousTotal = previous.amount;
  const comparisonChangeRate = comparisonPreviousTotal > 0
    ? ((comparisonCurrentTotal - comparisonPreviousTotal) / comparisonPreviousTotal) * 100
    : null;
  const currentByCategory = new Map(
    groupAmounts(comparisonCurrentTransactions, (transaction) => ({
      key: transaction.categoryMain,
      main: transaction.categoryMain,
      sub: "",
      color: colorFor(transaction),
    })).map((row) => [row.main, row]),
  );
  const previousByCategory = new Map(
    groupAmounts(previous.transactions, (transaction) => ({
      key: transaction.categoryMain,
      main: transaction.categoryMain,
      sub: "",
      color: colorFor(transaction),
    })).map((row) => [row.main, row]),
  );
  const changeDrivers = Array.from(new Set([
    ...currentByCategory.keys(),
    ...previousByCategory.keys(),
  ])).map((categoryName) => {
    const currentAmount = currentByCategory.get(categoryName)?.amount ?? 0;
    const previousAmount = previousByCategory.get(categoryName)?.amount ?? 0;
    return {
      category: categoryName,
      currentAmount,
      previousAmount,
      change: currentAmount - previousAmount,
    };
  })
    .filter((row) => Math.abs(row.change) >= 0.01)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 8);
  const categoryComparisons = Array.from(new Set([
    ...currentByCategory.keys(),
    ...previousByCategory.keys(),
  ])).map((categoryName) => ({
    category: categoryName,
    currentAmount: currentByCategory.get(categoryName)?.amount ?? 0,
    previousAmount: previousByCategory.get(categoryName)?.amount ?? 0,
    color: currentByCategory.get(categoryName)?.color
      ?? previousByCategory.get(categoryName)?.color
      ?? "#8b98a5",
  }))
    .sort((a, b) => Math.max(b.currentAmount, b.previousAmount) - Math.max(a.currentAmount, a.previousAmount));

  const topTransactions = [...scoped]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
  const topThreeCategoryAmount = categories.slice(0, 3)
    .reduce((sum, row) => sum + row.amount, 0);
  const topMerchantAmount = topMerchants[0]?.amount ?? 0;
  const topFiveTransactionAmount = topTransactions.reduce(
    (sum, transaction) => sum + transaction.amount,
    0,
  );
  const periodLabel = formatDateRange(currentStart, currentEnd);
  const comparisonPeriodLabel = formatDateRange(comparisonStart, comparisonEnd);
  const comparisonLabel = comparisonTransactions.length
    ? `${periodLabel}对比${comparisonPeriodLabel}`
    : `${periodLabel}暂无可比较数据`;
  const adjustmentPeriodLabel = periodLabel;
  const observations = [];
  if (adjustableRows[0]) {
    observations.push({
      title: `最集中的可调整项目：${adjustableRows[0].main}`,
      body: `${adjustmentPeriodLabel}相关可调整支出为 ¥${adjustableRows[0].amount.toFixed(2)}，占可调整支出的 ${adjustableRows[0].percent.toFixed(1)}%。`,
    });
  }
  if (increases[0] && comparisonTransactions.length) {
    observations.push({
      title: `${increases[0].main}较对比期增加`,
      body: `本期为 ¥${increases[0].amount.toFixed(2)}，对比期为 ¥${increases[0].previousAmount.toFixed(2)}，增加 ¥${increases[0].increase.toFixed(2)}。`,
    });
  }

  const smallFlexible = adjustableTransactions.filter((transaction) => (
    Number(transaction.amount) <= smallAmountThreshold
  ));
  if (smallFlexible.length >= 3) {
    observations.push({
      title: "高频小额可调整消费",
      body: `金额不超过 ¥${smallAmountThreshold.toFixed(2)} 的可调整消费共 ${smallFlexible.length} 笔，合计 ¥${sumAmount(smallFlexible).toFixed(2)}。`,
    });
  }

  if (adjustmentMerchants[0]?.count >= 3 && observations.length < 3) {
    observations.push({
      title: `高频商户：${adjustmentMerchants[0].merchant}`,
      body: `近期共 ${adjustmentMerchants[0].count} 笔可调整消费，合计 ¥${adjustmentMerchants[0].amount.toFixed(2)}。`,
    });
  }

  const largestAdjustmentIncrease = increases[0] ?? null;

  return {
    currentStart,
    currentEnd,
    comparisonStart,
    comparisonEnd,
    availableStart: availableDates[0] ?? "",
    availableEnd: availableDates.at(-1) ?? "",
    completionRate,
    pendingCount: pending.length,
    periodLabel,
    comparisonPeriodLabel,
    adjustmentPeriodLabel,
    total,
    count: scoped.length,
    averagePerMonth,
    comparisonLabel,
    comparisonCurrentTotal,
    comparisonPreviousTotal,
    monthChangeRate: comparisonChangeRate,
    changeDrivers,
    categories,
    subcategories,
    topMerchants,
    topTransactions,
    topThreeCategoryShare: total > 0 ? (topThreeCategoryAmount / total) * 100 : 0,
    topMerchantShare: total > 0 ? (topMerchantAmount / total) * 100 : 0,
    topFiveTransactionShare: total > 0 ? (topFiveTransactionAmount / total) * 100 : 0,
    largestTransaction: [...scoped].sort((a, b) => b.amount - a.amount)[0] ?? null,
    natureTotals,
    comparisonNatureTotals,
    categoryComparisons,
    adjustableTotal,
    adjustableCount: adjustableTransactions.length,
    adjustableShare: adjustmentScopeTotal > 0 ? (adjustableTotal / adjustmentScopeTotal) * 100 : 0,
    adjustableRows,
    adjustmentMerchants,
    largestAdjustmentIncrease,
    smallFlexibleCount: smallFlexible.length,
    smallFlexibleAmount: sumAmount(smallFlexible),
    observations: observations.slice(0, 3),
    hasComparison: previous.transactions.length > 0,
  };
}
