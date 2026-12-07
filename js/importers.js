import { parseWechatBill } from "./xlsx.js";

const ALIPAY_HEADERS = [
  "交易时间",
  "交易分类",
  "交易对方",
  "商品说明",
  "收/支",
  "金额",
  "交易状态",
  "交易订单号",
];

const BANK_HEADERS = [
  "序号",
  "摘要",
  "交易日期",
  "交易金额",
  "交易地点/附言",
  "对方账号与户名",
];

function normalizeHeader(value) {
  return String(value ?? "").replace(/\s+/g, "").trim();
}

function findHeaderRow(rows, requiredHeaders) {
  for (let index = 0; index < rows.length; index += 1) {
    const values = rows[index].map(normalizeHeader);
    if (requiredHeaders.every((header) => values.includes(header))) {
      return {
        index,
        columns: Object.fromEntries(
          values.map((value, column) => [value, column]).filter(([value]) => value),
        ),
      };
    }
  }
  return null;
}

function readColumn(row, columns, name) {
  return String(row[columns[name]] ?? "").trim();
}

function parseAmount(value) {
  const normalized = String(value ?? "")
    .replace(/[¥￥,\s]/g, "")
    .trim();
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

function normalizeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (part) => String(part).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }

  const text = String(value ?? "").trim();
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }

  const separated = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (separated) {
    return `${separated[1]}-${separated[2].padStart(2, "0")}-${separated[3].padStart(2, "0")}`;
  }

  return "";
}

function normalizeDateTime(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const pad = (part) => String(part).padStart(2, "0");
    return [
      value.getFullYear(),
      "-",
      pad(value.getMonth() + 1),
      "-",
      pad(value.getDate()),
      " ",
      pad(value.getHours()),
      ":",
      pad(value.getMinutes()),
      ":",
      pad(value.getSeconds()),
    ].join("");
  }

  return String(value ?? "").trim();
}

function workbookRows(workbook) {
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  return XLSX.utils.sheet_to_json(firstSheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
  });
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (inQuotes) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      if (row.some((value) => String(value).trim() !== "")) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((value) => String(value).trim() !== "")) {
      rows.push(row);
    }
  }

  return rows;
}

async function workbookFromFile(file, options = {}) {
  if (typeof XLSX === "undefined") {
    throw new Error("Excel 解析组件未能加载。");
  }
  const buffer = await file.arrayBuffer();
  return XLSX.read(new Uint8Array(buffer), {
    type: "array",
    cellDates: false,
    ...options,
  });
}

async function parseAlipayCsv(file) {
  const buffer = await file.arrayBuffer();
  let text;

  try {
    text = new TextDecoder("gb18030").decode(buffer);
  } catch {
    text = new TextDecoder("utf-8").decode(buffer);
  }

  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const header = findHeaderRow(rows, ALIPAY_HEADERS);
  if (!header) {
    throw new Error("未找到支付宝账单必要字段，请确认文件格式。");
  }

  const records = [];
  for (let index = header.index + 1; index < rows.length; index += 1) {
    const row = rows[index];
    const occurredAt = normalizeDateTime(row[header.columns["交易时间"]]);
    const date = normalizeDate(occurredAt);
    if (!date) {
      continue;
    }

    records.push({
      source: "alipay",
      sourceName: "支付宝",
      sourceRow: index + 1,
      occurredAt,
      date,
      month: date.slice(0, 7),
      type: readColumn(row, header.columns, "交易分类"),
      sourceCategory: readColumn(row, header.columns, "交易分类"),
      merchant: readColumn(row, header.columns, "交易对方"),
      merchantAccount: readColumn(row, header.columns, "对方账号"),
      product: readColumn(row, header.columns, "商品说明"),
      direction: readColumn(row, header.columns, "收/支"),
      amount: Math.abs(parseAmount(row[header.columns["金额"]])),
      paymentMethod: readColumn(row, header.columns, "收/付款方式"),
      status: readColumn(row, header.columns, "交易状态"),
      transactionNo: readColumn(row, header.columns, "交易订单号"),
      merchantNo: readColumn(row, header.columns, "商家订单号"),
      note: readColumn(row, header.columns, "备注"),
    });
  }

  return {
    fileName: file.name,
    source: "alipay",
    metadata: extractAlipayMetadata(rows, header.index),
    records,
  };
}

function extractAlipayMetadata(rows, headerIndex) {
  const preamble = rows
    .slice(0, headerIndex)
    .flat()
    .map((value) => String(value ?? ""))
    .join("\n");
  const range = preamble.match(/起始时间：\[(.*?)\]\s*终止时间：\[(.*?)\]/);

  return {
    nickname: preamble.match(/姓名：(.*?)(?:\n|$)/)?.[1]?.trim() ?? "",
    startAt: range?.[1] ?? "",
    endAt: range?.[2] ?? "",
  };
}

async function parseBankXls(file) {
  const workbook = await workbookFromFile(file);
  const rows = workbookRows(workbook);
  const header = findHeaderRow(rows, BANK_HEADERS);

  if (!header) {
    throw new Error("未找到银行流水必要字段，请确认文件格式。");
  }

  const accountText = rows
    .slice(0, header.index)
    .flat()
    .map((value) => String(value ?? ""))
    .find((value) => /卡号\/账号|账号/.test(value)) ?? "";
  const cardMatch = accountText.match(/(\d{4,})(?=\D*$)/);
  const cardTail = cardMatch?.[1]?.slice(-4) ?? "";
  const paymentMethod = cardTail ? `建设银行储蓄卡(${cardTail})` : "建设银行";
  const records = [];

  for (let index = header.index + 1; index < rows.length; index += 1) {
    const row = rows[index];
    const date = normalizeDate(row[header.columns["交易日期"]]);
    if (!date) {
      continue;
    }

    const signedAmount = parseAmount(row[header.columns["交易金额"]]);
    const summary = readColumn(row, header.columns, "摘要");
    const memo = readColumn(row, header.columns, "交易地点/附言");
    const counterparty = readColumn(row, header.columns, "对方账号与户名");
    const sequence = readColumn(row, header.columns, "序号");

    records.push({
      source: "bank",
      sourceName: "银行",
      sourceRow: index + 1,
      occurredAt: `${date} 00:00:00`,
      date,
      month: date.slice(0, 7),
      type: summary,
      sourceCategory: summary,
      merchant: extractBankMerchant(memo, counterparty),
      merchantAccount: counterparty,
      product: memo,
      direction: signedAmount < 0 ? "支出" : signedAmount > 0 ? "收入" : "不计收支",
      amount: Math.abs(signedAmount),
      paymentMethod,
      status: "交易成功",
      transactionNo: `bank:${date}:${sequence}:${signedAmount.toFixed(2)}`,
      merchantNo: "",
      note: counterparty,
    });
  }

  return {
    fileName: file.name,
    source: "bank",
    metadata: extractBankMetadata(rows, header.index),
    records,
  };
}

function extractBankMetadata(rows, headerIndex) {
  const preamble = rows
    .slice(0, headerIndex)
    .flat()
    .map((value) => String(value ?? ""))
    .join(" ");
  const range = preamble.match(/起始日期:(\d{8}).*?结束日期:(\d{8})/);
  const customer = preamble.match(/客户名称:([^\s]+)/)?.[1] ?? "";

  return {
    nickname: customer,
    startAt: range ? normalizeDate(range[1]) : "",
    endAt: range ? normalizeDate(range[2]) : "",
  };
}

function extractBankMerchant(memo, counterparty) {
  const cleaned = String(memo ?? "")
    .replace(/^财付通[-—\s]*微信支付[-—\s]*/i, "")
    .replace(/^财付通[-—\s]*/i, "")
    .replace(/^微信支付[-—\s]*/i, "")
    .replace(/^支付宝[-—\s]*/i, "")
    .replace(/^美团支付[-—\s]*美团外卖\s*App[-—\s]*/i, "")
    .replace(/^美团支付[-—\s]*/i, "")
    .replace(/^银联[-—\s]*/i, "")
    .trim();

  return cleaned || String(counterparty ?? "").split("/").at(-1)?.trim() || "银行交易";
}

export async function parseBillFile(file) {
  const extension = file.name.toLowerCase().split(".").pop();

  if (extension === "csv") {
    return parseAlipayCsv(file);
  }

  if (extension === "xls") {
    return parseBankXls(file);
  }

  if (extension === "xlsx") {
    const parsed = await parseWechatBill(file);
    return {
      ...parsed,
      source: "wechat",
      records: parsed.records.map((record) => ({
        ...record,
        source: "wechat",
        sourceName: "微信",
        date: String(record.occurredAt).slice(0, 10),
      })),
    };
  }

  throw new Error("仅支持微信或银行 .xlsx、银行 .xls 和支付宝 .csv 账单。");
}
