const fs = require("node:fs/promises");
const path = require("node:path");
const { XMLParser } = require("fast-xml-parser");
const { imageSize } = require("image-size");
const JSZip = require("jszip");
const { PDFParse } = require("pdf-parse");
const mammoth = require("mammoth");
const XLSX = require("xlsx");

const PLAIN_TEXT_EXTENSIONS = [".md", ".txt", ".js", ".ts", ".json", ".html", ".csv"];
const COMPLEX_DOCUMENT_EXTENSIONS = [".pdf", ".docx", ".xlsx", ".xls", ".pptx"];
const IMAGE_EXTENSIONS = [
  ".avif",
  ".bmp",
  ".cur",
  ".gif",
  ".heic",
  ".heif",
  ".icns",
  ".ico",
  ".jpeg",
  ".jpg",
  ".png",
  ".psd",
  ".svg",
  ".tga",
  ".tif",
  ".tiff",
  ".webp",
];
const UNSUPPORTED_DOCUMENT_EXTENSIONS = [".doc", ".ppt"];
const SUPPORTED_READ_EXTENSIONS = [
  ...PLAIN_TEXT_EXTENSIONS,
  ...COMPLEX_DOCUMENT_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
];
const MAX_PLAIN_TEXT_BYTES = 1.5 * 1024 * 1024;
const MAX_COMPLEX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_INLINE_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_SPREADSHEET_SHEETS = 12;
const MAX_SPREADSHEET_ROWS_PER_SHEET = 80;
const MAX_SPREADSHEET_COLUMNS_PER_SHEET = 24;
const MAX_PRESENTATION_SLIDES = 80;

async function extractReadableFileText(filePath, { maxChars = 18000 } = {}) {
  const absolutePath = path.resolve(filePath);
  const extension = path.extname(absolutePath).toLowerCase();
  const stats = await fs.stat(absolutePath);

  if (UNSUPPORTED_DOCUMENT_EXTENSIONS.includes(extension)) {
    const message =
      extension === ".ppt"
        ? "暂时不支持旧版 .ppt 文件，请先另存为 .pptx 后再读取。"
        : "暂时不支持旧版 .doc 文件，请先另存为 .docx 后再读取。";

    return {
      ok: false,
      message,
    };
  }

  if (!SUPPORTED_READ_EXTENSIONS.includes(extension)) {
    return {
      ok: false,
      message: `暂时只支持读取这些文件：${SUPPORTED_READ_EXTENSIONS.join(", ")}`,
    };
  }

  if (PLAIN_TEXT_EXTENSIONS.includes(extension)) {
    return extractPlainTextFile(absolutePath, stats, maxChars);
  }

  if (IMAGE_EXTENSIONS.includes(extension)) {
    if (stats.size > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        message: `图片太大了，当前限制 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB：${absolutePath}`,
      };
    }

    return extractImageFile(absolutePath, stats, maxChars);
  }

  if (stats.size > MAX_COMPLEX_DOCUMENT_BYTES) {
    return {
      ok: false,
      message: `文件太大了，当前复杂文档限制 ${Math.round(MAX_COMPLEX_DOCUMENT_BYTES / 1024 / 1024)}MB：${absolutePath}`,
    };
  }

  if (extension === ".pdf") {
    return extractPdfFile(absolutePath, stats, maxChars);
  }

  if (extension === ".docx") {
    return extractDocxFile(absolutePath, stats, maxChars);
  }

  if (extension === ".xlsx" || extension === ".xls") {
    return extractSpreadsheetFile(absolutePath, stats, maxChars);
  }

  if (extension === ".pptx") {
    return extractPresentationFile(absolutePath, stats, maxChars);
  }

  return {
    ok: false,
    message: `暂时不能读取这个文件类型：${extension}`,
  };
}

async function extractPlainTextFile(filePath, stats, maxChars) {
  if (stats.size > MAX_PLAIN_TEXT_BYTES) {
    return {
      ok: false,
      message: `文本文件太大了，当前限制 ${Math.round(MAX_PLAIN_TEXT_BYTES / 1024)}KB：${filePath}`,
    };
  }

  const raw = await fs.readFile(filePath, "utf8");

  return createExtractResult(filePath, stats, raw, maxChars, {
    kind: "text",
  });
}

async function extractPdfFile(filePath, stats, maxChars) {
  let parser = null;

  try {
    const data = await fs.readFile(filePath);

    parser = new PDFParse({ data });

    const result = await parser.getText();
    const text = normalizeExtractedText(result.text);

    return createExtractResult(filePath, stats, text, maxChars, {
      kind: "pdf",
      metadata: {
        pages: Number(result.total ?? result.pages?.length ?? 0) || null,
      },
    });
  } catch (error) {
    return {
      ok: false,
      message: `PDF 解析失败：${getErrorMessage(error)}`,
    };
  } finally {
    if (parser) {
      await parser.destroy().catch(() => {});
    }
  }
}

async function extractDocxFile(filePath, stats, maxChars) {
  try {
    const result = await mammoth.extractRawText({ path: filePath });
    const text = normalizeExtractedText(result.value);

    return createExtractResult(filePath, stats, text, maxChars, {
      kind: "docx",
      metadata: {
        warnings: Array.isArray(result.messages) ? result.messages.length : 0,
      },
    });
  } catch (error) {
    return {
      ok: false,
      message: `DOCX 解析失败：${getErrorMessage(error)}`,
    };
  }
}

async function extractSpreadsheetFile(filePath, stats, maxChars) {
  try {
    const workbook = XLSX.readFile(filePath, {
      cellFormula: false,
      cellHTML: false,
      cellNF: false,
      cellStyles: false,
      raw: false,
    });
    const sheetNames = workbook.SheetNames.slice(0, MAX_SPREADSHEET_SHEETS);
    const blocks = sheetNames.map((sheetName, index) => {
      const worksheet = workbook.Sheets[sheetName];
      const sheetText = extractWorksheetText(worksheet);

      return [
        `工作表 ${index + 1}：${sheetName}`,
        sheetText || "这个工作表没有可读单元格。",
      ].join("\n");
    });

    if (workbook.SheetNames.length > sheetNames.length) {
      blocks.push(`还有 ${workbook.SheetNames.length - sheetNames.length} 个工作表未展开。`);
    }

    return createExtractResult(filePath, stats, normalizeExtractedText(blocks.join("\n\n")), maxChars, {
      kind: "spreadsheet",
      metadata: {
        sheetCount: workbook.SheetNames.length,
        sheets: workbook.SheetNames,
      },
    });
  } catch (error) {
    return {
      ok: false,
      message: `表格解析失败：${getErrorMessage(error)}`,
    };
  }
}

async function extractPresentationFile(filePath, stats, maxChars) {
  try {
    const data = await fs.readFile(filePath);
    const zip = await JSZip.loadAsync(data);
    const slideEntries = Object.values(zip.files)
      .filter((entry) => !entry.dir && /^ppt\/slides\/slide\d+\.xml$/i.test(entry.name))
      .sort((a, b) => getSlideNumber(a.name) - getSlideNumber(b.name))
      .slice(0, MAX_PRESENTATION_SLIDES);

    const parser = new XMLParser({
      ignoreAttributes: true,
      removeNSPrefix: true,
      trimValues: true,
    });
    const slides = [];

    for (const [index, entry] of slideEntries.entries()) {
      const xml = await entry.async("text");
      const parsed = parser.parse(xml);
      const textItems = [];

      collectXmlTextNodes(parsed, textItems);

      slides.push({
        index: getSlideNumber(entry.name) || index + 1,
        text: dedupeAdjacent(textItems.map(normalizeInlineText).filter(Boolean)).join("\n"),
      });
    }

    const blocks = slides.map((slide) =>
      [`幻灯片 ${slide.index}`, slide.text || "这一页没有提取到文字。"].join("\n"),
    );

    return createExtractResult(filePath, stats, normalizeExtractedText(blocks.join("\n\n")), maxChars, {
      kind: "presentation",
      metadata: {
        slideCount: slideEntries.length,
        truncatedSlides: Object.values(zip.files).filter(
          (entry) => !entry.dir && /^ppt\/slides\/slide\d+\.xml$/i.test(entry.name),
        ).length - slideEntries.length,
      },
    });
  } catch (error) {
    return {
      ok: false,
      message: `PPTX 解析失败：${getErrorMessage(error)}`,
    };
  }
}

async function extractImageFile(filePath, stats, maxChars) {
  try {
    const data = await fs.readFile(filePath);
    const info = imageSize(data);
    const mimeType = getImageMimeType(path.extname(filePath), info.type);
    const lines = [
      "图片信息：",
      `文件名：${path.basename(filePath)}`,
      `格式：${info.type || path.extname(filePath).slice(1) || "unknown"}`,
      info.width && info.height ? `尺寸：${info.width} x ${info.height}` : "",
      `大小：${formatBytes(stats.size)}`,
      mimeType ? `MIME：${mimeType}` : "",
      "说明：已读取图片元信息；如果当前 AI 模型支持视觉，总结图片时会尝试识别画面内容。",
    ];

    return createExtractResult(filePath, stats, lines.filter(Boolean).join("\n"), maxChars, {
      kind: "image",
      metadata: {
        width: info.width ?? null,
        height: info.height ?? null,
        imageType: info.type ?? "",
        mimeType,
      },
    });
  } catch (error) {
    return {
      ok: false,
      message: `图片读取失败：${getErrorMessage(error)}`,
    };
  }
}

function createExtractResult(filePath, stats, rawText, maxChars, extra = {}) {
  const content = rawText.slice(0, maxChars);

  return {
    ok: true,
    file: {
      name: path.basename(filePath),
      path: filePath,
      extension: path.extname(filePath).toLowerCase(),
      size: stats.size,
      kind: extra.kind ?? "text",
    },
    content,
    lineCount: rawText ? rawText.split(/\r?\n/).length : 0,
    truncated: rawText.length > content.length,
    metadata: extra.metadata ?? {},
  };
}

function normalizeExtractedText(text) {
  return String(text ?? "")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function isPlainTextExtension(extension) {
  return PLAIN_TEXT_EXTENSIONS.includes(String(extension).toLowerCase());
}

function isImageExtension(extension) {
  return IMAGE_EXTENSIONS.includes(String(extension).toLowerCase());
}

async function createImageDataUrl(filePath) {
  const absolutePath = path.resolve(filePath);
  const extension = path.extname(absolutePath).toLowerCase();

  if (!isImageExtension(extension)) {
    return {
      ok: false,
      message: "这个文件不是支持的图片格式。",
    };
  }

  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_INLINE_IMAGE_BYTES) {
    return {
      ok: false,
      message: `图片超过视觉识别的内联限制 ${Math.round(MAX_INLINE_IMAGE_BYTES / 1024 / 1024)}MB。`,
    };
  }

  const data = await fs.readFile(absolutePath);
  const mimeType = getImageMimeType(extension);

  return {
    ok: true,
    dataUrl: `data:${mimeType};base64,${data.toString("base64")}`,
    mimeType,
  };
}

function extractWorksheetText(worksheet) {
  if (!worksheet?.["!ref"]) return "";

  const range = XLSX.utils.decode_range(worksheet["!ref"]);
  const endRow = Math.min(range.e.r, range.s.r + MAX_SPREADSHEET_ROWS_PER_SHEET - 1);
  const endColumn = Math.min(range.e.c, range.s.c + MAX_SPREADSHEET_COLUMNS_PER_SHEET - 1);
  const lines = [];

  for (let row = range.s.r; row <= endRow; row += 1) {
    const values = [];

    for (let column = range.s.c; column <= endColumn; column += 1) {
      const address = XLSX.utils.encode_cell({ r: row, c: column });
      const cell = worksheet[address];
      const value = normalizeInlineText(cell?.w ?? cell?.v ?? "");

      values.push(value);
    }

    while (values.length && !values[values.length - 1]) {
      values.pop();
    }

    if (values.some(Boolean)) {
      lines.push(values.join(" | "));
    }
  }

  const rowCount = range.e.r - range.s.r + 1;
  const columnCount = range.e.c - range.s.c + 1;

  if (rowCount > MAX_SPREADSHEET_ROWS_PER_SHEET || columnCount > MAX_SPREADSHEET_COLUMNS_PER_SHEET) {
    lines.push(
      `已截取前 ${Math.min(rowCount, MAX_SPREADSHEET_ROWS_PER_SHEET)} 行、${Math.min(
        columnCount,
        MAX_SPREADSHEET_COLUMNS_PER_SHEET,
      )} 列；原表约 ${rowCount} 行 x ${columnCount} 列。`,
    );
  }

  return lines.join("\n");
}

function collectXmlTextNodes(value, result) {
  if (typeof value === "string" || typeof value === "number") return;
  if (Array.isArray(value)) {
    value.forEach((item) => collectXmlTextNodes(item, result));
    return;
  }

  if (!value || typeof value !== "object") return;

  for (const [key, child] of Object.entries(value)) {
    if (key === "t") {
      if (Array.isArray(child)) {
        child.forEach((item) => {
          if (typeof item === "string" || typeof item === "number") {
            result.push(String(item));
          } else {
            collectXmlTextNodes(item, result);
          }
        });
      } else if (typeof child === "string" || typeof child === "number") {
        result.push(String(child));
      } else {
        collectXmlTextNodes(child, result);
      }
      continue;
    }

    collectXmlTextNodes(child, result);
  }
}

function getSlideNumber(fileName) {
  return Number(fileName.match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
}

function normalizeInlineText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

function dedupeAdjacent(values) {
  const result = [];

  for (const value of values) {
    if (value && value !== result[result.length - 1]) {
      result.push(value);
    }
  }

  return result;
}

function getImageMimeType(extension, detectedType = "") {
  const ext = String(extension || "").toLowerCase();
  const type = String(detectedType || "").toLowerCase();
  const normalized = type || ext.replace(/^\./, "");
  const mimeMap = {
    avif: "image/avif",
    bmp: "image/bmp",
    cur: "image/x-icon",
    gif: "image/gif",
    heic: "image/heic",
    heif: "image/heif",
    icns: "image/icns",
    ico: "image/x-icon",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    png: "image/png",
    psd: "image/vnd.adobe.photoshop",
    svg: "image/svg+xml",
    tga: "image/x-tga",
    tif: "image/tiff",
    tiff: "image/tiff",
    webp: "image/webp",
  };

  return mimeMap[normalized] ?? mimeMap[ext.replace(/^\./, "")] ?? "application/octet-stream";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

module.exports = {
  COMPLEX_DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  PLAIN_TEXT_EXTENSIONS,
  SUPPORTED_READ_EXTENSIONS,
  UNSUPPORTED_DOCUMENT_EXTENSIONS,
  createImageDataUrl,
  extractReadableFileText,
  isImageExtension,
  isPlainTextExtension,
};
