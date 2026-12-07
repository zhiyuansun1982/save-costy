const APP_SOURCES = new Set(["wechat", "alipay"]);
const SOURCE_PRIORITY = {
  bank: 1,
  wechat: 2,
  alipay: 2,
};

const PLATFORM_WORDS = [
  "财付通",
  "微信支付",
  "支付宝",
  "美团支付",
  "美团外卖app",
  "银联",
  "快捷支付",
  "扫二维码付款",
  "二维码收款",
  "收款方备注",
  "微信转账",
];

function sourceOf(transaction) {
  return transaction.source || "wechat";
}

export function getCardTail(transaction) {
  const text = [
    transaction.paymentMethod,
    transaction.account,
    transaction.merchantAccount,
  ].filter(Boolean).join(" ");
  const matches = Array.from(text.matchAll(/(?:\(|（|卡号[:：]?)(\d{4})(?:\)|）)?/g));
  return matches.at(-1)?.[1] ?? "";
}

export function normalizeMatchText(value) {
  let text = String(value ?? "").toLowerCase();

  for (const word of PLATFORM_WORDS) {
    text = text.replaceAll(word, "");
  }

  return text
    .replace(/有限公司|有限责任公司|股份有限公司/g, "")
    .replace(/[\s\-—_,，。.;；:：()[\]（）【】"'“”‘’/\\]/g, "");
}

function isGenericBankMemo(transaction) {
  if (sourceOf(transaction) !== "bank") {
    return false;
  }

  const text = normalizeMatchText(transaction.product || transaction.merchant);
  return text.length === 0 || /^(消费|转账|付款|扫码付款|收款|无卡支付)$/.test(text);
}

function longestCommonSubstringLength(left, right) {
  if (!left || !right) {
    return 0;
  }

  const previous = new Array(right.length + 1).fill(0);
  let best = 0;

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    let diagonal = 0;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const saved = previous[rightIndex];
      if (left[leftIndex - 1] === right[rightIndex - 1]) {
        previous[rightIndex] = diagonal + 1;
        best = Math.max(best, previous[rightIndex]);
      } else {
        previous[rightIndex] = 0;
      }
      diagonal = saved;
    }
  }

  return best;
}

function merchantMatchScore(left, right) {
  const bankTransaction = sourceOf(left) === "bank" ? left : right;
  const appTransaction = sourceOf(left) === "bank" ? right : left;
  const bankMerchant = normalizeMatchText(bankTransaction.merchant);
  const appMerchant = normalizeMatchText(appTransaction.merchant);

  if (
    appMerchant.length >= 2
    && bankMerchant.length >= 2
    && (appMerchant.includes(bankMerchant) || bankMerchant.includes(appMerchant))
  ) {
    return Math.min(appMerchant.length, bankMerchant.length) + 1;
  }

  const leftText = normalizeMatchText([
    left.merchant,
    left.product,
    left.note,
  ].join(" "));
  const rightText = normalizeMatchText([
    right.merchant,
    right.product,
    right.note,
  ].join(" "));

  const commonLength = longestCommonSubstringLength(leftText, rightText);
  if (commonLength >= 4) {
    return commonLength;
  }
  if (commonLength >= 3 && Math.min(leftText.length, rightText.length) <= commonLength + 2) {
    return commonLength;
  }
  return 0;
}

function isCrossSourcePair(left, right) {
  const leftSource = sourceOf(left);
  const rightSource = sourceOf(right);
  return (leftSource === "bank" && APP_SOURCES.has(rightSource))
    || (rightSource === "bank" && APP_SOURCES.has(leftSource));
}

function datesMatch(left, right) {
  const leftDate = left.date || String(left.occurredAt ?? "").slice(0, 10);
  const rightDate = right.date || String(right.occurredAt ?? "").slice(0, 10);
  return leftDate && leftDate === rightDate;
}

function amountsMatch(left, right) {
  return Math.abs((Number(left.amount) || 0) - (Number(right.amount) || 0)) < 0.005;
}

function cardsCompatible(left, right) {
  const leftTail = getCardTail(left);
  const rightTail = getCardTail(right);
  if (leftTail && rightTail) {
    return leftTail === rightTail;
  }

  const bankTransaction = sourceOf(left) === "bank" ? left : right;
  const appTransaction = sourceOf(left) === "bank" ? right : left;
  if (getCardTail(bankTransaction) && /零钱|账户余额/.test(String(appTransaction.paymentMethod ?? ""))) {
    return false;
  }

  return true;
}

export function findCrossSourceDuplicate(candidate, transactions) {
  if (candidate.duplicateOf || !candidate.includeInSpending || candidate.flowKind !== "consumption") {
    return null;
  }

  const candidates = transactions.filter((transaction) => (
    !transaction.duplicateOf
    && !transaction.isDeleted
    && transaction.includeInSpending
    && transaction.flowKind === "consumption"
    && transaction.id !== candidate.id
    && isCrossSourcePair(candidate, transaction)
    && datesMatch(candidate, transaction)
    && amountsMatch(candidate, transaction)
    && cardsCompatible(candidate, transaction)
  ));

  if (candidates.length === 0) {
    return null;
  }

  const scored = candidates
    .map((transaction) => {
      const generic = isGenericBankMemo(candidate) || isGenericBankMemo(transaction);
      return {
        transaction,
        generic,
        score: merchantMatchScore(candidate, transaction),
      };
    })
    .filter((entry) => entry.generic || entry.score > 0);

  if (scored.length === 1) {
    return scored[0].transaction;
  }

  const strongMatches = scored.filter((entry) => entry.score >= 4);
  return strongMatches.length === 1 ? strongMatches[0].transaction : null;
}

export function mergeDuplicateRecords(incoming, existing) {
  if (!findCrossSourceDuplicate(incoming, [existing])) {
    return null;
  }

  const incomingPriority = SOURCE_PRIORITY[sourceOf(incoming)] ?? 0;
  const existingPriority = SOURCE_PRIORITY[sourceOf(existing)] ?? 0;

  if (incomingPriority > existingPriority) {
    existing.duplicateOf = incoming.id;
    incoming.linkedTransactionIds = [
      existing.id,
      ...(existing.linkedTransactionIds ?? []),
    ];
    return {
      canonical: incoming,
      duplicate: existing,
    };
  }

  incoming.duplicateOf = existing.id;
  existing.linkedTransactionIds = [
    ...(existing.linkedTransactionIds ?? []),
    incoming.id,
  ];
  return {
    canonical: existing,
    duplicate: incoming,
  };
}
