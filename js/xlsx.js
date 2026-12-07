const XML_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REQUIRED_HEADERS = [
  "交易时间",
  "交易类型",
  "交易对方",
  "商品",
  "收/支",
  "金额(元)",
  "当前状态",
  "交易单号",
];

function getElementsByLocalName(root, name) {
  return Array.from(root.getElementsByTagNameNS(XML_NS, name));
}

function getText(node) {
  return node?.textContent?.trim() ?? "";
}

function parseXml(xml) {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const parserError = document.querySelector("parsererror");
  if (parserError) {
    throw new Error("账单文件内容无法解析。");
  }
  return document;
}

function columnIndexFromReference(reference) {
  const letters = String(reference ?? "").match(/[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) {
    return -1;
  }

  let index = 0;
  for (const letter of letters) {
    index = index * 26 + letter.charCodeAt(0) - 64;
  }
  return index - 1;
}

function parseSharedStrings(xml) {
  if (!xml) {
    return [];
  }

  const document = parseXml(xml);
  return getElementsByLocalName(document, "si").map((item) => (
    getElementsByLocalName(item, "t").map(getText).join("")
  ));
}

function parseCell(cell, sharedStrings) {
  const type = cell.getAttribute("t");

  if (type === "inlineStr") {
    return getElementsByLocalName(cell, "t").map(getText).join("");
  }

  const valueNode = getElementsByLocalName(cell, "v")[0];
  const raw = getText(valueNode);

  if (raw === "") {
    return "";
  }

  if (type === "s") {
    return sharedStrings[Number(raw)] ?? "";
  }

  if (type === "str") {
    return raw;
  }

  if (type === "b") {
    return raw === "1";
  }

  const number = Number(raw);
  return Number.isFinite(number) ? number : raw;
}

function parseWorksheet(xml, sharedStrings) {
  const document = parseXml(xml);
  return getElementsByLocalName(document, "row").map((row) => {
    const cells = new Map();
    for (const cell of getElementsByLocalName(row, "c")) {
      const index = columnIndexFromReference(cell.getAttribute("r"));
      if (index >= 0) {
        cells.set(index, parseCell(cell, sharedStrings));
      }
    }

    return {
      rowNumber: Number(row.getAttribute("r")),
      cells,
    };
  });
}

function formatDateParts(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getUTCFullYear(),
    "-",
    pad(date.getUTCMonth() + 1),
    "-",
    pad(date.getUTCDate()),
    " ",
    pad(date.getUTCHours()),
    ":",
    pad(date.getUTCMinutes()),
    ":",
    pad(date.getUTCSeconds()),
  ].join("");
}

function excelSerialToDateTime(serial) {
  const wholeSeconds = Math.round(serial * 86400);
  const epoch = Date.UTC(1899, 11, 30);
  return formatDateParts(new Date(epoch + wholeSeconds * 1000));
}

function normalizeDateTime(value) {
  if (typeof value === "number" && value > 20000) {
    return excelSerialToDateTime(value);
  }

  const text = String(value ?? "").trim();
  const match = text.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/,
  );

  if (!match) {
    return text;
  }

  const pad = (part, fallback = "00") => String(part ?? fallback).padStart(2, "0");
  return `${match[1]}-${pad(match[2])}-${pad(match[3])} ${pad(match[4])}:${pad(match[5])}:${pad(match[6])}`;
}

function parseAmount(value) {
  if (typeof value === "number") {
    return value;
  }

  const cleaned = String(value ?? "").replace(/[¥￥,\s]/g, "");
  const amount = Number(cleaned);
  return Number.isFinite(amount) ? amount : 0;
}

function findHeaderRow(rows) {
  for (let index = 0; index < rows.length; index += 1) {
    const values = Array.from(rows[index].cells.values()).map((value) => String(value).trim());
    if (REQUIRED_HEADERS.every((header) => values.includes(header))) {
      return {
        index,
        columns: Object.fromEntries(
          Array.from(rows[index].cells.entries()).map(([column, value]) => [String(value).trim(), column]),
        ),
      };
    }
  }

  return null;
}

function extractMetadata(rows, headerIndex) {
  const preamble = rows
    .slice(0, headerIndex)
    .flatMap((row) => Array.from(row.cells.values()).map((value) => String(value)));
  const joined = preamble.join("\n");

  const nickname = joined.match(/微信昵称：\[(.*?)\]/)?.[1] ?? "";
  const range = joined.match(/起始时间：\[(.*?)\]\s*终止时间：\[(.*?)\]/);
  const summary = joined.match(/收入：(\d+)笔\s+([\d.]+)元[\s\S]*?支出：(\d+)笔\s+([\d.]+)元/);

  return {
    nickname,
    startAt: range?.[1] ?? "",
    endAt: range?.[2] ?? "",
    summaryIncomeCount: summary ? Number(summary[1]) : null,
    summaryIncomeAmount: summary ? Number(summary[2]) : null,
    summaryExpenseCount: summary ? Number(summary[3]) : null,
    summaryExpenseAmount: summary ? Number(summary[4]) : null,
  };
}

export async function parseWechatBill(file) {
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new Error("请选择微信支付导出的 .xlsx 账单文件。");
  }

  if (typeof JSZip === "undefined") {
    throw new Error("账单解析组件未能加载。");
  }

  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  const sharedStringsFile = archive.file("xl/sharedStrings.xml");
  const worksheetFile = archive.file("xl/worksheets/sheet1.xml");

  if (!worksheetFile) {
    throw new Error("没有找到账单工作表。");
  }

  const sharedStrings = sharedStringsFile
    ? parseSharedStrings(await sharedStringsFile.async("string"))
    : [];
  const rows = parseWorksheet(await worksheetFile.async("string"), sharedStrings);
  const header = findHeaderRow(rows);

  if (!header) {
    throw new Error("未找到微信账单必要字段，请确认文件格式。");
  }

  const columns = header.columns;
  const records = [];

  for (const row of rows.slice(header.index + 1)) {
    const read = (headerName) => row.cells.get(columns[headerName]) ?? "";
    const occurredAt = normalizeDateTime(read("交易时间"));
    const type = String(read("交易类型") ?? "").trim();

    if (!occurredAt && !type) {
      continue;
    }

    records.push({
      sourceRow: row.rowNumber,
      occurredAt,
      month: occurredAt.slice(0, 7),
      type,
      merchant: String(read("交易对方") ?? "").trim(),
      product: String(read("商品") ?? "").trim(),
      direction: String(read("收/支") ?? "").trim(),
      amount: parseAmount(read("金额(元)")),
      paymentMethod: String(read("支付方式") ?? "").trim(),
      status: String(read("当前状态") ?? "").trim(),
      transactionNo: String(read("交易单号") ?? "").trim(),
      merchantNo: String(read("商户单号") ?? "").trim(),
      note: String(read("备注") ?? "").trim(),
    });
  }

  if (records.length === 0) {
    throw new Error("账单中没有可导入的交易记录。");
  }

  return {
    fileName: file.name,
    metadata: extractMetadata(rows, header.index),
    records,
  };
}
