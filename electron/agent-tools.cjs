const { execFile } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const JSZip = require("jszip");
const XLSX = require("xlsx");
const fontkit = require("@pdf-lib/fontkit");
const { PDFDocument, StandardFonts, degrees, rgb } = require("pdf-lib");
const sharp = require("sharp");
const {
  PLAIN_TEXT_EXTENSIONS,
  SUPPORTED_READ_EXTENSIONS,
  UNSUPPORTED_DOCUMENT_EXTENSIONS,
  createImageDataUrl,
  extractReadableFileText,
  isImageExtension,
  isPlainTextExtension,
} = require("./document-reader.cjs");

const execFileAsync = promisify(execFile);

const MAX_TEXT_LENGTH = 220;
const MAX_SEARCH_RESULTS = 30;
const MAX_SEARCH_VISITS = 6000;
const MAX_EXACT_FILE_VISITS = 30000;
const MAX_SUMMARY_FILE_CHARS = 18000;
const MAX_FOLDER_FILES = 24;
const MAX_FOLDER_CHARS_PER_FILE = 2400;
const MAX_MULTI_FILE_SUMMARY_FILES = 30;
const MAX_CODE_LOCATE_MATCHES = 24;
const MAX_CODE_LOCATE_FILE_BYTES = 900 * 1024;
const MAX_SECRET_SCAN_FILES = 800;
const MAX_SECRET_FINDINGS = 80;
const MAX_SECRET_SCAN_BYTES = 900 * 1024;
const MAX_EDIT_FILE_BYTES = 220 * 1024;
const MAX_EDIT_TEXT_ARG_CHARS = 120000;
const MAX_CREATE_FILE_CHARS = 60000;
const MAX_BATCH_EDIT_FILES = 40;
const MAX_OFFICE_REPLACE_TEXT_LENGTH = 4000;
const MAX_OFFICE_REPLACEMENT_LENGTH = 12000;
const MAX_PDF_ANNOTATION_TEXT = 1000;
const MAX_IMAGE_EDIT_BYTES = 35 * 1024 * 1024;
const MAX_PPTX_PREVIEW_SLIDES = 80;
const MAX_PDF_MERGE_FILES = 20;
const MAX_PDF_PAGE_OPERATIONS = 500;
const MAX_MULTI_CODE_FILES = 8;
const MAX_MULTI_CODE_FILE_BYTES = 180 * 1024;
const MAX_MULTI_CODE_PROMPT_CHARS = 90000;
const PROPOSAL_TTL_MS = 30 * 60 * 1000;
const MAX_EDIT_HISTORY = 80;
const MAX_VALIDATION_OUTPUT_CHARS = 12000;
const VALIDATION_TIMEOUT_MS = 120000;
const MAX_DOCX_REMOVED_TEXT_PREVIEW = 80;
const MAX_SPREADSHEET_PREVIEW_ROWS = 40;
const MAX_SPREADSHEET_EDIT_CELLS = 5000;
const MAX_CSV_EDIT_ROWS = 5000;
const SUPPORTED_FILE_EXTENSIONS = SUPPORTED_READ_EXTENSIONS;
const SUPPORTED_TEXT_EXTENSIONS = SUPPORTED_READ_EXTENSIONS;
const CODE_AND_CONFIG_EXTENSIONS = [
  ".cjs",
  ".mjs",
  ".jsx",
  ".tsx",
  ".css",
  ".scss",
  ".less",
  ".vue",
  ".svelte",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".env",
  ".npmrc",
  ".yarnrc",
  ".bashrc",
  ".zshrc",
  ".sh",
  ".bash",
  ".zsh",
  ".py",
  ".java",
  ".go",
  ".rs",
  ".php",
  ".rb",
  ".xml",
  ".csv",
];
const SCANNABLE_TEXT_EXTENSIONS = uniqueStringList([
  ...PLAIN_TEXT_EXTENSIONS,
  ...CODE_AND_CONFIG_EXTENSIONS,
]);
const SUMMARY_FILE_EXTENSIONS = uniqueStringList([
  ...SUPPORTED_READ_EXTENSIONS,
  ...SCANNABLE_TEXT_EXTENSIONS,
]);
const SCANNABLE_TEXT_FILENAMES = new Set([
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".npmrc",
  ".yarnrc",
  ".bashrc",
  ".zshrc",
]);
const SKIPPED_DIRS = new Set([
  ".git",
  ".idea",
  ".next",
  ".nuxt",
  ".svn",
  ".vscode",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
]);

const DEFAULT_APP_ALIASES = [
  { alias: "vscode", appName: "Visual Studio Code" },
  { alias: "vs code", appName: "Visual Studio Code" },
  { alias: "代码", appName: "Visual Studio Code" },
  { alias: "编辑器", appName: "Visual Studio Code" },
  { alias: "网易云", appName: "网易云音乐" },
  { alias: "网易云音乐", appName: "网易云音乐" },
  { alias: "qq音乐", appName: "QQ音乐" },
  { alias: "浏览器", appName: "Safari" },
  { alias: "safari", appName: "Safari" },
  { alias: "chrome", appName: "Google Chrome" },
  { alias: "谷歌浏览器", appName: "Google Chrome" },
  { alias: "微信", appName: "WeChat" },
  { alias: "wechat", appName: "WeChat" },
  { alias: "qq", appName: "QQ" },
  { alias: "终端", appName: "Terminal" },
  { alias: "terminal", appName: "Terminal" },
  { alias: "访达", appName: "Finder" },
  { alias: "finder", appName: "Finder" },
  { alias: "备忘录", appName: "Notes" },
  { alias: "日历", appName: "Calendar" },
  { alias: "提醒事项", appName: "Reminders" },
];

function createAgentTools({ emitPetSay, getAppAliases, getDefaultSearchRoots, summarizeText } = {}) {
  const tools = new Map();
  const editProposals = new Map();
  const editHistory = [];
  const backupRecords = [];

  registerTool(tools, {
    name: "pet_say",
    label: "桌宠说话",
    description: "让桌宠用气泡说一句话。",
    risk: "low",
    async run(args = {}) {
      const text = sanitizeText(args.text);

      if (!text) {
        return {
          ok: false,
          message: "没有拿到要说的话。",
        };
      }

      const delivered = emitPetSay?.(text) !== false;

      return {
        ok: delivered,
        message: delivered ? `我已经说了：${text}` : "桌宠窗口还没有准备好。",
        data: { text },
      };
    },
  });

  registerTool(tools, {
    name: "open_app",
    label: "打开应用",
    description: "打开电脑上已经安装的软件。",
    risk: "low",
    async run(args = {}) {
      const appName = sanitizeText(args.appName ?? args.query, 80);

      if (!appName) {
        return {
          ok: false,
          message: "没有拿到要打开的软件名。",
        };
      }

      const candidates = resolveAppCandidates(appName, getAppAliases?.());
      const attempted = [];
      let lastError = null;

      for (const candidate of candidates) {
        attempted.push(candidate);

        try {
          await openApplication(candidate);

          return {
            ok: true,
            message: `已打开 ${candidate}。`,
            data: {
              appName: candidate,
              requestedName: appName,
              attempted,
            },
          };
        } catch (error) {
          lastError = error;
          // Try the next alias candidate.
        }
      }

      return {
        ok: false,
        message: `没找到这个应用：${appName}。可以在设置页添加别名，或确认软件已经安装。`,
        data: {
          requestedName: appName,
          attempted,
          reason: lastError instanceof Error ? lastError.message : String(lastError ?? ""),
        },
      };
    },
  });

  registerTool(tools, {
    name: "search_files",
    label: "搜索文件",
    description: "按文件名搜索文本、PDF、Office 和图片文件。",
    risk: "low",
    async run(args = {}) {
      const query = sanitizeText(args.query ?? args.keyword ?? args.name, 120);
      const root = sanitizeText(args.root ?? args.path, 500);
      const extensions = normalizeExtensions(args.extensions);
      const limit = clampInteger(args.limit, 1, MAX_SEARCH_RESULTS, MAX_SEARCH_RESULTS);
      const modifiedWithinDays = clampInteger(args.modifiedWithinDays ?? args.days, 0, 3650, 0);

      const roots = resolveSearchRoots(root, getDefaultSearchRoots?.());
      const result = await searchFiles({ query, roots, extensions, limit, modifiedWithinDays });
      const searchText = query || formatSearchFilters({ root, extensions, modifiedWithinDays });

      if (result.files.length === 0) {
        return {
          ok: false,
          message: `没有找到和「${searchText}」匹配的文件。`,
          data: result,
        };
      }

      return {
        ok: true,
        message: formatSearchResultMessage(searchText, result.files),
        data: result,
      };
    },
  });

  registerTool(tools, {
    name: "open_file",
    label: "打开文件",
    description: "用系统默认应用打开本地文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要打开的文件路径或文件名。",
        };
      }

      const resolved = await resolveTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      await openFilePath(resolved.path);

      return {
        ok: true,
        message: `已用默认应用打开 ${path.basename(resolved.path)}。`,
        data: {
          file: {
            name: path.basename(resolved.path),
            path: resolved.path,
            extension: path.extname(resolved.path).toLowerCase(),
            kind: "file",
          },
        },
      };
    },
  });

  registerTool(tools, {
    name: "read_file",
    label: "读取文件",
    description: "读取文本、PDF、Office 和图片文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要读取的文件路径或文件名。",
        };
      }

      const resolved = await resolveTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const readResult = await readTextFile(resolved.path);

      if (!readResult.ok) return readResult;

      return {
        ok: true,
        message: formatReadFileMessage(readResult),
        data: readResult,
      };
    },
  });

  registerTool(tools, {
    name: "summarize_file",
    label: "总结文件",
    description: "读取文本、PDF、Office 或图片文件并调用 AI 总结。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要总结的文件路径或文件名。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "总结工具还没有接上 AI。",
        };
      }

      const resolved = await resolveSummaryFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const readResult = await readSummaryFile(resolved.path, MAX_SUMMARY_FILE_CHARS);

      if (!readResult.ok) return readResult;

      const summaryInput = await buildFileSummaryInput(readResult, instruction);
      const summary = await summarizeText(summaryInput);

      if (!summary.ok) {
        return {
          ok: false,
          message: summary.error ?? "文件总结失败。",
          data: { file: readResult.file },
        };
      }

      return {
        ok: true,
        message: `已总结 ${readResult.file.name}：\n${summary.content}`,
        data: {
          file: readResult.file,
          summary: summary.content,
          truncated: readResult.truncated,
        },
      };
    },
  });

  registerTool(tools, {
    name: "summarize_files",
    label: "总结多个文件",
    description: "读取多个文本、PDF、Office 或图片文件并调用 AI 汇总。",
    risk: "low",
    async run(args = {}) {
      const targets = normalizePathList(args.paths ?? args.files ?? args.path ?? args.query);
      const instruction = sanitizeText(args.instruction, 1000);

      if (targets.length === 0) {
        return {
          ok: false,
          message: "没有拿到要总结的文件列表。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "总结工具还没有接上 AI。",
        };
      }

      const resolvedFiles = [];
      const errors = [];
      const seen = new Set();

      for (const target of targets.slice(0, MAX_MULTI_FILE_SUMMARY_FILES)) {
        const resolved = await resolveSummaryFile(target, getDefaultSearchRoots?.());

        if (!resolved.ok) {
          errors.push({ target, message: resolved.message });
          continue;
        }

        const key = resolved.path.toLowerCase();

        if (seen.has(key)) continue;

        seen.add(key);
        resolvedFiles.push(resolved.path);
      }

      if (resolvedFiles.length === 0) {
        return {
          ok: false,
          message: `没有成功找到可总结的文件。${errors[0]?.message ?? ""}`.trim(),
          data: { errors },
        };
      }

      const snapshots = [];

      for (const filePath of resolvedFiles) {
        const readResult = await readSummaryFile(filePath, MAX_FOLDER_CHARS_PER_FILE);

        if (readResult.ok) {
          snapshots.push(readResult);
        } else {
          errors.push({ target: filePath, message: readResult.message });
        }
      }

      if (snapshots.length === 0) {
        return {
          ok: false,
          message: "找到了一些文件，但没有成功读取内容。",
          data: { files: resolvedFiles.map((filePath) => ({ path: filePath })), errors },
        };
      }

      const summary = await summarizeText(buildFilesSummaryPrompt(snapshots, instruction));

      if (!summary.ok) {
        return {
          ok: false,
          message: summary.error ?? "多文件总结失败。",
          data: {
            files: snapshots.map((snapshot) => snapshot.file),
            errors,
          },
        };
      }

      return {
        ok: true,
        message: `已总结 ${snapshots.length} 个文件：\n${summary.content}`,
        data: {
          files: snapshots.map((snapshot) => snapshot.file),
          summary: summary.content,
          errors,
          omittedFileCount: Math.max(0, targets.length - snapshots.length),
        },
      };
    },
  });

  registerTool(tools, {
    name: "locate_code",
    label: "定位代码",
    description: "在代码或配置文件里查找关键词并返回附近代码位置。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.file ?? args.fileName ?? args.target, 500);
      const keyword = sanitizeText(args.query ?? args.keyword ?? args.term ?? args.symbol ?? args.contains ?? args.text, 200);
      const query = sanitizeText(args.search ?? args.codeQuery ?? args.content ?? args.about, 200) || keyword;

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要定位的代码文件名或路径。",
        };
      }

      if (!query) {
        return {
          ok: false,
          message: "没有拿到要查找的代码关键词。",
        };
      }

      const resolved = await resolveCodeFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const readResult = await readCodeTextFile(resolved.path);

      if (!readResult.ok) return readResult;

      const matches = locateCodeMatches(readResult.content, query, MAX_CODE_LOCATE_MATCHES);

      if (matches.length === 0) {
        return {
          ok: false,
          message: `在 ${path.basename(resolved.path)} 里没有定位到「${query}」。`,
          data: {
            file: readResult.file,
            query,
            matches: [],
          },
        };
      }

      return {
        ok: true,
        message: formatCodeLocationMessage(readResult.file, query, matches),
        data: {
          file: readResult.file,
          query,
          matches,
        },
      };
    },
  });

  registerTool(tools, {
    name: "scan_for_secrets",
    label: "扫描敏感信息",
    description: "扫描文件或文件夹中可能泄露的 API key、token、密码、私钥等。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.root ?? args.query, 500) || "当前项目";
      const modifiedWithinDays = clampInteger(args.modifiedWithinDays ?? args.days, 0, 3650, 0);
      const resolved = await resolveScanTarget(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const scanResult =
        resolved.kind === "directory"
          ? await scanDirectoryForSecrets(resolved.path, { modifiedWithinDays })
          : await scanFileForSecrets(resolved.path);

      return {
        ok: true,
        message: formatSecretScanMessage(scanResult),
        data: scanResult,
      };
    },
  });

  registerTool(tools, {
    name: "summarize_folder",
    label: "总结文件夹",
    description: "汇总文件夹内的文本、PDF、Office 和图片文件并调用 AI 总结。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.folder ?? args.root, 500);
      const instruction = sanitizeText(args.instruction, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要总结的文件夹路径或名称。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "总结工具还没有接上 AI。",
        };
      }

      const resolved = await resolveDirectory(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const files = await collectTextFiles(resolved.path, {
        query: "",
        extensions: SUMMARY_FILE_EXTENSIONS,
        limit: MAX_FOLDER_FILES,
        includeContentMatches: false,
      });

      if (files.files.length === 0) {
        return {
          ok: false,
          message: `这个文件夹里没有找到支持的文件：${resolved.path}`,
          data: { folder: resolved.path },
        };
      }

      const snapshots = [];

      for (const file of files.files.slice(0, MAX_FOLDER_FILES)) {
        const readResult = await readSummaryFile(file.path, MAX_FOLDER_CHARS_PER_FILE);

        if (readResult.ok) {
          snapshots.push(readResult);
        }
      }

      if (snapshots.length === 0) {
        return {
          ok: false,
          message: "找到了一些文件，但没有成功读取内容。",
          data: { folder: resolved.path, files: files.files },
        };
      }

      const summary = await summarizeText(buildFolderSummaryPrompt(resolved.path, snapshots, instruction));

      if (!summary.ok) {
        return {
          ok: false,
          message: summary.error ?? "文件夹总结失败。",
          data: { folder: resolved.path, files: files.files },
        };
      }

      return {
        ok: true,
        message: `已总结文件夹：${path.basename(resolved.path) || resolved.path}\n${summary.content}`,
        data: {
          folder: resolved.path,
          files: snapshots.map((snapshot) => snapshot.file),
          summary: summary.content,
          omittedFileCount: Math.max(0, files.totalMatches - snapshots.length),
        },
      };
    },
  });

  registerTool(tools, {
    name: "propose_file_edit",
    label: "生成文件修改提案",
    description: "读取文本文件，按要求生成新内容和 diff；不会直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!instruction) {
        return {
          ok: false,
          message: "没有拿到修改要求。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "文件修改需要先在设置里开启 AI。",
        };
      }

      const resolved = await resolveTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      if (path.extname(resolved.path).toLowerCase() === ".docx" && isRedTextRemovalInstruction(instruction)) {
        return proposeDocxRedTextRemoval(editProposals, resolved.path, instruction);
      }

      const original = await readEditableTextFile(resolved.path);

      if (!original.ok) return original;

      const aiResult = await summarizeText(buildEditGenerationPrompt(original, instruction));

      if (!aiResult.ok) {
        return {
          ok: false,
          message: aiResult.error ?? "生成修改内容失败。",
          data: { file: original.file },
        };
      }

      const newContent = extractGeneratedFileContent(aiResult.content);

      if (!newContent || newContent === original.content) {
        return {
          ok: false,
          message: "AI 没有生成有效的新内容，或者新内容和原文件完全一致。",
          data: { file: original.file },
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent,
        originalStat: original.stat,
        instruction,
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的修改提案。确认后才会写入文件。`,
        data: {
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "replace_text",
    label: "精确替换文本提案",
    description: "在纯文本、代码或配置文件中精确替换文本；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const searchText = coerceEditText(args.searchText ?? args.oldText ?? args.target ?? args.from);
      const replacement = coerceEditText(args.replacement ?? args.newText ?? args.to ?? "");
      const occurrence = args.occurrence ?? args.mode ?? "all";

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!searchText) {
        return {
          ok: false,
          message: "没有拿到要替换的原文本。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const replaced = replaceExactText(original.content, searchText, replacement, occurrence);

      if (!replaced.ok) {
        return {
          ok: false,
          message: replaced.message,
          data: { file: original.file },
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent: replaced.content,
        originalStat: original.stat,
        instruction: `精确替换 ${replaced.count} 处文本。`,
        metadata: {
          tool: "replace_text",
          replacementCount: replaced.count,
        },
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的精确替换提案：将替换 ${replaced.count} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "regex_replace",
    label: "正则替换提案",
    description: "在纯文本、代码或配置文件中按正则批量替换；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const pattern = coerceEditText(args.pattern ?? args.regex ?? args.search);
      const replacement = coerceEditText(args.replacement ?? args.newText ?? "");
      const flags = sanitizeRegexFlags(args.flags, args.global ?? true);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!pattern) {
        return {
          ok: false,
          message: "没有拿到正则表达式。",
        };
      }

      const regex = createSafeRegex(pattern, flags);

      if (!regex.ok) return regex;

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const replaced = replaceRegexText(original.content, regex.regex, replacement);

      if (!replaced.ok) {
        return {
          ok: false,
          message: replaced.message,
          data: { file: original.file },
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent: replaced.content,
        originalStat: original.stat,
        instruction: `正则替换 /${pattern}/${flags}，命中 ${replaced.count} 处。`,
        metadata: {
          tool: "regex_replace",
          pattern,
          flags,
          replacementCount: replaced.count,
        },
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的正则替换提案：命中 ${replaced.count} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "rewrite_section",
    label: "重写章节提案",
    description: "重写 Markdown/文本文件中指定标题下的章节；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const heading = sanitizeText(args.heading ?? args.section ?? args.title, 200);
      const explicitContent = coerceEditText(args.content ?? args.newContent ?? "");
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!heading) {
        return {
          ok: false,
          message: "没有拿到要重写的章节标题。",
        };
      }

      if (!explicitContent && !instruction) {
        return {
          ok: false,
          message: "没有拿到新章节内容或重写要求。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const section = findMarkdownSection(original.content, heading);

      if (!section.ok) {
        return {
          ok: false,
          message: section.message,
          data: { file: original.file },
        };
      }

      let newSectionContent = explicitContent;

      if (!newSectionContent) {
        if (typeof summarizeText !== "function") {
          return {
            ok: false,
            message: "章节重写需要先在设置里开启 AI，或者直接提供 newContent/content。",
          };
        }

        const aiResult = await summarizeText(buildSectionRewritePrompt(original, section, instruction));

        if (!aiResult.ok) {
          return {
            ok: false,
            message: aiResult.error ?? "生成章节内容失败。",
            data: { file: original.file },
          };
        }

        newSectionContent = extractGeneratedFileContent(aiResult.content);
      }

      const rewritten = rewriteMarkdownSection(original.content, section, newSectionContent);

      if (!rewritten.ok) return rewritten;

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent: rewritten.content,
        originalStat: original.stat,
        instruction: `重写章节：${heading}`,
        metadata: {
          tool: "rewrite_section",
          heading,
          startLine: section.headingLine + 1,
          endLine: section.endLine,
        },
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 中「${heading}」章节的重写提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "insert_text",
    label: "插入文本提案",
    description: "向文本、代码或配置文件插入内容；可按行号、文件开头/末尾、指定文本前后插入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const text = coerceEditText(args.text ?? args.content ?? args.insertText ?? args.value);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!text) {
        return {
          ok: false,
          message: "没有拿到要插入的文本。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const inserted = insertTextIntoContent(original.content, text, {
        line: args.line,
        column: args.column,
        position: args.position ?? args.where,
        beforeText: coerceEditText(args.beforeText ?? args.before ?? ""),
        afterText: coerceEditText(args.afterText ?? args.after ?? ""),
      });

      if (!inserted.ok) {
        return {
          ok: false,
          message: inserted.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, inserted.content, {
        instruction: inserted.instruction,
        metadata: {
          tool: "insert_text",
          index: inserted.index,
          insertedLength: text.length,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的插入文本提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "delete_text",
    label: "删除文本提案",
    description: "从文本、代码或配置文件删除内容；支持精确文本、正则或行号范围。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const deleted = deleteTextFromContent(original.content, {
        text: coerceEditText(args.text ?? args.searchText ?? args.target ?? ""),
        pattern: coerceEditText(args.pattern ?? args.regex ?? ""),
        flags: args.flags,
        startLine: args.startLine ?? args.lineStart ?? args.fromLine,
        endLine: args.endLine ?? args.lineEnd ?? args.toLine,
        line: args.line,
        occurrence: args.occurrence ?? args.mode ?? "all",
      });

      if (!deleted.ok) {
        return {
          ok: false,
          message: deleted.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, deleted.content, {
        instruction: deleted.instruction,
        metadata: {
          tool: "delete_text",
          deletionCount: deleted.count,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的删除文本提案：将删除 ${deleted.count} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "format_text_file",
    label: "格式化文本文件提案",
    description: "格式化文本/配置文件；JSON 会结构化格式化，其它文本会统一换行、清理行尾空格并确保末尾换行。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要格式化的文件路径或文件名。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const formatted = formatEditableTextContent(original.content, {
        extension: original.file.extension,
        trimTrailingWhitespace: args.trimTrailingWhitespace !== false,
        ensureFinalNewline: args.ensureFinalNewline !== false,
        collapseBlankLines: args.collapseBlankLines === true || String(args.collapseBlankLines).toLowerCase() === "true",
      });

      if (!formatted.ok) {
        return {
          ok: false,
          message: formatted.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, formatted.content, {
        instruction: formatted.instruction,
        metadata: {
          tool: "format_text_file",
          changes: formatted.changes,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的格式化提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "summarize_then_rewrite",
    label: "总结后重写提案",
    description: "先总结 Markdown/TXT 文件，再按要求重写为新的 Markdown/TXT 内容；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt ?? "在保留关键信息的基础上重写得更清晰。", 3000);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要重写的 Markdown/TXT 文件路径或文件名。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "总结后重写需要先在设置里开启 AI。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const aiResult = await summarizeText(buildSummarizeThenRewritePrompt(original, instruction));

      if (!aiResult.ok) {
        return {
          ok: false,
          message: aiResult.error ?? "总结后重写失败。",
          data: { file: original.file },
        };
      }

      const rewritten = extractGeneratedFileContent(aiResult.content);

      if (!rewritten) {
        return {
          ok: false,
          message: "AI 没有返回有效的新内容。",
          data: { file: original.file },
        };
      }

      const proposal = await createMarkdownOutputProposal(editProposals, original, rewritten, outputPath, getDefaultSearchRoots?.(), {
        instruction: `总结后重写：${instruction}`,
        metadata: {
          tool: "summarize_then_rewrite",
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的总结后重写提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "generate_toc",
    label: "生成目录提案",
    description: "为 Markdown/TXT 文件生成或更新 Markdown 目录；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要生成目录的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const toc = generateMarkdownToc(original.content, {
        minDepth: clampInteger(args.minDepth, 1, 6, 2),
        maxDepth: clampInteger(args.maxDepth, 1, 6, 4),
        title: sanitizeText(args.title ?? "目录", 80),
      });

      if (!toc.ok) {
        return {
          ok: false,
          message: toc.message,
          data: { file: original.file },
        };
      }

      const updated = upsertMarkdownToc(original.content, toc.content);
      const proposal = createTextEditProposal(editProposals, original, updated.content, {
        instruction: `生成/更新目录：${toc.items.length} 个条目。`,
        metadata: {
          tool: "generate_toc",
          itemCount: toc.items.length,
          insertedAt: updated.insertedAt,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的目录提案：${toc.items.length} 个条目。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "normalize_headings",
    label: "规范标题提案",
    description: "规范 Markdown/TXT 标题层级、空格和尾部 #；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要规范标题的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const normalized = normalizeMarkdownHeadings(original.content, {
        baseLevel: clampInteger(args.baseLevel ?? args.startLevel, 1, 6, 1),
        preventJumps: args.preventJumps !== false,
      });

      if (!normalized.ok) {
        return {
          ok: false,
          message: normalized.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, normalized.content, {
        instruction: `规范 Markdown 标题：处理 ${normalized.changedCount} 处。`,
        metadata: {
          tool: "normalize_headings",
          headingCount: normalized.headingCount,
          changedCount: normalized.changedCount,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的标题规范提案：处理 ${normalized.changedCount} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "extract_action_items",
    label: "提取行动项",
    description: "从 Markdown/TXT 文件中提取 TODO、待办、行动项、未完成 checkbox；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const limit = clampInteger(args.limit, 1, 100, 30);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要提取行动项的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const items = extractMarkdownActionItems(original.content, { limit });

      if (items.length === 0) {
        return {
          ok: true,
          message: `${original.file.name} 里没有提取到明显的行动项。`,
          data: {
            file: original.file,
            actionItems: [],
          },
        };
      }

      return {
        ok: true,
        message: formatActionItemsMessage(original.file.name, items),
        data: {
          file: original.file,
          actionItems: items,
        },
      };
    },
  });

  registerTool(tools, {
    name: "append_daily_report",
    label: "追加日报提案",
    description: "向 Markdown/TXT 文件末尾追加一段日报；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要追加日报的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const report = buildDailyReportSection({
        date: sanitizeText(args.date, 40),
        title: sanitizeText(args.title ?? "日报", 80),
        completed: normalizeMarkdownList(args.completed ?? args.done ?? args.finished),
        inProgress: normalizeMarkdownList(args.inProgress ?? args.doing),
        blockers: normalizeMarkdownList(args.blockers ?? args.risks),
        next: normalizeMarkdownList(args.next ?? args.todo ?? args.plan),
        notes: coerceEditText(args.notes ?? args.summary ?? args.content ?? ""),
      });
      const updated = appendSection(original.content, report);
      const proposal = createTextEditProposal(editProposals, original, updated, {
        instruction: `追加日报：${report.title}`,
        metadata: {
          tool: "append_daily_report",
          date: report.date,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的日报追加提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "remove_answer_blocks",
    label: "删除答案块提案",
    description: "删除 Markdown/TXT 中明显的答案、解析、参考答案区块或答案行；适合把题库清理成练习版。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要清理答案的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const cleaned = removeMarkdownAnswerBlocks(original.content, {
        aggressive: args.aggressive === true || String(args.aggressive).toLowerCase() === "true",
      });

      if (!cleaned.ok) {
        return {
          ok: false,
          message: cleaned.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, cleaned.content, {
        instruction: `删除答案/解析内容：${cleaned.removedCount} 处。`,
        metadata: {
          tool: "remove_answer_blocks",
          removedCount: cleaned.removedCount,
          aggressive: cleaned.aggressive,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的答案块清理提案：删除 ${cleaned.removedCount} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "convert_to_plan",
    label: "转换为计划提案",
    description: "把 Markdown/TXT 内容转换为结构化 Markdown 计划；可覆盖原文件或输出到新文件。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt ?? "转换为可执行计划。", 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要转换为计划的 Markdown/TXT 文件路径或文件名。",
        };
      }

      const original = await readEditableMarkdownOrTxt(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      let planContent = "";

      if (typeof summarizeText === "function") {
        const aiResult = await summarizeText(buildConvertToPlanPrompt(original, instruction));

        if (aiResult.ok) {
          planContent = extractGeneratedFileContent(aiResult.content);
        }
      }

      if (!planContent) {
        planContent = buildHeuristicPlanFromMarkdown(original.content, {
          title: path.basename(original.file.name, original.file.extension) || "计划",
          instruction,
        });
      }

      const proposal = await createMarkdownOutputProposal(editProposals, original, planContent, outputPath, getDefaultSearchRoots?.(), {
        instruction: `转换为计划：${instruction}`,
        metadata: {
          tool: "convert_to_plan",
          usedAi: Boolean(typeof summarizeText === "function"),
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的计划转换提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "json_set_value",
    label: "修改 JSON 字段提案",
    description: "设置 JSON 文件中指定路径的值；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const keyPath = sanitizeText(args.keyPath ?? args.jsonPath ?? args.key, 300);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 JSON 文件路径或文件名。",
        };
      }

      if (!keyPath) {
        return {
          ok: false,
          message: "没有拿到要设置的 JSON 路径。",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(args, "value")) {
        return {
          ok: false,
          message: "没有拿到要设置的新值。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      if (path.extname(resolved.path).toLowerCase() !== ".json") {
        return {
          ok: false,
          message: "json_set_value 只支持 .json 文件。",
        };
      }

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const parsed = parseJsonFileForEdit(original.content);

      if (!parsed.ok) {
        return {
          ok: false,
          message: parsed.message,
          data: { file: original.file },
        };
      }

      const valueResult = parseJsonToolValueSafe(args.value, args.valueType);

      if (!valueResult.ok) {
        return {
          ok: false,
          message: valueResult.message,
          data: { file: original.file },
        };
      }

      const value = valueResult.value;
      const setResult = setJsonPathValue(parsed.value, keyPath, value);

      if (!setResult.ok) {
        return {
          ok: false,
          message: setResult.message,
          data: { file: original.file },
        };
      }

      const newContent = `${JSON.stringify(parsed.value, null, parsed.indent)}\n`;

      if (newContent === original.content) {
        return {
          ok: false,
          message: "JSON 字段的新值和原值一致，没有生成修改。",
          data: { file: original.file },
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent,
        originalStat: original.stat,
        instruction: `设置 JSON 路径 ${keyPath}。`,
        metadata: {
          tool: "json_set_value",
          keyPath,
          existed: setResult.existed,
          oldValue: setResult.oldValue,
          newValue: value,
        },
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的 JSON 字段修改提案：${keyPath}。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "json_delete_key",
    label: "删除 JSON 字段提案",
    description: "删除 JSON 文件中指定路径的字段或数组元素；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const keyPath = sanitizeText(args.keyPath ?? args.jsonPath ?? args.key, 300);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 JSON 文件路径或文件名。",
        };
      }

      if (!keyPath) {
        return {
          ok: false,
          message: "没有拿到要删除的 JSON 路径。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      if (path.extname(resolved.path).toLowerCase() !== ".json") {
        return {
          ok: false,
          message: "json_delete_key 只支持 .json 文件。",
        };
      }

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const parsed = parseJsonFileForEdit(original.content);

      if (!parsed.ok) {
        return {
          ok: false,
          message: parsed.message,
          data: { file: original.file },
        };
      }

      const deleteResult = deleteJsonPathValue(parsed.value, keyPath);

      if (!deleteResult.ok) {
        return {
          ok: false,
          message: deleteResult.message,
          data: { file: original.file },
        };
      }

      const newContent = `${JSON.stringify(parsed.value, null, parsed.indent)}\n`;
      const proposal = createTextEditProposal(editProposals, original, newContent, {
        instruction: `删除 JSON 路径 ${keyPath}。`,
        metadata: {
          tool: "json_delete_key",
          keyPath,
          oldValue: deleteResult.oldValue,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的 JSON 字段删除提案：${keyPath}。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "env_set_value",
    label: "设置环境变量提案",
    description: "设置 .env/.npmrc 等键值配置文件中的变量；不存在则追加。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const key = sanitizeEnvKey(args.key ?? args.name ?? args.variable);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的配置文件路径或文件名。",
        };
      }

      if (!key) {
        return {
          ok: false,
          message: "没有拿到要设置的变量名。",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(args, "value")) {
        return {
          ok: false,
          message: "没有拿到要设置的变量值。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      if (!isEnvLikePath(resolved.path)) {
        return {
          ok: false,
          message: "env_set_value 只支持 .env、.npmrc、.yarnrc、.ini、.toml 这类键值配置文件。",
        };
      }

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const setResult = setEnvValue(original.content, key, String(args.value ?? ""), {
        quote: args.quote,
        exportPrefix: args.export === true || String(args.export).toLowerCase() === "true",
      });

      if (!setResult.ok) {
        return {
          ok: false,
          message: setResult.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, setResult.content, {
        instruction: `${setResult.existed ? "更新" : "新增"}环境变量 ${key}。`,
        metadata: {
          tool: "env_set_value",
          key,
          existed: setResult.existed,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的环境变量设置提案：${key}。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "rename_symbol_in_file",
    label: "重命名符号提案",
    description: "在单个文本/代码文件中按标识符边界重命名变量、函数或配置键名；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const oldName = sanitizeIdentifierLike(args.oldName ?? args.from ?? args.symbol ?? args.name);
      const newName = sanitizeIdentifierLike(args.newName ?? args.to ?? args.replacement);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!oldName || !newName) {
        return {
          ok: false,
          message: "没有拿到要重命名的旧名称和新名称。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const renamed = renameSymbolInContent(original.content, oldName, newName);

      if (!renamed.ok) {
        return {
          ok: false,
          message: renamed.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, renamed.content, {
        instruction: `将符号 ${oldName} 重命名为 ${newName}。`,
        metadata: {
          tool: "rename_symbol_in_file",
          oldName,
          newName,
          replacementCount: renamed.count,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的符号重命名提案：${oldName} -> ${newName}，命中 ${renamed.count} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "update_imports",
    label: "更新导入路径提案",
    description: "更新 JS/TS/前端文件中的 import/export/dynamic import 模块路径；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const oldSource = coerceEditText(args.oldSource ?? args.from ?? args.source ?? "");
      const newSource = coerceEditText(args.newSource ?? args.to ?? args.replacement ?? "");
      const removeSource = args.remove === true || String(args.remove).toLowerCase() === "true";

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的文件路径或文件名。",
        };
      }

      if (!oldSource) {
        return {
          ok: false,
          message: "没有拿到要更新的旧导入路径 oldSource。",
        };
      }

      if (!removeSource && !newSource) {
        return {
          ok: false,
          message: "没有拿到新的导入路径 newSource；如果要删除导入，请传 remove: true。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const extension = path.extname(resolved.path).toLowerCase();

      if (!isImportEditableExtension(extension)) {
        return {
          ok: false,
          message: "update_imports 只支持 .js/.jsx/.ts/.tsx/.mjs/.cjs/.vue/.svelte 文件。",
        };
      }

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const updated = updateImportsInContent(original.content, oldSource, newSource, {
        remove: removeSource,
      });

      if (!updated.ok) {
        return {
          ok: false,
          message: updated.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, updated.content, {
        instruction: removeSource ? `删除导入路径 ${oldSource}。` : `更新导入路径 ${oldSource} -> ${newSource}。`,
        metadata: {
          tool: "update_imports",
          oldSource,
          newSource,
          removed: removeSource,
          replacementCount: updated.count,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的导入路径更新提案：命中 ${updated.count} 处。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "edit_function",
    label: "修改函数提案",
    description: "定位并修改单个函数/方法；可直接提供新函数内容，或用 AI 按要求重写函数块。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const functionName = sanitizeText(args.functionName ?? args.name ?? args.symbol, 160);
      const explicitContent = coerceEditText(args.content ?? args.newContent ?? args.replacement ?? "");
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 3000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的代码文件路径或文件名。",
        };
      }

      if (!functionName) {
        return {
          ok: false,
          message: "没有拿到要修改的函数名 functionName。",
        };
      }

      if (!explicitContent && !instruction) {
        return {
          ok: false,
          message: "没有拿到新函数内容或修改要求。",
        };
      }

      const original = await readEditableCodeFile(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const block = findCodeFunctionBlock(original.content, functionName);

      if (!block.ok) {
        return {
          ok: false,
          message: block.message,
          data: { file: original.file },
        };
      }

      let replacement = explicitContent;

      if (!replacement) {
        if (typeof summarizeText !== "function") {
          return {
            ok: false,
            message: "按要求重写函数需要先在设置里开启 AI，或者直接提供 newContent/content。",
          };
        }

        const aiResult = await summarizeText(buildEditFunctionPrompt(original, block, instruction));

        if (!aiResult.ok) {
          return {
            ok: false,
            message: aiResult.error ?? "生成函数修改失败。",
            data: { file: original.file },
          };
        }

        replacement = extractGeneratedFileContent(aiResult.content);
      }

      const updated = replaceCodeRange(original.content, block.start, block.end, normalizeCodeBlockIndent(replacement, block.indent));
      const proposal = createTextEditProposal(editProposals, original, updated, {
        instruction: `修改函数/方法：${functionName}`,
        metadata: {
          tool: "edit_function",
          functionName,
          startLine: block.startLine,
          endLine: block.endLine,
          usedAi: !explicitContent,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 中 ${functionName} 的函数修改提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "add_component",
    label: "新增组件提案",
    description: "创建一个前端组件文件；可直接提供内容，或根据组件名/属性生成基础组件。",
    risk: "medium",
    async run(args = {}) {
      const componentName = sanitizeComponentName(args.componentName ?? args.name ?? args.symbol);
      const requestedPath = sanitizeText(args.path ?? args.outputPath ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2500);
      const explicitContent = coerceEditText(args.content ?? args.newContent ?? "");

      if (!componentName) {
        return {
          ok: false,
          message: "没有拿到有效的组件名 componentName。",
        };
      }

      const targetPathText = requestedPath || path.join("src", "components", `${componentName}.tsx`);
      const componentPathText = path.extname(targetPathText) ? targetPathText : `${targetPathText}.tsx`;
      const resolved = await resolveCreateFilePath(componentPathText, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const extension = path.extname(resolved.path).toLowerCase() || ".tsx";

      if (!isComponentFileExtension(extension)) {
        return {
          ok: false,
          message: "add_component 只支持创建 .tsx、.jsx、.ts、.js、.vue、.svelte 组件文件。",
        };
      }

      let newContent = explicitContent;

      if (!newContent && instruction && typeof summarizeText === "function") {
        const aiResult = await summarizeText(buildAddComponentPrompt({
          componentName,
          filePath: resolved.path,
          extension,
          props: normalizePropList(args.props),
          instruction,
        }));

        if (aiResult.ok) {
          newContent = extractGeneratedFileContent(aiResult.content);
        }
      }

      if (!newContent) {
        newContent = createComponentSkeleton(componentName, extension, normalizePropList(args.props));
      }

      const proposal = createEditProposal(editProposals, {
        action: "create",
        path: resolved.path,
        fileName: path.basename(resolved.path),
        originalContent: "",
        newContent: ensureFinalNewline(newContent),
        instruction: instruction || `创建组件 ${componentName}`,
        metadata: {
          tool: "add_component",
          componentName,
          props: normalizePropList(args.props),
        },
      });

      return {
        ok: true,
        message: `已生成创建组件 ${componentName} 的提案。确认后才会写入文件。`,
        data: {
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "update_component_props",
    label: "更新组件 Props 提案",
    description: "按要求更新组件 props/interface/默认值及使用处；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const componentName = sanitizeComponentName(args.componentName ?? args.name ?? "");
      const props = normalizePropList(args.props ?? args.prop);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 3000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的组件文件路径或文件名。",
        };
      }

      if (props.length === 0 && !instruction) {
        return {
          ok: false,
          message: "没有拿到要更新的 props 或修改要求。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "更新组件 props 需要先在设置里开启 AI。",
        };
      }

      const original = await readEditableCodeFile(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      if (!isComponentFileExtension(original.file.extension)) {
        return {
          ok: false,
          message: "update_component_props 只支持 .tsx、.jsx、.ts、.js、.vue、.svelte 组件文件。",
        };
      }

      const aiResult = await summarizeText(buildUpdateComponentPropsPrompt(original, {
        componentName,
        props,
        instruction,
      }));

      if (!aiResult.ok) {
        return {
          ok: false,
          message: aiResult.error ?? "生成组件 props 修改失败。",
          data: { file: original.file },
        };
      }

      const newContent = extractGeneratedFileContent(aiResult.content);
      const proposal = createTextEditProposal(editProposals, original, newContent, {
        instruction: `更新组件 props：${componentName || original.file.name}`,
        metadata: {
          tool: "update_component_props",
          componentName,
          props,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的组件 props 修改提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "fix_runtime_error",
    label: "修复运行错误提案",
    description: "根据错误信息、堆栈和用户说明生成代码修复提案；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const errorText = coerceEditText(args.error ?? args.errorMessage ?? args.stack ?? args.stackTrace ?? "");
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 3000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修复的代码文件路径或文件名。",
        };
      }

      if (!errorText && !instruction) {
        return {
          ok: false,
          message: "没有拿到运行错误信息或修复要求。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "根据运行错误修复代码需要先在设置里开启 AI。",
        };
      }

      const original = await readEditableCodeFile(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const aiResult = await summarizeText(buildFixRuntimeErrorPrompt(original, {
        errorText,
        instruction,
      }));

      if (!aiResult.ok) {
        return {
          ok: false,
          message: aiResult.error ?? "生成运行错误修复失败。",
          data: { file: original.file },
        };
      }

      const newContent = extractGeneratedFileContent(aiResult.content);
      const proposal = createTextEditProposal(editProposals, original, newContent, {
        instruction: "根据运行错误生成修复。",
        metadata: {
          tool: "fix_runtime_error",
          errorPreview: errorText.slice(0, 500),
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的运行错误修复提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "add_logging",
    label: "添加日志提案",
    description: "向指定函数或行号插入 console/debug 日志；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const functionName = sanitizeText(args.functionName ?? args.name ?? args.symbol, 160);
      const message = sanitizeText(args.message ?? args.text ?? "", 300);
      const level = sanitizeLogLevel(args.level ?? "debug");

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要添加日志的代码文件路径或文件名。",
        };
      }

      const original = await readEditableCodeFile(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const logged = addLoggingToContent(original.content, {
        extension: original.file.extension,
        functionName,
        line: args.line,
        level,
        message,
      });

      if (!logged.ok) {
        return {
          ok: false,
          message: logged.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, logged.content, {
        instruction: logged.instruction,
        metadata: {
          tool: "add_logging",
          functionName,
          line: logged.line,
          level,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的添加日志提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "remove_debug_code",
    label: "清理调试代码提案",
    description: "删除 debugger 和 console.log/debug/trace 等调试语句；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要清理调试代码的文件路径或文件名。",
        };
      }

      const original = await readEditableCodeFile(target, getDefaultSearchRoots?.());

      if (!original.ok) return original;

      const cleaned = removeDebugCodeFromContent(original.content, {
        includeWarn: args.includeWarn === true || String(args.includeWarn).toLowerCase() === "true",
        includeError: args.includeError === true || String(args.includeError).toLowerCase() === "true",
        includePrint: args.includePrint === true || String(args.includePrint).toLowerCase() === "true",
      });

      if (!cleaned.ok) {
        return {
          ok: false,
          message: cleaned.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, cleaned.content, {
        instruction: `清理调试代码：删除 ${cleaned.count} 行。`,
        metadata: {
          tool: "remove_debug_code",
          removedCount: cleaned.count,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的调试代码清理提案：删除 ${cleaned.count} 行。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "update_config",
    label: "更新配置提案",
    description: "更新 JSON、.env、ini/toml/yaml 等配置文件的键值；只生成 diff。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const keyPath = sanitizeText(args.keyPath ?? args.key ?? args.name, 300);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要更新的配置文件路径或文件名。",
        };
      }

      if (!keyPath) {
        return {
          ok: false,
          message: "没有拿到要更新的配置键 keyPath/key。",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(args, "value")) {
        return {
          ok: false,
          message: "没有拿到配置的新值。",
        };
      }

      const resolved = await resolveEditableTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const updated = updateConfigContent(original.content, original.file.path, keyPath, args.value, {
        valueType: args.valueType,
      });

      if (!updated.ok) {
        return {
          ok: false,
          message: updated.message,
          data: { file: original.file },
        };
      }

      const proposal = createTextEditProposal(editProposals, original, updated.content, {
        instruction: `更新配置 ${keyPath}。`,
        metadata: {
          tool: "update_config",
          keyPath,
          configKind: updated.kind,
        },
      });

      if (!proposal.ok) return proposal;

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的配置更新提案：${keyPath}。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal.proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "propose_code_patch",
    label: "生成代码修改提案",
    description: "读取代码/配置文件，按要求生成完整修改后的文件内容和 diff；不会直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 3000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的代码文件路径或文件名。",
        };
      }

      if (!instruction) {
        return {
          ok: false,
          message: "没有拿到代码修改要求。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "代码修改需要先在设置里开启 AI。",
        };
      }

      const resolved = await resolveCodeFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const original = await readEditableAnyTextFile(resolved.path);

      if (!original.ok) return original;

      const aiResult = await summarizeText(buildCodePatchPrompt(original, instruction));

      if (!aiResult.ok) {
        return {
          ok: false,
          message: aiResult.error ?? "生成代码修改内容失败。",
          data: { file: original.file },
        };
      }

      const newContent = extractGeneratedFileContent(aiResult.content);

      if (!newContent || newContent === original.content) {
        return {
          ok: false,
          message: "AI 没有生成有效的新代码，或者新内容和原文件完全一致。",
          data: { file: original.file },
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "edit",
        path: original.file.path,
        fileName: original.file.name,
        originalContent: original.content,
        newContent,
        originalStat: original.stat,
        instruction,
        metadata: {
          tool: "propose_code_patch",
        },
      });

      return {
        ok: true,
        message: `已生成 ${original.file.name} 的代码修改提案。确认后才会写入文件。`,
        data: {
          file: original.file,
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "remove_docx_red_text",
    label: "删除 Word 红字提案",
    description: "删除 .docx 文档中标红的文字内容，适合去掉题库里的红色答案；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveTextFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxRedTextRemoval(
        editProposals,
        resolved.path,
        instruction || "删除文档中所有标红文字。",
      );
    },
  });

  registerTool(tools, {
    name: "docx_remove_red_text",
    label: "删除 Word 红字提案",
    description: "删除 .docx 文档中标红的文字内容，适合去掉题库里的红色答案；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      return tools.get("remove_docx_red_text").run(args);
    },
  });

  registerTool(tools, {
    name: "docx_replace_text",
    label: "Word 文本替换提案",
    description: "替换 .docx 文档中的正文文字，尽量保留原有格式；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const searchText = coerceEditText(args.searchText ?? args.oldText ?? args.from, MAX_OFFICE_REPLACE_TEXT_LENGTH);
      const replacement = coerceEditText(args.replacement ?? args.newText ?? args.to ?? "", MAX_OFFICE_REPLACEMENT_LENGTH);
      const occurrence = args.occurrence ?? args.mode ?? "all";

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 Word 文件路径或文件名。",
        };
      }

      if (!searchText) {
        return {
          ok: false,
          message: "没有拿到要替换的 Word 原文本。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxTextReplacement(editProposals, resolved.path, {
        searchText,
        replacement,
        occurrence,
      });
    },
  });

  registerTool(tools, {
    name: "docx_remove_highlighted_text",
    label: "删除 Word 高亮文字提案",
    description: "删除 .docx 文档中带高亮标记的文字；可指定高亮颜色，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxHighlightedTextRemoval(editProposals, resolved.path, {
        color: sanitizeText(args.color ?? args.highlight ?? "", 40),
        instruction: sanitizeText(args.instruction ?? args.request ?? "删除文档中的高亮文字。", 1000),
      });
    },
  });

  registerTool(tools, {
    name: "docx_delete_paragraphs_matching",
    label: "删除 Word 段落提案",
    description: "删除 .docx 中匹配文本或正则的整段内容；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const text = coerceEditText(args.text ?? args.searchText ?? args.contains ?? "");
      const pattern = coerceEditText(args.pattern ?? args.regex ?? "");

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      if (!text && !pattern) {
        return {
          ok: false,
          message: "没有拿到要匹配的段落文本或正则。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxParagraphDeletion(editProposals, resolved.path, {
        text,
        pattern,
        flags: sanitizeRegexFlags(args.flags, true),
      });
    },
  });

  registerTool(tools, {
    name: "docx_rewrite_paragraph",
    label: "重写 Word 段落提案",
    description: "按段落序号或包含文本定位 .docx 段落并重写整段；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const searchText = coerceEditText(args.searchText ?? args.contains ?? args.text ?? "");
      const explicitContent = coerceEditText(args.content ?? args.newText ?? args.replacement ?? "");
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      if (!searchText && !args.paragraphIndex && !args.index) {
        return {
          ok: false,
          message: "需要提供 searchText/contains 或 paragraphIndex 来定位段落。",
        };
      }

      if (!explicitContent && !instruction) {
        return {
          ok: false,
          message: "没有拿到新段落内容或重写要求。",
        };
      }

      if (!explicitContent && typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "按要求重写 Word 段落需要先在设置里开启 AI，或者直接提供 newText/content。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxParagraphRewrite(editProposals, resolved.path, {
        searchText,
        paragraphIndex: args.paragraphIndex ?? args.index,
        newText: explicitContent,
        instruction,
        summarizeText,
      });
    },
  });

  registerTool(tools, {
    name: "docx_edit_headings",
    label: "编辑 Word 标题提案",
    description: "修改 .docx 标题文字或标题层级；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const headingText = coerceEditText(args.headingText ?? args.searchText ?? args.oldText ?? args.from ?? "");
      const newText = coerceEditText(args.newText ?? args.replacement ?? args.to ?? "");
      const level = args.level ?? args.headingLevel;

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      if (!headingText) {
        return {
          ok: false,
          message: "需要提供要匹配的标题文字 headingText/searchText。",
        };
      }

      if (!newText && !level) {
        return {
          ok: false,
          message: "需要提供新标题文字 newText 或标题层级 level。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxHeadingEdit(editProposals, resolved.path, {
        headingText,
        newText,
        level,
        occurrence: args.occurrence ?? "all",
      });
    },
  });

  registerTool(tools, {
    name: "docx_edit_table_cell",
    label: "编辑 Word 表格单元格提案",
    description: "修改 .docx 指定表格、行、列的单元格文本；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const text = coerceEditText(args.text ?? args.value ?? args.content ?? "");

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      if (!text) {
        return {
          ok: false,
          message: "没有拿到要写入单元格的新文本。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxTableCellEdit(editProposals, resolved.path, {
        tableIndex: args.tableIndex ?? args.table ?? 1,
        row: args.row ?? args.rowIndex,
        column: args.column ?? args.col ?? args.columnIndex,
        text,
      });
    },
  });

  registerTool(tools, {
    name: "docx_remove_comments",
    label: "删除 Word 批注提案",
    description: "删除 .docx 文档中的批注内容和批注锚点；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxCommentsRemoval(editProposals, resolved.path);
    },
  });

  registerTool(tools, {
    name: "docx_accept_revisions",
    label: "接受 Word 修订提案",
    description: "接受 .docx 中的插入/删除/移动修订，并清理修订属性；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxAcceptRevisions(editProposals, resolved.path);
    },
  });

  registerTool(tools, {
    name: "docx_generate_clean_copy",
    label: "生成 Word 清洁副本提案",
    description: "生成去批注、接受修订、可选清理元数据的 .docx 清洁副本；确认后创建新文件。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? args.to ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要处理的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeDocxCleanCopy(editProposals, resolved.path, {
        outputPath,
        defaultRoots: getDefaultSearchRoots?.(),
        removeComments: args.removeComments !== false,
        acceptRevisions: args.acceptRevisions !== false,
        scrubMetadata: args.scrubMetadata !== false,
      });
    },
  });

  registerTool(tools, {
    name: "docx_preview_text_diff",
    label: "预览 Word 文本差异",
    description: "预览两个 .docx 的可读文本差异，或预览一次 Word 文本替换后的文本差异；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const compareTarget = sanitizeText(args.comparePath ?? args.compareTo ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要预览的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const result = await previewDocxTextDiff(resolved.path, {
        compareTarget,
        defaultRoots: getDefaultSearchRoots?.(),
        searchText: coerceEditText(args.searchText ?? args.oldText ?? args.from ?? ""),
        replacement: coerceEditText(args.replacement ?? args.newText ?? args.to ?? ""),
        occurrence: args.occurrence ?? "all",
      });

      return result;
    },
  });

  registerTool(tools, {
    name: "docx_validate_openable",
    label: "校验 Word 可打开",
    description: "校验 .docx 基本结构、正文 XML、批注和修订数量；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的 Word 文件路径或文件名。",
        };
      }

      const resolved = await resolveDocxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const validation = await validateDocxOpenable(resolved.path);

      return {
        ok: validation.valid,
        message: formatDocxValidationMessage(validation),
        data: {
          validation,
        },
      };
    },
  });

  registerTool(tools, {
    name: "xlsx_set_cell",
    label: "修改表格单元格提案",
    description: "修改 xlsx/xls 指定工作表的单元格；只生成 diff，不直接写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);
      const cellAddress = sanitizeText(args.cell ?? args.address ?? args.range, 40).toUpperCase();

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的表格文件路径或文件名。",
        };
      }

      if (!cellAddress) {
        return {
          ok: false,
          message: "没有拿到要修改的单元格地址，例如 B2。",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(args, "value") && !Object.prototype.hasOwnProperty.call(args, "formula")) {
        return {
          ok: false,
          message: "没有拿到要写入单元格的新值或公式。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const result = await proposeXlsxSetCell(editProposals, resolved.path, {
        sheetName,
        cellAddress,
        value: args.value,
        valueType: args.valueType,
        formula: args.formula,
      });

      return result;
    },
  });

  registerTool(tools, {
    name: "xlsx_delete_rows",
    label: "删除表格行提案",
    description: "删除 xlsx/xls 中指定行，或按列条件删除行；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的表格文件路径或文件名。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxDeleteRows(editProposals, resolved.path, {
        sheetName,
        rows: args.rows,
        startRow: args.startRow,
        endRow: args.endRow,
        whereColumn: args.whereColumn ?? args.column,
        equals: args.equals,
        contains: args.contains,
        pattern: args.pattern ?? args.regex,
        headerRow: args.headerRow,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_generate_summary_sheet",
    label: "生成表格汇总页提案",
    description: "基于 xlsx/xls 工作簿生成一个汇总工作表；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const summarySheetName = sanitizeText(args.summarySheetName ?? args.sheetName ?? args.targetSheet ?? "汇总", 80);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要汇总的表格文件路径或文件名。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxSummarySheet(editProposals, resolved.path, {
        summarySheetName,
        replaceExisting: args.replaceExisting !== false,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_read_workbook",
    label: "读取表格结构",
    description: "读取 xlsx/xls 工作簿的工作表、范围、预览行和公式数量；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要读取的表格文件路径或文件名。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return readSpreadsheetWorkbook(resolved.path, {
        maxRows: args.maxRows,
        maxSheets: args.maxSheets,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_set_range",
    label: "批量修改表格区域提案",
    description: "批量写入 xlsx/xls 的单元格区域；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);
      const startCell = sanitizeText(args.startCell ?? args.cell ?? args.address, 40).toUpperCase();
      const range = sanitizeText(args.range, 80).toUpperCase();

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的表格文件路径或文件名。",
        };
      }

      if (!startCell && !range) {
        return {
          ok: false,
          message: "批量写入表格需要提供 startCell 或 range，例如 B2 或 B2:D5。",
        };
      }

      if (!Object.prototype.hasOwnProperty.call(args, "values")) {
        return {
          ok: false,
          message: "批量写入表格需要提供 values，例如 [[1,2],[3,4]]。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxSetRange(editProposals, resolved.path, {
        sheetName,
        startCell,
        range,
        values: args.values,
        valueType: args.valueType,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_add_row",
    label: "新增表格行提案",
    description: "向 xlsx/xls 工作表新增一行，可按表头对象映射；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);
      const rowData = args.rowData ?? args.values ?? args.row ?? args.data;

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的表格文件路径或文件名。",
        };
      }

      if (rowData === undefined || rowData === null || rowData === "") {
        return {
          ok: false,
          message: "新增表格行需要提供 rowData/values。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxAddRow(editProposals, resolved.path, {
        sheetName,
        rowData,
        headerRow: args.headerRow,
        afterRow: args.afterRow,
        beforeRow: args.beforeRow,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_filter_rows",
    label: "筛选表格行",
    description: "按列名、列号或列字母筛选 xlsx/xls 行；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要筛选的表格文件路径或文件名。",
        };
      }

      if (!args.whereColumn && !args.column) {
        return {
          ok: false,
          message: "筛选表格行需要提供 whereColumn/column。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return filterSpreadsheetRows(resolved.path, {
        sheetName,
        whereColumn: args.whereColumn ?? args.column,
        equals: args.equals,
        contains: args.contains,
        pattern: args.pattern ?? args.regex,
        headerRow: args.headerRow,
        limit: args.limit,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_update_formula",
    label: "修改表格公式提案",
    description: "修改 xlsx/xls 指定单元格或区域的公式；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);
      const range = sanitizeText(args.range ?? args.cell ?? args.address, 80).toUpperCase();
      const formula = sanitizeText(args.formula ?? args.value, 2000);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的表格文件路径或文件名。",
        };
      }

      if (!range || !formula) {
        return {
          ok: false,
          message: "修改公式需要提供 cell/range 和 formula。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxUpdateFormula(editProposals, resolved.path, {
        sheetName,
        range,
        formula,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_create_sheet",
    label: "创建工作表提案",
    description: "在 xlsx/xls 工作簿中新建或替换一个工作表；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.name ?? args.newSheetName, 80);

      if (!target || !sheetName) {
        return {
          ok: false,
          message: "创建工作表需要提供表格文件和 sheetName。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxCreateSheet(editProposals, resolved.path, {
        sheetName,
        values: args.values ?? args.rows,
        replaceExisting: args.replaceExisting === true,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_rename_sheet",
    label: "重命名工作表提案",
    description: "重命名 xlsx/xls 工作簿中的工作表；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const oldSheetName = sanitizeText(args.oldSheetName ?? args.sheetName ?? args.from, 80);
      const newSheetName = sanitizeText(args.newSheetName ?? args.name ?? args.to, 80);

      if (!target || !oldSheetName || !newSheetName) {
        return {
          ok: false,
          message: "重命名工作表需要提供 path、oldSheetName 和 newSheetName。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxRenameSheet(editProposals, resolved.path, {
        oldSheetName,
        newSheetName,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_style_cells",
    label: "设置表格样式提案",
    description: "设置 xlsx/xls 单元格区域的粗体、颜色、填充色、数字格式和对齐；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const sheetName = sanitizeText(args.sheetName ?? args.sheet ?? args.tab, 120);
      const range = sanitizeText(args.range ?? args.cell ?? args.address, 80).toUpperCase();

      if (!target || !range) {
        return {
          ok: false,
          message: "设置表格样式需要提供 path 和 cell/range。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeXlsxStyleCells(editProposals, resolved.path, {
        sheetName,
        range,
        style: args.style,
        bold: args.bold,
        italic: args.italic,
        underline: args.underline,
        fontColor: args.fontColor,
        fillColor: args.fillColor,
        numberFormat: args.numberFormat ?? args.format,
        horizontal: args.horizontal ?? args.align,
        vertical: args.vertical,
      });
    },
  });

  registerTool(tools, {
    name: "xlsx_validate_workbook",
    label: "校验表格工作簿",
    description: "校验 xlsx/xls 是否可打开，并统计空表、公式和错误单元格；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的表格文件路径或文件名。",
        };
      }

      const resolved = await resolveSpreadsheetFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return validateSpreadsheetWorkbook(resolved.path);
    },
  });

  registerTool(tools, {
    name: "csv_edit_rows",
    label: "编辑 CSV 行提案",
    description: "按条件更新、删除或追加 CSV 行；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 CSV 文件路径或文件名。",
        };
      }

      if (!args.deleteRows && args.updates === undefined && args.addRows === undefined && args.rowData === undefined) {
        return {
          ok: false,
          message: "编辑 CSV 需要提供 updates、deleteRows 或 addRows/rowData。",
        };
      }

      const resolved = await resolveCsvFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposeCsvEditRows(editProposals, resolved.path, {
        rows: args.rows,
        startRow: args.startRow,
        endRow: args.endRow,
        whereColumn: args.whereColumn ?? args.column,
        equals: args.equals,
        contains: args.contains,
        pattern: args.pattern ?? args.regex,
        headerRow: args.headerRow,
        updates: args.updates,
        deleteRows: args.deleteRows === true,
        addRows: args.addRows ?? args.rowData,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_replace_text",
    label: "PPT 文本替换提案",
    description: "替换 .pptx 幻灯片中的文字；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const searchText = coerceEditText(args.searchText ?? args.oldText ?? args.from, MAX_OFFICE_REPLACE_TEXT_LENGTH);
      const replacement = coerceEditText(args.replacement ?? args.newText ?? args.to ?? "", MAX_OFFICE_REPLACEMENT_LENGTH);
      const occurrence = args.occurrence ?? args.mode ?? "all";

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 PPT 文件路径或文件名。",
        };
      }

      if (!searchText) {
        return {
          ok: false,
          message: "没有拿到要替换的 PPT 原文本。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxTextReplacement(editProposals, resolved.path, {
        searchText,
        replacement,
        occurrence,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_read_deck",
    label: "读取 PPT 结构",
    description: "读取 .pptx 幻灯片顺序、标题、文本预览和备注关系；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要读取的 PPT 文件路径或文件名。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return readPptxDeck(resolved.path, {
        maxSlides: args.maxSlides,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_edit_slide_text",
    label: "编辑 PPT 指定页文字提案",
    description: "只在指定幻灯片中替换文字；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const searchText = coerceEditText(args.searchText ?? args.oldText ?? args.from, MAX_OFFICE_REPLACE_TEXT_LENGTH);
      const replacement = coerceEditText(args.replacement ?? args.newText ?? args.to ?? "", MAX_OFFICE_REPLACEMENT_LENGTH);
      const slides = args.slides ?? args.slideNumbers ?? args.slideNumber ?? args.slide ?? args.page;

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 PPT 文件路径或文件名。",
        };
      }

      if (!searchText) {
        return {
          ok: false,
          message: "没有拿到要替换的 PPT 原文本。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxSlideTextReplacement(editProposals, resolved.path, {
        slides,
        searchText,
        replacement,
        occurrence: args.occurrence ?? args.mode ?? "all",
      });
    },
  });

  registerTool(tools, {
    name: "pptx_delete_slides",
    label: "删除 PPT 幻灯片提案",
    description: "按页码删除 .pptx 幻灯片；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const slides = args.slides ?? args.slideNumbers ?? args.pages ?? args.page;

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要修改的 PPT 文件路径或文件名。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxDeleteSlides(editProposals, resolved.path, {
        slides,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_duplicate_slide",
    label: "复制 PPT 幻灯片提案",
    description: "复制指定 PPT 幻灯片并插入到指定位置；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const slideNumber = args.slideNumber ?? args.slide ?? args.page;

      if (!target || !slideNumber) {
        return {
          ok: false,
          message: "复制 PPT 幻灯片需要提供 path 和 slideNumber。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxDuplicateSlide(editProposals, resolved.path, {
        slideNumber,
        afterSlide: args.afterSlide ?? args.after,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_reorder_slides",
    label: "重排 PPT 幻灯片提案",
    description: "按给定页码顺序重排 .pptx 幻灯片；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const order = args.order ?? args.slides ?? args.slideNumbers ?? args.pages;

      if (!target || !order) {
        return {
          ok: false,
          message: "重排 PPT 幻灯片需要提供 path 和 order，例如 [3,1,2]。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxReorderSlides(editProposals, resolved.path, {
        order,
      });
    },
  });

  registerTool(tools, {
    name: "pptx_validate_deck",
    label: "校验 PPT 文件",
    description: "校验 .pptx 基本结构、幻灯片关系和缺失部件；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的 PPT 文件路径或文件名。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return validatePptxDeck(resolved.path);
    },
  });

  registerTool(tools, {
    name: "pdf_read_document",
    label: "读取 PDF 信息",
    description: "读取 PDF 页数、页面尺寸和文本预览；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要读取的 PDF 文件路径或文件名。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return readPdfDocument(resolved.path, {
        maxChars: args.maxChars,
      });
    },
  });

  registerTool(tools, {
    name: "pdf_annotate",
    label: "PDF 批注提案",
    description: "在 PDF 指定页添加可见文字批注；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const text = coerceEditText(args.text ?? args.note ?? args.comment ?? args.content, MAX_PDF_ANNOTATION_TEXT);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要批注的 PDF 文件路径或文件名。",
        };
      }

      if (!text) {
        return {
          ok: false,
          message: "没有拿到 PDF 批注文字。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfAnnotation(editProposals, resolved.path, {
        page: args.page,
        x: args.x,
        y: args.y,
        text,
        fontSize: args.fontSize ?? args.size,
        color: args.color,
      });
    },
  });

  registerTool(tools, {
    name: "image_resize",
    label: "图片缩放提案",
    description: "调整图片尺寸；可覆盖原图或输出到新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const width = args.width;
      const height = args.height;
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要缩放的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "resize",
        outputPath,
        width,
        height,
        fit: args.fit,
      });
    },
  });

  registerTool(tools, {
    name: "image_read_info",
    label: "读取图片信息",
    description: "读取图片尺寸、格式、通道、色彩空间和元数据概况；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要读取的图片路径或文件名。",
        };
      }

      return readImageInfo(target, getDefaultSearchRoots?.());
    },
  });

  registerTool(tools, {
    name: "image_crop",
    label: "图片裁剪提案",
    description: "裁剪图片指定区域；可覆盖原图或输出到新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要裁剪的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "crop",
        outputPath,
        left: args.left ?? args.x,
        top: args.top ?? args.y,
        width: args.width,
        height: args.height,
      });
    },
  });

  registerTool(tools, {
    name: "image_rotate",
    label: "图片旋转提案",
    description: "旋转图片，可覆盖原图或输出到新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要旋转的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "rotate",
        outputPath,
        angle: args.angle ?? args.degrees ?? args.rotation,
        background: args.background,
      });
    },
  });

  registerTool(tools, {
    name: "image_flip",
    label: "图片翻转提案",
    description: "水平或垂直翻转图片；可覆盖原图或输出到新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要翻转的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "flip",
        outputPath,
        direction: args.direction ?? args.mode,
        horizontal: args.horizontal,
        vertical: args.vertical,
      });
    },
  });

  registerTool(tools, {
    name: "image_convert_format",
    label: "图片格式转换提案",
    description: "转换图片格式；默认生成新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const format = sanitizeText(args.format ?? args.toFormat ?? args.type, 30).toLowerCase();
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要转换的图片路径或文件名。",
        };
      }

      if (!format) {
        return {
          ok: false,
          message: "没有拿到目标图片格式，例如 png、jpeg、webp。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "convert",
        outputPath,
        format,
        quality: args.quality,
      });
    },
  });

  registerTool(tools, {
    name: "image_compress",
    label: "图片压缩提案",
    description: "按质量参数重新编码图片以减小体积；可覆盖原图或输出到新文件，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要压缩的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "compress",
        outputPath,
        quality: args.quality,
        format: args.format ?? args.toFormat,
      });
    },
  });

  registerTool(tools, {
    name: "image_redact_area",
    label: "图片遮挡提案",
    description: "用纯色块遮挡图片指定区域，适合隐藏敏感信息；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要遮挡的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "redact",
        outputPath,
        left: args.left ?? args.x,
        top: args.top ?? args.y,
        width: args.width,
        height: args.height,
        color: args.color,
      });
    },
  });

  registerTool(tools, {
    name: "image_blur_area",
    label: "图片局部模糊提案",
    description: "对图片指定区域做模糊处理，适合弱化敏感信息；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要模糊的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "blur_area",
        outputPath,
        left: args.left ?? args.x,
        top: args.top ?? args.y,
        width: args.width,
        height: args.height,
        sigma: args.sigma ?? args.blur ?? args.radius,
      });
    },
  });

  registerTool(tools, {
    name: "image_watermark_text",
    label: "图片文字水印提案",
    description: "给图片添加文字水印；可指定位置、字号、颜色和透明度，确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);
      const text = coerceEditText(args.text ?? args.watermark ?? args.content, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要加水印的图片路径或文件名。",
        };
      }

      if (!text) {
        return {
          ok: false,
          message: "没有拿到水印文字。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "watermark_text",
        outputPath,
        text,
        position: args.position,
        fontSize: args.fontSize ?? args.size,
        color: args.color,
        opacity: args.opacity,
        margin: args.margin,
      });
    },
  });

  registerTool(tools, {
    name: "image_remove_metadata",
    label: "移除图片元数据提案",
    description: "重新编码图片并移除 EXIF/ICC 等元数据；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? "", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要移除元数据的图片路径或文件名。",
        };
      }

      return proposeImageTransform(editProposals, target, getDefaultSearchRoots?.(), {
        operation: "remove_metadata",
        outputPath,
        format: args.format ?? args.toFormat,
      });
    },
  });

  registerTool(tools, {
    name: "image_validate_file",
    label: "校验图片文件",
    description: "校验图片是否可解析，并返回尺寸、格式和元数据概况；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的图片路径或文件名。",
        };
      }

      return validateImageFile(target, getDefaultSearchRoots?.());
    },
  });

  registerTool(tools, {
    name: "pptx_apply_theme",
    label: "PPT 主题统一提案",
    description: "统一 .pptx 幻灯片文字字体、字号、颜色；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要统一主题的 PPT 文件路径或文件名。",
        };
      }

      const resolved = await resolvePptxFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePptxTheme(editProposals, resolved.path, {
        fontFace: sanitizeText(args.fontFace ?? args.font ?? "Arial", 80),
        fontSize: args.fontSize ?? args.size,
        color: args.color,
        bold: args.bold,
      });
    },
  });

  registerTool(tools, {
    name: "pdf_delete_pages",
    label: "PDF 删除页面提案",
    description: "删除 PDF 指定页码；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const pages = normalizePageNumberList(args.pages ?? args.page);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要删除页面的 PDF 文件路径或文件名。",
        };
      }

      if (pages.length === 0) {
        return {
          ok: false,
          message: "没有拿到要删除的页码，例如 pages: [2, 3]。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfDeletePages(editProposals, resolved.path, { pages });
    },
  });

  registerTool(tools, {
    name: "pdf_redact_area",
    label: "PDF 区域遮挡提案",
    description: "在 PDF 指定页覆盖矩形区域，可选写入替换文字；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要遮挡的 PDF 文件路径或文件名。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfRedactArea(editProposals, resolved.path, {
        page: args.page,
        x: args.x ?? args.left,
        y: args.y ?? args.top,
        width: args.width,
        height: args.height,
        color: args.color,
        replacementText: args.replacementText ?? args.text,
      });
    },
  });

  registerTool(tools, {
    name: "pdf_extract_pages",
    label: "PDF 抽取页面提案",
    description: "从 PDF 中抽取指定页面生成新 PDF；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? args.to ?? "", 500);
      const pages = args.pages ?? args.pageNumbers ?? args.page;

      if (!target || !pages) {
        return {
          ok: false,
          message: "PDF 抽取页面需要提供 path 和 pages。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfExtractPages(editProposals, resolved.path, {
        pages,
        outputPath,
        defaultRoots: getDefaultSearchRoots?.(),
      });
    },
  });

  registerTool(tools, {
    name: "pdf_merge_files",
    label: "PDF 合并提案",
    description: "合并多个 PDF 文件并生成新 PDF；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const files = normalizePathList(args.paths ?? args.files ?? args.pdfs);
      const outputPath = sanitizeText(args.outputPath ?? args.targetPath ?? args.to ?? "", 500);

      if (files.length < 2) {
        return {
          ok: false,
          message: "PDF 合并至少需要两个文件路径。",
        };
      }

      return proposePdfMergeFiles(editProposals, files, {
        outputPath,
        defaultRoots: getDefaultSearchRoots?.(),
      });
    },
  });

  registerTool(tools, {
    name: "pdf_rotate_pages",
    label: "PDF 旋转页面提案",
    description: "旋转 PDF 指定页面；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const pages = args.pages ?? args.pageNumbers ?? args.page;
      const angle = args.angle ?? args.degrees ?? args.rotation;

      if (!target || angle === undefined || angle === null || angle === "") {
        return {
          ok: false,
          message: "PDF 旋转页面需要提供 path 和 angle。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfRotatePages(editProposals, resolved.path, {
        pages,
        angle,
      });
    },
  });

  registerTool(tools, {
    name: "pdf_reorder_pages",
    label: "PDF 重排页面提案",
    description: "按给定页码顺序重排 PDF 页面；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const order = args.order ?? args.pages ?? args.pageNumbers;

      if (!target || !order) {
        return {
          ok: false,
          message: "PDF 重排页面需要提供 path 和 order，例如 [3,1,2]。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return proposePdfReorderPages(editProposals, resolved.path, {
        order,
      });
    },
  });

  registerTool(tools, {
    name: "pdf_validate_document",
    label: "校验 PDF 文件",
    description: "校验 PDF 是否可打开、页数和页面尺寸；不修改文件。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的 PDF 文件路径或文件名。",
        };
      }

      const resolved = await resolvePdfFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      return validatePdfDocument(resolved.path);
    },
  });

  registerTool(tools, {
    name: "multi_file_code_patch",
    label: "多文件代码修改提案",
    description: "读取多个代码/配置文件，按要求生成多文件 diff；确认后才写入。",
    risk: "medium",
    async run(args = {}) {
      const paths = normalizePathList(args.paths ?? args.files ?? args.path);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 4000);

      if (paths.length === 0) {
        return {
          ok: false,
          message: "没有拿到要修改的代码文件列表。",
        };
      }

      if (!instruction) {
        return {
          ok: false,
          message: "没有拿到多文件代码修改要求。",
        };
      }

      if (typeof summarizeText !== "function") {
        return {
          ok: false,
          message: "多文件代码修改需要先在设置里开启 AI。",
        };
      }

      return proposeMultiFileCodePatch(editProposals, paths, {
        defaultRoots: getDefaultSearchRoots?.(),
        instruction,
        summarizeText,
      });
    },
  });

  registerTool(tools, {
    name: "batch_edit_plan",
    label: "批量修改计划",
    description: "按文件夹、扩展名和修改意图生成批量修改计划；不写入文件。",
    risk: "low",
    async run(args = {}) {
      const query = sanitizeText(args.query ?? args.keyword ?? "", 120);
      const root = sanitizeText(args.root ?? args.path ?? args.folder ?? "当前项目", 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);
      const extensions = normalizeExtensions(args.extensions, SUMMARY_FILE_EXTENSIONS);
      const limit = clampInteger(args.limit, 1, MAX_BATCH_EDIT_FILES, 20);
      const modifiedWithinDays = clampInteger(args.modifiedWithinDays ?? args.days, 0, 3650, 0);

      if (!instruction) {
        return {
          ok: false,
          message: "没有拿到批量修改目标或要求。",
        };
      }

      const roots = resolveSearchRoots(root, getDefaultSearchRoots?.());
      const result = await searchFiles({ query, roots, extensions, limit, modifiedWithinDays });

      if (result.files.length === 0) {
        return {
          ok: false,
          message: `没有找到可纳入批量修改计划的文件：${root}`,
          data: result,
        };
      }

      const plan = createBatchEditPlan(result.files, instruction);

      return {
        ok: true,
        message: formatBatchEditPlanMessage(plan),
        data: {
          instruction,
          root,
          files: result.files,
          plan,
        },
      };
    },
  });

  registerTool(tools, {
    name: "backup_file",
    label: "备份文件",
    description: "为本地文件创建同目录备份，不修改原文件。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const reason = sanitizeText(args.reason ?? args.instruction ?? "手动备份", 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要备份的文件路径或文件名。",
        };
      }

      const resolved = await resolveExistingFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const backup = await createBackupRecord(backupRecords, resolved.path, {
        reason,
        action: "manual_backup",
      });

      return {
        ok: true,
        message: `已备份 ${path.basename(resolved.path)}：${backup.backupPath}`,
        data: {
          file: createFileInfo(resolved.path, await fs.stat(resolved.path)),
          backup,
        },
      };
    },
  });

  registerTool(tools, {
    name: "revert_edit",
    label: "回滚文件修改提案",
    description: "基于最近备份或指定备份生成回滚提案；确认后才会写入。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const backupPath = sanitizeText(args.backupPath ?? args.backup, 500);
      const historyId = sanitizeText(args.historyId ?? args.editId ?? args.proposalId ?? args.id, 120);
      const instruction = sanitizeText(args.instruction ?? args.reason ?? "从备份回滚文件。", 1000);

      const resolved = await resolveRevertBackupSource({
        target,
        backupPath,
        historyId,
        editHistory,
        backupRecords,
        defaultRoots: getDefaultSearchRoots?.(),
      });

      if (!resolved.ok) return resolved;

      return proposeRevertFromBackup(editProposals, resolved.path, resolved.backupPath, {
        instruction,
        source: resolved.source,
      });
    },
  });

  registerTool(tools, {
    name: "revert_file_edit",
    label: "回滚文件修改提案",
    description: "revert_edit 的别名；基于备份生成回滚提案，确认后才会写入。",
    risk: "medium",
    async run(args = {}) {
      return tools.get("revert_edit").run(args);
    },
  });

  registerTool(tools, {
    name: "validate_file",
    label: "校验文件",
    description: "校验文件能否被读取或解析，支持文本、JSON、Office、PDF 和图片。",
    risk: "low",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要校验的文件路径或文件名。",
        };
      }

      const resolved = await resolveExistingFile(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      const validation = await validateFile(resolved.path, {
        includeHash: args.includeHash === true || String(args.includeHash).toLowerCase() === "true",
      });

      return {
        ok: validation.valid,
        message: formatFileValidationMessage(validation),
        data: {
          validation,
        },
      };
    },
  });

  registerTool(tools, {
    name: "run_validation",
    label: "运行项目验证",
    description: "运行 package.json 中的安全验证脚本，例如 test、lint、typecheck、check 或 build。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.root ?? args.path ?? args.folder ?? "当前项目", 500);
      const requestedScript = sanitizeText(args.script ?? args.name ?? args.check ?? args.command, 120);
      const resolvedRoot = await resolveValidationRoot(target, getDefaultSearchRoots?.());

      if (!resolvedRoot.ok) return resolvedRoot;

      const result = await runPackageValidation(resolvedRoot.path, requestedScript, {
        timeoutMs: clampInteger(args.timeoutMs, 10000, 600000, VALIDATION_TIMEOUT_MS),
      });

      return {
        ok: result.ok,
        message: formatRunValidationMessage(result),
        data: {
          validation: result,
        },
      };
    },
  });

  registerTool(tools, {
    name: "create_file",
    label: "创建文件提案",
    description: "生成新文件内容和 diff；确认后才创建。",
    risk: "medium",
    async run(args = {}) {
      const target = sanitizeText(args.path ?? args.query ?? args.file, 500);
      const instruction = sanitizeText(args.instruction ?? args.request ?? args.prompt, 2000);
      const explicitContent = typeof args.content === "string" ? args.content : extractExplicitContent(instruction);

      if (!target) {
        return {
          ok: false,
          message: "没有拿到要创建的文件路径或文件名。",
        };
      }

      const resolved = await resolveCreateFilePath(target, getDefaultSearchRoots?.());

      if (!resolved.ok) return resolved;

      if (!isPlainTextExtension(path.extname(resolved.path))) {
        return {
          ok: false,
          message: `为了避免生成不可用的二进制文件，创建文件只支持：${PLAIN_TEXT_EXTENSIONS.join(", ")}`,
        };
      }

      let newContent = explicitContent;

      if (!newContent) {
        if (!instruction) {
          return {
            ok: false,
            message: "没有拿到新文件内容或生成要求。",
          };
        }

        if (typeof summarizeText !== "function") {
          return {
            ok: false,
            message: "生成新文件内容需要先在设置里开启 AI。",
          };
        }

        const aiResult = await summarizeText(buildCreateFilePrompt(resolved.path, instruction));

        if (!aiResult.ok) {
          return {
            ok: false,
            message: aiResult.error ?? "生成新文件内容失败。",
          };
        }

        newContent = extractGeneratedFileContent(aiResult.content);
      }

      newContent = String(newContent ?? "").slice(0, MAX_CREATE_FILE_CHARS);

      if (!newContent) {
        return {
          ok: false,
          message: "没有生成有效的新文件内容。",
        };
      }

      const proposal = createEditProposal(editProposals, {
        action: "create",
        path: resolved.path,
        fileName: path.basename(resolved.path),
        originalContent: "",
        newContent,
        instruction,
      });

      return {
        ok: true,
        message: `已生成创建 ${path.basename(resolved.path)} 的提案。确认后才会写入文件。`,
        data: {
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "rename_file",
    label: "重命名文件提案",
    description: "生成文件重命名提案；确认后才执行。",
    risk: "medium",
    async run(args = {}) {
      const source = sanitizeText(args.path ?? args.source ?? args.from ?? args.file, 500);
      const target = sanitizeText(args.newPath ?? args.target ?? args.to ?? args.newName, 500);

      if (!source || !target) {
        return {
          ok: false,
          message: "没有拿到重命名的源文件和新名称。",
        };
      }

      const resolvedSource = await resolveTextFile(source, getDefaultSearchRoots?.());

      if (!resolvedSource.ok) return resolvedSource;

      const resolvedTarget = await resolveRenameTargetPath(resolvedSource.path, target, getDefaultSearchRoots?.());

      if (!resolvedTarget.ok) return resolvedTarget;

      const proposal = createEditProposal(editProposals, {
        action: "rename",
        path: resolvedSource.path,
        targetPath: resolvedTarget.path,
        fileName: path.basename(resolvedSource.path),
        newFileName: path.basename(resolvedTarget.path),
        instruction: `重命名为 ${target}`,
      });

      return {
        ok: true,
        message: `已生成重命名提案。确认后会把 ${path.basename(resolvedSource.path)} 改为 ${path.basename(resolvedTarget.path)}。`,
        data: {
          proposal: toPublicProposal(proposal),
        },
      };
    },
  });

  registerTool(tools, {
    name: "apply_file_edit",
    label: "确认执行文件修改",
    description: "按 proposalId 执行已确认的文件修改、创建或重命名。",
    risk: "high",
    async run(args = {}) {
      const proposalId = sanitizeText(args.proposalId ?? args.id, 80);

      if (!proposalId) {
        return {
          ok: false,
          message: "没有拿到要确认的提案 id。",
        };
      }

      const result = await applyEditProposal(editProposals, proposalId, {
        editHistory,
        backupRecords,
      });

      if (!result.ok) return result;

      return {
        ok: true,
        message: result.message,
        data: {
          proposal: toPublicProposal(result.proposal),
        },
      };
    },
  });

  return {
    list() {
      return Array.from(tools.values()).map(({ run, ...tool }) => tool);
    },

    get(name) {
      return tools.get(name);
    },

    async run(name, args) {
      const tool = tools.get(name);

      if (!tool) {
        return {
          ok: false,
          message: `未知工具：${name}`,
        };
      }

      return tool.run(args);
    },
  };
}

function registerTool(tools, tool) {
  tools.set(tool.name, tool);
}

function sanitizeText(value, maxLength = MAX_TEXT_LENGTH) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function coerceEditText(value, maxLength = MAX_EDIT_TEXT_ARG_CHARS) {
  if (value === undefined || value === null) return "";

  return String(value).replace(/\r\n/g, "\n").slice(0, maxLength);
}

function resolveAppCandidates(query, configuredAliases = DEFAULT_APP_ALIASES) {
  const normalizedQuery = normalizeName(query);
  const aliases = normalizeAppAliases(configuredAliases);
  const exactAliases = aliases.filter((entry) => normalizedQuery === normalizeName(entry.alias));
  const fuzzyAliases = exactAliases.length
    ? []
    : aliases.filter((entry) => {
        const normalizedAlias = normalizeName(entry.alias);

        return normalizedAlias && normalizedQuery.includes(normalizedAlias);
      });

  return unique([
    ...exactAliases.map((entry) => entry.appName),
    ...fuzzyAliases.map((entry) => entry.appName),
    query,
  ]);
}

function normalizeAppAliases(aliases) {
  if (!Array.isArray(aliases)) return DEFAULT_APP_ALIASES;

  return aliases
    .map((entry) => ({
      alias: sanitizeText(entry?.alias, 80),
      appName: sanitizeText(entry?.appName, 120),
    }))
    .filter((entry) => entry.alias && entry.appName);
}

function normalizeName(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[“”"'.。·\s_-]/g, "")
    .trim();
}

function unique(values) {
  const result = [];
  const seen = new Set();

  for (const value of values) {
    const text = sanitizeText(value, 100);
    const key = normalizeName(text);

    if (!text || seen.has(key)) continue;

    seen.add(key);
    result.push(text);
  }

  return result;
}

async function searchFiles({ query, roots, extensions, limit, modifiedWithinDays = 0 }) {
  const visitedRoots = [];
  const files = [];
  let totalMatches = 0;
  let visited = 0;

  for (const root of roots) {
    if (files.length >= limit || visited >= MAX_SEARCH_VISITS) break;
    if (!(await isDirectory(root))) continue;

    visitedRoots.push(root);
    const result = await collectTextFiles(root, {
      query,
      extensions,
      limit: limit - files.length,
      modifiedWithinDays,
      visitedRef: {
        get value() {
          return visited;
        },
        set value(nextValue) {
          visited = nextValue;
        },
      },
    });

    files.push(...result.files);
    totalMatches += result.totalMatches;
  }

  files.sort((first, second) => {
    const firstTime = Date.parse(first.modifiedAt ?? "") || 0;
    const secondTime = Date.parse(second.modifiedAt ?? "") || 0;

    return secondTime - firstTime;
  });

  return {
    query,
    roots: visitedRoots,
    files,
    totalMatches,
    visited,
    modifiedWithinDays,
  };
}

async function collectTextFiles(
  root,
  {
    query = "",
    extensions = SUPPORTED_FILE_EXTENSIONS,
    limit = MAX_SEARCH_RESULTS,
    includeContentMatches = true,
    modifiedWithinDays = 0,
    visitedRef = null,
  } = {},
) {
  const normalizedQuery = normalizeName(query);
  const modifiedAfter = getModifiedAfterMs(modifiedWithinDays);
  const files = [];
  let totalMatches = 0;
  let localVisited = 0;

  async function walk(directory, depth) {
    if (files.length >= limit || depth > 8) return;

    const entries = await safeReadDir(directory);

    const orderedEntries = [
      ...entries.filter((entry) => entry.isFile()),
      ...entries.filter((entry) => entry.isDirectory()),
    ];

    for (const entry of orderedEntries) {
      if (files.length >= limit) break;

      const absolutePath = path.join(directory, entry.name);
      const currentVisited = visitedRef ? visitedRef.value : localVisited;

      if (currentVisited >= MAX_SEARCH_VISITS) return;

      if (visitedRef) {
        visitedRef.value = currentVisited + 1;
      } else {
        localVisited = currentVisited + 1;
      }

      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) {
          await walk(absolutePath, depth + 1);
        }
        continue;
      }

      if (!entry.isFile() || !isSupportedTextPath(absolutePath, extensions)) continue;

      const stats = await safeStat(absolutePath);

      if (!stats?.isFile()) continue;
      if (modifiedAfter && stats.mtimeMs < modifiedAfter) continue;

      const relativePath = path.relative(root, absolutePath);
      const extension = path.extname(entry.name).toLowerCase();
      const nameMatches =
        !normalizedQuery ||
        normalizeName(entry.name).includes(normalizedQuery) ||
        normalizeName(relativePath).includes(normalizedQuery);
      let snippet = "";
      let matched = nameMatches;

      if (
        !matched &&
        includeContentMatches &&
        normalizedQuery &&
        isPlainTextExtension(extension)
      ) {
        snippet = await findContentSnippet(absolutePath, query);
        matched = Boolean(snippet);
      }

      if (!matched) continue;

      totalMatches += 1;
      files.push({
        name: entry.name,
        path: absolutePath,
        relativePath,
        extension,
        size: stats.size,
        modifiedAt: stats.mtime.toISOString(),
        snippet,
      });
    }
  }

  await walk(root, 0);

  return {
    files,
    totalMatches,
  };
}

async function resolveTextFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    if (!isSupportedTextPath(explicitPath)) {
      return {
        ok: false,
        message: getUnsupportedFileMessage(explicitPath),
      };
    }

    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const exactMatch = await findFileByExactName(roots, target, SUPPORTED_FILE_EXTENSIONS);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions: SUPPORTED_FILE_EXTENSIONS,
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

async function resolveExistingFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const extensions = uniqueStringList([
    ...SUPPORTED_FILE_EXTENSIONS,
    ...SCANNABLE_TEXT_EXTENSIONS,
    ...Array.from(SCANNABLE_TEXT_FILENAMES),
  ]);
  const exactMatch = await findFileByExactName(roots, target, extensions);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions,
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

function createFileInfo(filePath, stats, kind = "file") {
  return {
    name: path.basename(filePath),
    path: filePath,
    extension: path.extname(filePath).toLowerCase(),
    size: stats?.size ?? 0,
    modifiedAt: stats?.mtime ? stats.mtime.toISOString() : "",
    kind,
  };
}

async function resolveDirectory(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isDirectory(explicitPath))) {
    return { ok: true, path: explicitPath };
  }

  const rootAlias = resolveRootAlias(target, defaultRoots);

  if (rootAlias && (await isDirectory(rootAlias))) {
    return { ok: true, path: rootAlias };
  }

  const normalizedTarget = normalizeName(path.basename(target));
  const roots = resolveSearchRoots("", defaultRoots);

  for (const root of roots) {
    const found = await findDirectoryByName(root, normalizedTarget);

    if (found) {
      return { ok: true, path: found };
    }
  }

  return {
    ok: false,
    message: `没有找到这个文件夹：${target}`,
  };
}

async function findDirectoryByName(root, normalizedTarget) {
  if (!normalizedTarget || !(await isDirectory(root))) return "";

  const queue = [{ directory: root, depth: 0 }];
  let visited = 0;

  while (queue.length > 0 && visited < MAX_SEARCH_VISITS) {
    const item = queue.shift();

    if (!item || item.depth > 5) continue;

    const entries = await safeReadDir(item.directory);

    for (const entry of entries) {
      if (!entry.isDirectory() || SKIPPED_DIRS.has(entry.name)) continue;

      visited += 1;

      const absolutePath = path.join(item.directory, entry.name);

      if (normalizeName(entry.name) === normalizedTarget) {
        return absolutePath;
      }

      queue.push({ directory: absolutePath, depth: item.depth + 1 });
    }
  }

  return "";
}

async function findFileByExactName(roots, target, extensions = SUPPORTED_FILE_EXTENSIONS) {
  const targetName = normalizeName(path.basename(stripWrappingQuotes(String(target ?? "").trim())));

  if (!targetName) return "";

  const queue = uniquePathList(roots).map((directory) => ({ directory, depth: 0 }));
  let visited = 0;

  while (queue.length > 0 && visited < MAX_EXACT_FILE_VISITS) {
    const item = queue.shift();

    if (!item || item.depth > 8) continue;

    const entries = await safeReadDir(item.directory);
    const files = entries.filter((entry) => entry.isFile());
    const directories = entries.filter((entry) => entry.isDirectory() && !SKIPPED_DIRS.has(entry.name));

    for (const entry of files) {
      visited += 1;

      const absolutePath = path.join(item.directory, entry.name);

      if (isSupportedTextPath(absolutePath, extensions) && normalizeName(entry.name) === targetName) {
        return absolutePath;
      }

      if (visited >= MAX_EXACT_FILE_VISITS) return "";
    }

    for (const entry of directories) {
      visited += 1;

      queue.push({
        directory: path.join(item.directory, entry.name),
        depth: item.depth + 1,
      });

      if (visited >= MAX_EXACT_FILE_VISITS) return "";
    }
  }

  return "";
}

async function readTextFile(filePath, maxChars = MAX_SUMMARY_FILE_CHARS) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到文件：${filePath}`,
    };
  }

  if (!isSupportedTextPath(absolutePath)) {
    return {
      ok: false,
      message: getUnsupportedFileMessage(absolutePath),
    };
  }

  return extractReadableFileText(absolutePath, { maxChars });
}

async function resolveSummaryFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    if (!isSupportedTextPath(explicitPath, SUMMARY_FILE_EXTENSIONS) && !isScannableTextPath(explicitPath)) {
      return {
        ok: false,
        message: getUnsupportedFileMessage(explicitPath),
      };
    }

    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const exactMatch = await findFileByExactName(roots, target, SUMMARY_FILE_EXTENSIONS);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions: SUMMARY_FILE_EXTENSIONS,
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

async function readSummaryFile(filePath, maxChars = MAX_SUMMARY_FILE_CHARS) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到文件：${filePath}`,
    };
  }

  if (isSupportedTextPath(absolutePath, SUPPORTED_READ_EXTENSIONS)) {
    return readTextFile(absolutePath, maxChars);
  }

  if (!isScannableTextPath(absolutePath)) {
    return {
      ok: false,
      message: getUnsupportedFileMessage(absolutePath),
    };
  }

  const readResult = await readCodeTextFile(absolutePath);

  if (!readResult.ok) return readResult;

  const content = readResult.content.slice(0, maxChars);

  return {
    ok: true,
    file: {
      ...readResult.file,
      kind: "text",
    },
    content,
    lineCount: content ? content.split(/\n/).length : 0,
    truncated: readResult.content.length > maxChars,
  };
}

async function readEditableTextFile(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到文件：${filePath}`,
    };
  }

  const extension = path.extname(absolutePath).toLowerCase();

  if (!isPlainTextExtension(extension)) {
    return {
      ok: false,
      message: `为了避免损坏复杂文件，当前只支持修改这些纯文本文件：${PLAIN_TEXT_EXTENSIONS.join(", ")}`,
    };
  }

  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_EDIT_FILE_BYTES) {
    return {
      ok: false,
      message: `文件太大了，当前修改限制 ${Math.round(MAX_EDIT_FILE_BYTES / 1024)}KB：${absolutePath}`,
    };
  }

  const content = await fs.readFile(absolutePath, "utf8");

  return {
    ok: true,
    file: {
      name: path.basename(absolutePath),
      path: absolutePath,
      extension,
      size: stats.size,
      kind: "text",
    },
    content,
    stat: {
      size: stats.size,
      mtimeMs: stats.mtimeMs,
    },
  };
}

async function resolveEditableTextFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    if (!isScannableTextPath(explicitPath)) {
      return {
        ok: false,
        message: `当前只支持修改这些文本/代码/配置文件：${SCANNABLE_TEXT_EXTENSIONS.join(", ")}，以及 .env/.npmrc 等配置文件。`,
      };
    }

    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const exactMatch = await findFileByExactName(roots, target, SCANNABLE_TEXT_EXTENSIONS);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions: SCANNABLE_TEXT_EXTENSIONS,
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个可编辑文本文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

async function readEditableAnyTextFile(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到文件：${filePath}`,
    };
  }

  if (!isScannableTextPath(absolutePath)) {
    return {
      ok: false,
      message: `为了避免损坏复杂文件，当前只支持修改这些文本/代码/配置文件：${SCANNABLE_TEXT_EXTENSIONS.join(", ")}，以及 .env/.npmrc 等配置文件。`,
    };
  }

  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_EDIT_FILE_BYTES) {
    return {
      ok: false,
      message: `文件太大了，当前修改限制 ${Math.round(MAX_EDIT_FILE_BYTES / 1024)}KB：${absolutePath}`,
    };
  }

  const content = await fs.readFile(absolutePath, "utf8");

  return {
    ok: true,
    file: {
      name: path.basename(absolutePath),
      path: absolutePath,
      extension: path.extname(absolutePath).toLowerCase(),
      size: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      kind: "text",
    },
    content,
    stat: {
      size: stats.size,
      mtimeMs: stats.mtimeMs,
    },
  };
}

function createTextEditProposal(store, original, newContent, { instruction, metadata = {} } = {}) {
  const content = String(newContent ?? "").replace(/\r\n/g, "\n");

  if (content === original.content) {
    return {
      ok: false,
      message: "修改后的内容和原文件完全一致，没有生成提案。",
      data: { file: original.file },
    };
  }

  const proposal = createEditProposal(store, {
    action: "edit",
    path: original.file.path,
    fileName: original.file.name,
    originalContent: original.content,
    newContent: content,
    originalStat: original.stat,
    instruction,
    metadata,
  });

  return {
    ok: true,
    proposal,
  };
}

function insertTextIntoContent(content, text, options = {}) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const insertion = String(text ?? "").replace(/\r\n/g, "\n");
  const beforeText = String(options.beforeText ?? "");
  const afterText = String(options.afterText ?? "");
  let index = -1;
  let instruction = "插入文本。";

  if (beforeText) {
    index = source.indexOf(beforeText);
    instruction = `在指定文本前插入内容。`;

    if (index < 0) {
      return {
        ok: false,
        message: "没有找到 beforeText 指定的文本。",
      };
    }
  } else if (afterText) {
    const matchIndex = source.indexOf(afterText);
    instruction = `在指定文本后插入内容。`;

    if (matchIndex < 0) {
      return {
        ok: false,
        message: "没有找到 afterText 指定的文本。",
      };
    }

    index = matchIndex + afterText.length;
  } else if (options.line !== undefined && options.line !== null && String(options.line).trim() !== "") {
    const lineResult = lineColumnToIndex(source, options.line, options.column);

    if (!lineResult.ok) return lineResult;

    index = lineResult.index;
    instruction = `在第 ${lineResult.line} 行插入内容。`;
  } else {
    const position = String(options.position ?? "end").toLowerCase();

    if (["start", "top", "beginning", "开头", "文件开头"].includes(position)) {
      index = 0;
      instruction = "在文件开头插入内容。";
    } else {
      index = source.length;
      instruction = "在文件末尾插入内容。";
    }
  }

  return {
    ok: true,
    content: `${source.slice(0, index)}${insertion}${source.slice(index)}`,
    index,
    instruction,
  };
}

function lineColumnToIndex(content, lineValue, columnValue) {
  const line = Number(lineValue);
  const column = columnValue === undefined || columnValue === null || columnValue === "" ? 1 : Number(columnValue);
  const lines = String(content ?? "").split("\n");

  if (!Number.isInteger(line) || line < 1 || line > lines.length + 1) {
    return {
      ok: false,
      message: `行号无效：${lineValue}。当前文件共 ${lines.length} 行。`,
    };
  }

  if (!Number.isInteger(column) || column < 1) {
    return {
      ok: false,
      message: `列号无效：${columnValue}`,
    };
  }

  if (line === lines.length + 1) {
    return {
      ok: true,
      index: String(content ?? "").length,
      line,
      column: 1,
    };
  }

  let index = 0;

  for (let currentLine = 1; currentLine < line; currentLine += 1) {
    index += lines[currentLine - 1].length + 1;
  }

  return {
    ok: true,
    index: index + Math.min(column - 1, lines[line - 1].length),
    line,
    column,
  };
}

function deleteTextFromContent(content, options = {}) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const line = options.line;
  const startLine = options.startLine ?? line;
  const endLine = options.endLine ?? line;

  if (startLine !== undefined && startLine !== null && String(startLine).trim() !== "") {
    return deleteLineRange(source, startLine, endLine);
  }

  if (options.pattern) {
    const flags = sanitizeRegexFlags(options.flags, true);
    const regex = createSafeRegex(options.pattern, flags);

    if (!regex.ok) return regex;

    const replaced = replaceRegexText(source, regex.regex, "");

    if (!replaced.ok) return replaced;

    return {
      ok: true,
      content: replaced.content,
      count: replaced.count,
      instruction: `按正则删除 /${options.pattern}/${flags}，命中 ${replaced.count} 处。`,
    };
  }

  if (options.text) {
    const replaced = replaceExactText(source, options.text, "", options.occurrence ?? "all");

    if (!replaced.ok) return replaced;

    return {
      ok: true,
      content: replaced.content,
      count: replaced.count,
      instruction: `删除指定文本 ${replaced.count} 处。`,
    };
  }

  return {
    ok: false,
    message: "删除文本需要提供 text、pattern，或 startLine/endLine。",
  };
}

function deleteLineRange(content, startLineValue, endLineValue) {
  const normalized = String(content ?? "").replace(/\r\n/g, "\n");
  const hadFinalNewline = normalized.endsWith("\n");
  const lines = normalized.split("\n");

  if (hadFinalNewline) lines.pop();

  const startLine = Number(startLineValue);
  const endLine = endLineValue === undefined || endLineValue === null || endLineValue === "" ? startLine : Number(endLineValue);

  if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine || endLine > lines.length) {
    return {
      ok: false,
      message: `行号范围无效：${startLineValue}-${endLineValue ?? startLineValue}。当前文件共 ${lines.length} 行。`,
    };
  }

  const count = endLine - startLine + 1;
  lines.splice(startLine - 1, count);

  return {
    ok: true,
    content: lines.length > 0 ? `${lines.join("\n")}${hadFinalNewline ? "\n" : ""}` : "",
    count,
    instruction: `删除第 ${startLine}${endLine === startLine ? "" : `-${endLine}`} 行。`,
  };
}

function formatEditableTextContent(content, options = {}) {
  const extension = String(options.extension ?? "").toLowerCase();
  let nextContent = String(content ?? "").replace(/\r\n/g, "\n");
  const changes = [];

  if (extension === ".json") {
    const parsed = parseJsonFileForEdit(nextContent);

    if (!parsed.ok) return parsed;

    nextContent = `${JSON.stringify(parsed.value, null, parsed.indent)}\n`;
    changes.push("JSON 结构化格式化");
  } else {
    if (options.trimTrailingWhitespace !== false) {
      const trimmed = nextContent
        .split("\n")
        .map((line) => line.replace(/[ \t]+$/g, ""))
        .join("\n");

      if (trimmed !== nextContent) {
        changes.push("清理行尾空格");
        nextContent = trimmed;
      }
    }

    if (options.collapseBlankLines) {
      const collapsed = nextContent.replace(/\n{3,}/g, "\n\n");

      if (collapsed !== nextContent) {
        changes.push("压缩连续空行");
        nextContent = collapsed;
      }
    }

    if (options.ensureFinalNewline !== false && nextContent && !nextContent.endsWith("\n")) {
      nextContent += "\n";
      changes.push("补充文件末尾换行");
    }
  }

  if (changes.length === 0) {
    changes.push("统一换行符");
  }

  return {
    ok: true,
    content: nextContent,
    changes,
    instruction: `格式化文本文件：${changes.join("、")}。`,
  };
}

async function readEditableMarkdownOrTxt(target, defaultRoots) {
  const resolved = await resolveEditableTextFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  if (!isMarkdownOrTxtPath(resolved.path)) {
    return {
      ok: false,
      message: "这个工具只支持 Markdown/TXT 文件：.md、.txt。",
    };
  }

  return readEditableAnyTextFile(resolved.path);
}

function isMarkdownOrTxtPath(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  return extension === ".md" || extension === ".txt";
}

async function createMarkdownOutputProposal(store, original, content, outputPath, defaultRoots, { instruction, metadata = {} } = {}) {
  const normalizedContent = ensureFinalNewline(String(content ?? "").replace(/\r\n/g, "\n").trim());

  if (!normalizedContent) {
    return {
      ok: false,
      message: "没有生成有效的 Markdown/TXT 内容。",
      data: { file: original.file },
    };
  }

  if (!outputPath) {
    return createTextEditProposal(store, original, normalizedContent, {
      instruction,
      metadata,
    });
  }

  const resolved = resolveOutputPath(outputPath, defaultRoots);

  if (!resolved) {
    return {
      ok: false,
      message: `无法解析输出路径：${outputPath}`,
    };
  }

  const finalPath = path.extname(resolved) ? resolved : `${resolved}${original.file.extension || ".md"}`;

  if (!isMarkdownOrTxtPath(finalPath)) {
    return {
      ok: false,
      message: "输出文件只支持 .md 或 .txt。",
    };
  }

  if (await pathExists(finalPath)) {
    return {
      ok: false,
      message: `输出文件已经存在，为了避免覆盖请换一个路径：${finalPath}`,
    };
  }

  const parent = path.dirname(finalPath);

  if (!(await isDirectory(parent))) {
    return {
      ok: false,
      message: `输出文件夹不存在：${parent}`,
    };
  }

  const proposal = createEditProposal(store, {
    action: "create",
    path: finalPath,
    fileName: path.basename(finalPath),
    originalContent: "",
    newContent: normalizedContent,
    instruction,
    metadata,
  });

  return {
    ok: true,
    proposal,
  };
}

function ensureFinalNewline(content) {
  const text = String(content ?? "");

  return text && !text.endsWith("\n") ? `${text}\n` : text;
}

function buildSummarizeThenRewritePrompt(file, instruction) {
  return [
    "你正在辅助用户改写一个 Markdown/TXT 文档。",
    "请先理解并概括原文，再输出重写后的完整文件内容。",
    "要求：",
    "1. 只输出一个 fenced code block。",
    "2. 保留重要事实、日期、名称、结论和待办。",
    "3. 用清晰的 Markdown 结构表达。",
    "4. 不要在代码块外解释。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `用户要求：${instruction}`,
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].join("\n");
}

function buildConvertToPlanPrompt(file, instruction) {
  return [
    "你正在把一份 Markdown/TXT 文档转换成可执行计划。",
    "请输出完整 Markdown 文件内容。",
    "建议结构：目标、背景、任务清单、优先级、时间安排、风险、下一步。",
    "要求：只输出一个 fenced code block，不要解释。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `用户要求：${instruction}`,
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].join("\n");
}

function collectMarkdownHeadings(content) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const headings = [];
  let inFence = false;

  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      inFence = !inFence;
      continue;
    }

    if (inFence) continue;

    const match = line.match(/^(#{1,6})\s*(.*?)\s*#*\s*$/);

    if (!match || !match[2].trim()) continue;

    headings.push({
      lineIndex: index,
      level: match[1].length,
      text: match[2].trim(),
      original: line,
    });
  }

  return headings;
}

function generateMarkdownToc(content, { minDepth = 2, maxDepth = 4, title = "目录" } = {}) {
  const min = Math.min(minDepth, maxDepth);
  const max = Math.max(minDepth, maxDepth);
  const headings = collectMarkdownHeadings(content).filter((heading) => heading.level >= min && heading.level <= max);

  if (headings.length === 0) {
    return {
      ok: false,
      message: `没有找到 ${min}-${max} 级 Markdown 标题，无法生成目录。`,
    };
  }

  const slugCounts = new Map();
  const items = headings.map((heading) => {
    const slug = createMarkdownAnchor(heading.text, slugCounts);
    const indent = "  ".repeat(Math.max(0, heading.level - min));

    return {
      ...heading,
      slug,
      line: `${indent}- [${escapeMarkdownLinkText(heading.text)}](#${slug})`,
    };
  });
  const tocContent = [
    "<!-- TOC -->",
    `## ${title}`,
    "",
    ...items.map((item) => item.line),
    "<!-- /TOC -->",
    "",
  ].join("\n");

  return {
    ok: true,
    content: tocContent,
    items,
  };
}

function createMarkdownAnchor(text, slugCounts) {
  const base =
    String(text ?? "")
      .trim()
      .toLowerCase()
      .replace(/[`*_~[\]().,，。！？!?:：;；'"“”‘’]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  const count = slugCounts.get(base) ?? 0;

  slugCounts.set(base, count + 1);

  return count === 0 ? base : `${base}-${count}`;
}

function escapeMarkdownLinkText(text) {
  return String(text ?? "").replace(/[[\]\\]/g, "\\$&");
}

function upsertMarkdownToc(content, tocContent) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const markerPattern = /<!--\s*TOC\s*-->[\s\S]*?<!--\s*\/TOC\s*-->\n*/i;

  if (markerPattern.test(source)) {
    return {
      content: source.replace(markerPattern, tocContent),
      insertedAt: "existing-marker",
    };
  }

  const lines = source.split("\n");
  const firstH1Index = lines.findIndex((line) => /^#\s+/.test(line));

  if (firstH1Index >= 0) {
    lines.splice(firstH1Index + 1, 0, "", tocContent.trimEnd());

    return {
      content: ensureFinalNewline(lines.join("\n")),
      insertedAt: "after-first-h1",
    };
  }

  return {
    content: ensureFinalNewline(`${tocContent.trimEnd()}\n\n${source.trimStart()}`),
    insertedAt: "file-start",
  };
}

function normalizeMarkdownHeadings(content, { baseLevel = 1, preventJumps = true } = {}) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const headings = collectMarkdownHeadings(source);

  if (headings.length === 0) {
    return {
      ok: false,
      message: "没有找到 Markdown 标题。",
    };
  }

  const minLevel = Math.min(...headings.map((heading) => heading.level));
  let previousLevel = 0;
  let changedCount = 0;

  for (const heading of headings) {
    let nextLevel = Math.min(6, Math.max(1, heading.level - minLevel + baseLevel));

    if (preventJumps && previousLevel > 0 && nextLevel > previousLevel + 1) {
      nextLevel = previousLevel + 1;
    }

    const nextLine = `${"#".repeat(nextLevel)} ${heading.text}`;

    if (lines[heading.lineIndex] !== nextLine) {
      lines[heading.lineIndex] = nextLine;
      changedCount += 1;
    }

    previousLevel = nextLevel;
  }

  if (changedCount === 0) {
    return {
      ok: false,
      message: "标题已经符合当前规范，没有生成修改。",
    };
  }

  return {
    ok: true,
    content: lines.join("\n"),
    headingCount: headings.length,
    changedCount,
  };
}

function extractMarkdownActionItems(content, { limit = 30 } = {}) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const items = [];
  let inFence = false;
  let currentSection = "";

  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      inFence = !inFence;
      continue;
    }

    if (inFence) continue;

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);

    if (heading) {
      currentSection = heading[2].trim();
      continue;
    }

    const checkbox = line.match(/^\s*[-*+]\s+\[([ xX])]\s+(.+)$/);
    const keyword = line.match(/(?:TODO|FIXME|待办|行动项|下一步|后续|需处理|需要处理|todo)\s*[:：-]?\s*(.+)$/i);

    if (checkbox && checkbox[1].trim().toLowerCase() !== "x") {
      items.push({
        lineNumber: index + 1,
        text: checkbox[2].trim(),
        kind: "checkbox",
        section: currentSection,
      });
    } else if (keyword) {
      items.push({
        lineNumber: index + 1,
        text: keyword[1].trim(),
        kind: "keyword",
        section: currentSection,
      });
    }

    if (items.length >= limit) break;
  }

  return items;
}

function formatActionItemsMessage(fileName, items) {
  const lines = items.slice(0, 20).map((item, index) => {
    const section = item.section ? `（${item.section}）` : "";

    return `${index + 1}. ${item.text} ${section} - 第 ${item.lineNumber} 行`;
  });

  return `从 ${fileName} 提取到 ${items.length} 个行动项：\n${lines.join("\n")}`;
}

function normalizeMarkdownList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }

  const text = String(value ?? "").trim();

  if (!text) return [];

  return text
    .split(/\n|；|;/)
    .map((line) => line.replace(/^\s*[-*+]\s*/, "").trim())
    .filter(Boolean);
}

function buildDailyReportSection({ date, title, completed, inProgress, blockers, next, notes }) {
  const reportDate = date || new Date().toISOString().slice(0, 10);
  const reportTitle = `${title || "日报"} - ${reportDate}`;
  const lines = [`## ${reportTitle}`, ""];

  appendReportList(lines, "已完成", completed);
  appendReportList(lines, "进行中", inProgress);
  appendReportList(lines, "问题/风险", blockers);
  appendReportList(lines, "下一步", next);

  if (notes) {
    lines.push("### 备注", "", notes.trim(), "");
  }

  if (lines.length <= 2) {
    lines.push("### 备注", "", "暂无详细内容。", "");
  }

  return {
    title: reportTitle,
    date: reportDate,
    content: lines.join("\n").trimEnd(),
  };
}

function appendReportList(lines, title, items) {
  if (!items || items.length === 0) return;

  lines.push(`### ${title}`, "", ...items.map((item) => `- ${item}`), "");
}

function appendSection(content, section) {
  const source = String(content ?? "").replace(/\r\n/g, "\n").trimEnd();
  const sectionContent = String(section?.content ?? section ?? "").trim();

  return ensureFinalNewline(source ? `${source}\n\n${sectionContent}` : sectionContent);
}

function removeMarkdownAnswerBlocks(content, { aggressive = false } = {}) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const nextLines = [];
  let inFence = false;
  let skippingAnswerSection = false;
  let answerSectionLevel = 0;
  let removedCount = 0;

  for (const line of lines) {
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      inFence = !inFence;
      nextLines.push(line);
      continue;
    }

    if (inFence) {
      nextLines.push(line);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);

    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();

      if (skippingAnswerSection && level <= answerSectionLevel) {
        skippingAnswerSection = false;
      }

      if (isAnswerHeading(text)) {
        skippingAnswerSection = true;
        answerSectionLevel = level;
        removedCount += 1;
        continue;
      }
    }

    if (skippingAnswerSection) {
      removedCount += line.trim() ? 1 : 0;
      continue;
    }

    if (isAnswerLine(line, aggressive)) {
      removedCount += 1;
      continue;
    }

    nextLines.push(line);
  }

  if (removedCount === 0) {
    return {
      ok: false,
      message: "没有检测到明显的答案、解析或参考答案内容。",
    };
  }

  return {
    ok: true,
    content: ensureFinalNewline(nextLines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()),
    removedCount,
    aggressive,
  };
}

function isAnswerHeading(text) {
  return /^(答案|参考答案|解析|答案解析|参考解析|标准答案|解答|题解)$/i.test(String(text ?? "").trim());
}

function isAnswerLine(line, aggressive) {
  const text = String(line ?? "").trim();

  if (!text) return false;

  if (/^(?:[-*+]\s*)?(?:答案|参考答案|解析|答案解析|标准答案|正确答案)\s*[:：]/.test(text)) return true;
  if (/^(?:A|B|C|D|正确|错误|对|错)\s*[.、)]?\s*$/.test(text) && aggressive) return true;

  return false;
}

function buildHeuristicPlanFromMarkdown(content, { title = "计划", instruction = "" } = {}) {
  const headings = collectMarkdownHeadings(content);
  const actionItems = extractMarkdownActionItems(content, { limit: 50 });
  const sourceLines = String(content ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^#{1,6}\s+/.test(line) && !/^\s*```/.test(line));
  const tasks = actionItems.length
    ? actionItems.map((item) => item.text)
    : sourceLines
        .filter((line) => /^[-*+]\s+/.test(line) || /^\d+[.)、]\s+/.test(line))
        .map((line) => line.replace(/^[-*+]\s+|^\d+[.)、]\s+/, "").trim())
        .slice(0, 20);
  const objective =
    headings[0]?.text ||
    sourceLines.find((line) => line.length >= 6 && line.length <= 80)?.replace(/^[-*+]\s+/, "") ||
    title;
  const lines = [
    `# ${title}`,
    "",
    "## 目标",
    "",
    `- ${objective}`,
  ];

  if (instruction) {
    lines.push(`- 额外要求：${instruction}`);
  }

  lines.push(
    "",
    "## 任务清单",
    "",
    ...(tasks.length ? tasks.map((task) => `- [ ] ${task}`) : ["- [ ] 梳理需求和范围", "- [ ] 拆分执行步骤", "- [ ] 验证并复盘结果"]),
    "",
    "## 优先级",
    "",
    "- P0：必须完成的核心任务",
    "- P1：提升质量和体验的任务",
    "- P2：可延后优化的任务",
    "",
    "## 风险",
    "",
    "- 范围不清导致返工",
    "- 时间安排过紧",
    "",
    "## 下一步",
    "",
    "- [ ] 确认计划范围",
    "- [ ] 安排第一轮执行",
  );

  return ensureFinalNewline(lines.join("\n").replace(/\n{3,}/g, "\n\n"));
}

function replaceExactText(content, searchText, replacement, occurrence) {
  const source = String(content ?? "");
  const target = String(searchText ?? "");

  if (!target) {
    return {
      ok: false,
      message: "原文本不能为空。",
    };
  }

  const indexes = [];
  let index = source.indexOf(target);

  while (index >= 0) {
    indexes.push(index);
    index = source.indexOf(target, index + target.length);
  }

  if (indexes.length === 0) {
    return {
      ok: false,
      message: "没有在文件中找到这段原文本。",
    };
  }

  if (Number.isInteger(Number(occurrence)) && Number(occurrence) > 0) {
    const occurrenceIndex = Number(occurrence) - 1;

    if (indexes[occurrenceIndex] === undefined) {
      return {
        ok: false,
        message: `只找到 ${indexes.length} 处文本，无法替换第 ${Number(occurrence)} 处。`,
      };
    }

    const start = indexes[occurrenceIndex];

    return {
      ok: true,
      content: `${source.slice(0, start)}${replacement}${source.slice(start + target.length)}`,
      count: 1,
    };
  }

  if (String(occurrence).toLowerCase() === "first") {
    const start = indexes[0];

    return {
      ok: true,
      content: `${source.slice(0, start)}${replacement}${source.slice(start + target.length)}`,
      count: 1,
    };
  }

  return {
    ok: true,
    content: source.split(target).join(replacement),
    count: indexes.length,
  };
}

function sanitizeRegexFlags(flags, globalDefault = true) {
  const raw = String(flags ?? "").replace(/[^dgimsuvy]/g, "");
  const uniqueFlags = Array.from(new Set(raw.split(""))).join("");

  return globalDefault && !uniqueFlags.includes("g") ? `${uniqueFlags}g` : uniqueFlags;
}

function createSafeRegex(pattern, flags) {
  try {
    return {
      ok: true,
      regex: new RegExp(pattern, flags),
    };
  } catch (error) {
    return {
      ok: false,
      message: `正则表达式无效：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function replaceRegexText(content, regex, replacement) {
  const source = String(content ?? "");
  const countRegex = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`);
  let count = 0;
  let match;

  while ((match = countRegex.exec(source))) {
    count += 1;

    if (match[0] === "") countRegex.lastIndex += 1;
  }

  if (count === 0) {
    return {
      ok: false,
      message: "正则没有匹配到任何内容。",
    };
  }

  return {
    ok: true,
    content: source.replace(regex, replacement),
    count,
  };
}

function findMarkdownSection(content, heading) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const normalizedHeading = normalizeHeadingText(heading);
  let headingLine = -1;
  let headingLevel = 0;

  for (const [index, line] of lines.entries()) {
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);

    if (!match) continue;

    if (normalizeHeadingText(match[2]) === normalizedHeading) {
      headingLine = index;
      headingLevel = match[1].length;
      break;
    }
  }

  if (headingLine < 0) {
    return {
      ok: false,
      message: `没有找到 Markdown 标题：${heading}`,
    };
  }

  let endLine = lines.length;

  for (let index = headingLine + 1; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+/);

    if (match && match[1].length <= headingLevel) {
      endLine = index;
      break;
    }
  }

  return {
    ok: true,
    headingLine,
    endLine,
    headingLevel,
    heading: lines[headingLine],
    content: lines.slice(headingLine + 1, endLine).join("\n").trim(),
  };
}

function normalizeHeadingText(value) {
  return String(value ?? "")
    .replace(/^#+\s*/, "")
    .replace(/\s*#+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function rewriteMarkdownSection(content, section, newSectionContent) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const nextLines = splitReplacementLines(newSectionContent);

  lines.splice(section.headingLine + 1, section.endLine - section.headingLine - 1, ...nextLines);

  const nextContent = lines.join("\n");

  if (nextContent === content) {
    return {
      ok: false,
      message: "新章节内容和原章节完全一致。",
    };
  }

  return {
    ok: true,
    content: nextContent,
  };
}

function splitReplacementLines(value) {
  const normalized = String(value ?? "").replace(/\r\n/g, "\n").trim();

  if (!normalized) return [""];

  return ["", ...normalized.split("\n"), ""];
}

function parseJsonFileForEdit(content) {
  try {
    return {
      ok: true,
      value: JSON.parse(content),
      indent: detectJsonIndent(content),
    };
  } catch (error) {
    return {
      ok: false,
      message: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function detectJsonIndent(content) {
  const match = String(content ?? "").match(/\n( +)"/);

  return match ? Math.min(match[1].length, 8) : 2;
}

function parseJsonToolValue(value, valueType) {
  const type = String(valueType ?? "").toLowerCase();

  if (type === "string") return String(value ?? "");
  if (type === "number") return Number(value);
  if (type === "boolean") return value === true || String(value).toLowerCase() === "true";
  if (type === "null") return null;
  if (type === "json") return JSON.parse(String(value ?? "null"));
  if (typeof value !== "string") return value;

  const trimmed = value.trim();

  if (/^(?:true|false|null)$/i.test(trimmed) || /^-?\d+(?:\.\d+)?$/.test(trimmed) || /^[\[{]/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }

  return value;
}

function parseJsonToolValueSafe(value, valueType) {
  try {
    return {
      ok: true,
      value: parseJsonToolValue(value, valueType),
    };
  } catch (error) {
    return {
      ok: false,
      message: `新值解析失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function setJsonPathValue(root, keyPath, value) {
  const segments = parseJsonPathSegments(keyPath);

  if (segments.length === 0) {
    return {
      ok: false,
      message: "JSON 路径不能为空。",
    };
  }

  let cursor = root;

  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];
    const nextSegment = segments[index + 1];

    if (cursor[segment] === undefined || cursor[segment] === null || typeof cursor[segment] !== "object") {
      cursor[segment] = typeof nextSegment === "number" ? [] : {};
    }

    cursor = cursor[segment];
  }

  const lastSegment = segments[segments.length - 1];
  const existed = Object.prototype.hasOwnProperty.call(cursor, lastSegment);
  const oldValue = cursor[lastSegment];

  cursor[lastSegment] = value;

  return {
    ok: true,
    existed,
    oldValue,
  };
}

function deleteJsonPathValue(root, keyPath) {
  const segments = parseJsonPathSegments(keyPath);

  if (segments.length === 0) {
    return {
      ok: false,
      message: "JSON 路径不能为空。",
    };
  }

  let cursor = root;

  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index];

    if (cursor === null || typeof cursor !== "object" || !Object.prototype.hasOwnProperty.call(cursor, segment)) {
      return {
        ok: false,
        message: `JSON 路径不存在：${keyPath}`,
      };
    }

    cursor = cursor[segment];
  }

  const lastSegment = segments[segments.length - 1];

  if (Array.isArray(cursor) && typeof lastSegment === "number") {
    if (lastSegment < 0 || lastSegment >= cursor.length) {
      return {
        ok: false,
        message: `JSON 数组索引不存在：${keyPath}`,
      };
    }

    const [oldValue] = cursor.splice(lastSegment, 1);

    return {
      ok: true,
      oldValue,
    };
  }

  if (cursor === null || typeof cursor !== "object" || !Object.prototype.hasOwnProperty.call(cursor, lastSegment)) {
    return {
      ok: false,
      message: `JSON 路径不存在：${keyPath}`,
    };
  }

  const oldValue = cursor[lastSegment];
  delete cursor[lastSegment];

  return {
    ok: true,
    oldValue,
  };
}

function parseJsonPathSegments(keyPath) {
  const segments = [];
  const pattern = /([^.[\]]+)|\[(\d+|["'][^"']+["'])\]/g;
  let match;

  while ((match = pattern.exec(String(keyPath ?? "")))) {
    const raw = match[1] ?? match[2];

    if (/^\d+$/.test(raw)) {
      segments.push(Number(raw));
    } else {
      segments.push(stripWrappingQuotes(raw));
    }
  }

  return segments;
}

function sanitizeEnvKey(value) {
  const key = String(value ?? "").trim();

  if (!key || key.includes("=") || /\s/.test(key)) return "";

  return /^[A-Za-z0-9_./:@-]+$/.test(key) ? key.slice(0, 160) : "";
}

function isEnvLikePath(filePath) {
  const baseName = path.basename(filePath).toLowerCase();
  const extension = path.extname(filePath).toLowerCase();

  return (
    baseName === ".env" ||
    baseName.startsWith(".env.") ||
    SCANNABLE_TEXT_FILENAMES.has(baseName) ||
    [".env", ".ini", ".toml"].includes(extension)
  );
}

function setEnvValue(content, key, value, options = {}) {
  const normalized = String(content ?? "").replace(/\r\n/g, "\n");
  const hadFinalNewline = normalized.endsWith("\n");
  const lines = normalized ? normalized.split("\n") : [];

  if (hadFinalNewline) lines.pop();

  const keyPattern = new RegExp(`^(\\s*)(export\\s+)?${escapeRegExp(key)}\\s*=`);
  const lineValue = formatEnvValue(value, options.quote);
  const prefix = options.exportPrefix ? "export " : "";
  const nextLine = `${prefix}${key}=${lineValue}`;
  let existed = false;

  for (let index = 0; index < lines.length; index += 1) {
    if (!keyPattern.test(lines[index])) continue;

    lines[index] = nextLine;
    existed = true;
    break;
  }

  if (!existed) {
    lines.push(nextLine);
  }

  return {
    ok: true,
    content: `${lines.join("\n")}\n`,
    existed,
  };
}

function formatEnvValue(value, quoteMode) {
  const text = String(value ?? "");
  const mode = String(quoteMode ?? "auto").toLowerCase();

  if (mode === "none" || quoteMode === false) return text;

  if (mode === "single") {
    return `'${text.replace(/'/g, "'\\''")}'`;
  }

  if (mode === "double" || text === "" || /[\s#"'\\]/.test(text)) {
    return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
  }

  return text;
}

function sanitizeIdentifierLike(value) {
  const text = String(value ?? "").trim();

  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text) ? text : "";
}

function renameSymbolInContent(content, oldName, newName) {
  if (oldName === newName) {
    return {
      ok: false,
      message: "新旧名称相同，没有生成修改。",
    };
  }

  const regex = new RegExp(`(^|[^A-Za-z0-9_$])${escapeRegExp(oldName)}(?=$|[^A-Za-z0-9_$])`, "g");
  let count = 0;
  const nextContent = String(content ?? "").replace(regex, (match, prefix) => {
    count += 1;
    return `${prefix}${newName}`;
  });

  if (count === 0) {
    return {
      ok: false,
      message: `没有找到符号：${oldName}`,
    };
  }

  return {
    ok: true,
    content: nextContent,
    count,
  };
}

function isImportEditableExtension(extension) {
  return [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte"].includes(String(extension).toLowerCase());
}

function updateImportsInContent(content, oldSource, newSource, { remove = false } = {}) {
  if (remove) {
    return removeImportLines(content, oldSource);
  }

  let nextContent = String(content ?? "");
  let count = 0;
  const patterns = [
    new RegExp(`(\\bfrom\\s*)(["'])${escapeRegExp(oldSource)}\\2`, "g"),
    new RegExp(`(^\\s*import\\s*)(["'])${escapeRegExp(oldSource)}\\2`, "gm"),
    new RegExp(`(\\bimport\\s*\\(\\s*)(["'])${escapeRegExp(oldSource)}\\2`, "g"),
    new RegExp(`(\\brequire\\s*\\(\\s*)(["'])${escapeRegExp(oldSource)}\\2`, "g"),
  ];

  for (const pattern of patterns) {
    nextContent = nextContent.replace(pattern, (match, prefix, quote) => {
      count += 1;
      return `${prefix}${quote}${newSource}${quote}`;
    });
  }

  if (count === 0) {
    return {
      ok: false,
      message: `没有找到导入路径：${oldSource}`,
    };
  }

  return {
    ok: true,
    content: nextContent,
    count,
  };
}

function removeImportLines(content, oldSource) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const hadFinalNewline = source.endsWith("\n");
  const lines = source.split("\n");

  if (hadFinalNewline) lines.pop();

  const simpleImportPattern = new RegExp(
    `^\\s*(?:import\\s+[^\\n;]*\\s+from\\s*|export\\s+[^\\n;]*\\s+from\\s*|import\\s*|(?:const|let|var)\\s+[^=]+?=\\s*require\\s*\\()(["'])${escapeRegExp(oldSource)}\\1\\)?\\s*;?\\s*$`,
  );
  const nextLines = [];
  let count = 0;

  for (const line of lines) {
    if (simpleImportPattern.test(line)) {
      count += 1;
      continue;
    }

    nextLines.push(line);
  }

  if (count === 0) {
    return {
      ok: false,
      message: `没有找到可整行删除的导入路径：${oldSource}`,
    };
  }

  return {
    ok: true,
    content: nextLines.length > 0 ? `${nextLines.join("\n")}${hadFinalNewline ? "\n" : ""}` : "",
    count,
  };
}

function escapeRegExp(value) {
  return String(value ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readEditableCodeFile(target, defaultRoots) {
  const resolved = await resolveCodeFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  return readEditableAnyTextFile(resolved.path);
}

function findCodeFunctionBlock(content, functionName) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const name = escapeRegExp(functionName);
  const candidates = [
    new RegExp(`(^|\\n)([ \\t]*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\([^)]*\\)\\s*\\{)`, "m"),
    new RegExp(`(^|\\n)([ \\t]*(?:export\\s+)?(?:const|let|var)\\s+${name}\\s*=\\s*(?:async\\s*)?function\\s*\\([^)]*\\)\\s*\\{)`, "m"),
    new RegExp(`(^|\\n)([ \\t]*(?:export\\s+)?(?:const|let|var)\\s+${name}\\s*=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>\\s*\\{)`, "m"),
    new RegExp(`(^|\\n)([ \\t]*(?:public\\s+|private\\s+|protected\\s+|static\\s+|async\\s+)*${name}\\s*\\([^)]*\\)\\s*\\{)`, "m"),
  ];
  let best = null;

  for (const pattern of candidates) {
    const match = pattern.exec(source);

    if (!match) continue;

    const headerStart = match.index + match[1].length;
    const header = match[2];
    const openBraceIndex = source.indexOf("{", headerStart + header.length - 1);

    if (openBraceIndex < 0) continue;

    const closeBraceIndex = findMatchingBrace(source, openBraceIndex);

    if (closeBraceIndex < 0) continue;

    const candidate = {
      ok: true,
      name: functionName,
      start: headerStart,
      end: closeBraceIndex + 1,
      openBraceIndex,
      startLine: lineNumberForIndex(source, headerStart),
      endLine: lineNumberForIndex(source, closeBraceIndex),
      indent: header.match(/^[ \t]*/)?.[0] ?? "",
      content: source.slice(headerStart, closeBraceIndex + 1),
    };

    if (!best || candidate.start < best.start) {
      best = candidate;
    }
  }

  if (best) return best;

  return {
    ok: false,
    message: `没有找到函数或方法：${functionName}`,
  };
}

function findMatchingBrace(source, openIndex) {
  let depth = 0;
  let state = "code";
  let quote = "";

  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    const previous = source[index - 1];

    if (state === "line-comment") {
      if (char === "\n") state = "code";
      continue;
    }

    if (state === "block-comment") {
      if (char === "*" && next === "/") {
        state = "code";
        index += 1;
      }
      continue;
    }

    if (state === "string") {
      if (char === "\\" && quote !== "`") {
        index += 1;
        continue;
      }

      if (char === quote && previous !== "\\") {
        state = "code";
        quote = "";
      }
      continue;
    }

    if (char === "/" && next === "/") {
      state = "line-comment";
      index += 1;
      continue;
    }

    if (char === "/" && next === "*") {
      state = "block-comment";
      index += 1;
      continue;
    }

    if (char === "\"" || char === "'" || char === "`") {
      state = "string";
      quote = char;
      continue;
    }

    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;

      if (depth === 0) return index;
    }
  }

  return -1;
}

function lineNumberForIndex(content, index) {
  return String(content ?? "").slice(0, index).split("\n").length;
}

function replaceCodeRange(content, start, end, replacement) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const next = String(replacement ?? "").replace(/\r\n/g, "\n").trimEnd();

  return `${source.slice(0, start)}${next}${source.slice(end)}`;
}

function normalizeCodeBlockIndent(content, fallbackIndent = "") {
  const text = String(content ?? "").replace(/\r\n/g, "\n").trim();

  if (!text) return "";

  const lines = text.split("\n");
  const firstIndent = lines[0]?.match(/^[ \t]*/)?.[0] ?? "";

  if (!firstIndent && fallbackIndent) {
    return lines.map((line, index) => (index === 0 || line ? `${fallbackIndent}${line}` : line)).join("\n");
  }

  return lines.join("\n");
}

function sanitizeComponentName(value) {
  const text = String(value ?? "").trim();

  return /^[A-Z][A-Za-z0-9]*$/.test(text) ? text : "";
}

function normalizePropList(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return parsePropDescriptor(item);

        return {
          name: sanitizePropName(item?.name),
          type: sanitizeText(item?.type ?? "string", 80),
          optional: item?.optional !== false,
          defaultValue: item?.defaultValue ?? item?.default ?? "",
        };
      })
      .filter((item) => item.name);
  }

  if (value && typeof value === "object") {
    return Object.entries(value).map(([name, type]) => ({
      name: sanitizePropName(name),
      type: sanitizeText(type, 80) || "string",
      optional: true,
      defaultValue: "",
    })).filter((item) => item.name);
  }

  return String(value ?? "")
    .split(/[,，\n;；]+/)
    .map(parsePropDescriptor)
    .filter((item) => item.name);
}

function parsePropDescriptor(value) {
  const text = String(value ?? "").trim();
  const [rawName, rawType = "string"] = text.split(/:\s*/);
  const optional = rawName.endsWith("?");
  const name = sanitizePropName(rawName.replace(/\?$/, ""));

  return {
    name,
    type: sanitizeText(rawType, 80) || "string",
    optional: optional || true,
    defaultValue: "",
  };
}

function sanitizePropName(value) {
  const text = String(value ?? "").trim();

  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text) ? text : "";
}

function isComponentFileExtension(extension) {
  return [".tsx", ".jsx", ".ts", ".js", ".vue", ".svelte"].includes(String(extension).toLowerCase());
}

function createComponentSkeleton(componentName, extension, props = []) {
  if (extension === ".vue") {
    return createVueComponentSkeleton(componentName, props);
  }

  if (extension === ".svelte") {
    return createSvelteComponentSkeleton(componentName, props);
  }

  if (extension === ".tsx") {
    const propLines = props.length
      ? props.map((prop) => `  ${prop.name}${prop.optional ? "?" : ""}: ${prop.type};`)
      : ["  title?: string;"];
    const destructured = props.length ? `{ ${props.map((prop) => prop.name).join(", ")} }` : "{ title = \"\" }";
    const body = props.length
      ? props.map((prop) => `      {${prop.name} ? <span>{${prop.name}}</span> : null}`).join("\n")
      : "      {title ? <span>{title}</span> : null}";

    return [
      `export type ${componentName}Props = {`,
      ...propLines,
      "};",
      "",
      `export function ${componentName}(${destructured}: ${componentName}Props) {`,
      "  return (",
      `    <section className="${kebabCase(componentName)}">`,
      body,
      "    </section>",
      "  );",
      "}",
    ].join("\n");
  }

  if (extension === ".jsx") {
    const destructured = props.length ? `{ ${props.map((prop) => prop.name).join(", ")} }` : "{ title = \"\" }";
    const body = props.length
      ? props.map((prop) => `      {${prop.name} ? <span>{${prop.name}}</span> : null}`).join("\n")
      : "      {title ? <span>{title}</span> : null}";

    return [
      `export function ${componentName}(${destructured}) {`,
      "  return (",
      `    <section className="${kebabCase(componentName)}">`,
      body,
      "    </section>",
      "  );",
      "}",
    ].join("\n");
  }

  if (extension === ".ts") {
    const propLines = props.length
      ? props.map((prop) => `  ${prop.name}${prop.optional ? "?" : ""}: ${prop.type};`)
      : ["  title?: string;"];

    return [
      `export type ${componentName}Props = {`,
      ...propLines,
      "};",
      "",
      `export function ${componentName}(props: ${componentName}Props = {}) {`,
      "  const root = document.createElement(\"section\");",
      `  root.className = "${kebabCase(componentName)}";`,
      "  return root;",
      "}",
    ].join("\n");
  }

  return [
    `export function ${componentName}(props = {}) {`,
    "  const root = document.createElement(\"section\");",
    `  root.className = "${kebabCase(componentName)}";`,
    "  return root;",
    "}",
  ].join("\n");
}

function createVueComponentSkeleton(componentName, props = []) {
  const propLines = props.length
    ? props.map((prop) => `  ${prop.name}: { type: ${mapVuePropType(prop.type)}, required: ${prop.optional ? "false" : "true"} },`)
    : ["  title: { type: String, default: \"\" },"];

  return [
    "<template>",
    `  <section class="${kebabCase(componentName)}">`,
    "    <slot />",
    "  </section>",
    "</template>",
    "",
    "<script setup>",
    "defineProps({",
    ...propLines,
    "});",
    "</script>",
  ].join("\n");
}

function createSvelteComponentSkeleton(componentName, props = []) {
  const propLines = props.length
    ? props.map((prop) => `  export let ${prop.name}${prop.defaultValue !== "" ? ` = ${JSON.stringify(prop.defaultValue)}` : ""};`)
    : ["  export let title = \"\";"];

  return [
    "<script>",
    ...propLines,
    "</script>",
    "",
    `<section class="${kebabCase(componentName)}">`,
    "  <slot />",
    "</section>",
  ].join("\n");
}

function mapVuePropType(type) {
  const text = String(type ?? "").toLowerCase();

  if (text.includes("number")) return "Number";
  if (text.includes("boolean")) return "Boolean";
  if (text.includes("array")) return "Array";
  if (text.includes("object")) return "Object";

  return "String";
}

function kebabCase(value) {
  return String(value ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();
}

function buildEditFunctionPrompt(file, block, instruction) {
  return [
    "你正在修改一个本地代码文件里的单个函数/方法。",
    "请只输出替换后的完整函数/方法代码块，不要输出整个文件，不要解释。",
    "保持现有缩进、导出方式、类型标注和代码风格。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `函数/方法名：${block.name}`,
    `用户要求：${instruction}`,
    "原函数/方法：",
    "```",
    block.content,
    "```",
  ].join("\n");
}

function buildAddComponentPrompt({ componentName, filePath, extension, props, instruction }) {
  return [
    "你正在为本地前端项目创建一个组件文件。",
    "请输出完整文件内容，只输出一个 fenced code block，不要解释。",
    "保持代码简洁、可运行，避免依赖项目中不存在的库。",
    `组件名：${componentName}`,
    `目标路径：${filePath}`,
    `文件类型：${extension}`,
    `Props：${JSON.stringify(props)}`,
    `用户要求：${instruction}`,
  ].join("\n");
}

function buildUpdateComponentPropsPrompt(file, { componentName, props, instruction }) {
  return [
    "你正在修改一个本地组件文件的 props/interface/default props 和相关使用处。",
    "请输出修改后的完整文件内容，只输出一个 fenced code block，不要解释。",
    "必须保留未相关代码，保持现有代码风格。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    componentName ? `组件名：${componentName}` : "",
    props.length ? `目标 props：${JSON.stringify(props)}` : "",
    instruction ? `用户要求：${instruction}` : "",
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].filter(Boolean).join("\n");
}

function buildFixRuntimeErrorPrompt(file, { errorText, instruction }) {
  return [
    "你正在根据运行错误修复一个本地代码文件。",
    "请输出修改后的完整文件内容，只输出一个 fenced code block，不要解释。",
    "必须保留未相关代码，优先做最小修复。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    instruction ? `用户补充要求：${instruction}` : "",
    errorText ? "错误信息/堆栈：" : "",
    errorText ? "```" : "",
    errorText,
    errorText ? "```" : "",
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].filter(Boolean).join("\n");
}

function sanitizeLogLevel(value) {
  const level = String(value ?? "debug").toLowerCase();

  return ["debug", "log", "info", "warn", "error"].includes(level) ? level : "debug";
}

function addLoggingToContent(content, { extension, functionName, line, level, message }) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  let insertIndex = -1;
  let indent = "";
  let label = message || "debug checkpoint";

  if (functionName) {
    const block = findCodeFunctionBlock(source, functionName);

    if (!block.ok) return block;

    const openLine = lineNumberForIndex(source, block.openBraceIndex);
    insertIndex = openLine;
    indent = `${block.indent}  `;
    label = message || `${functionName} called`;
  } else if (line !== undefined && line !== null && String(line).trim() !== "") {
    const lineNumber = Number(line);

    if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > lines.length + 1) {
      return {
        ok: false,
        message: `行号无效：${line}`,
      };
    }

    insertIndex = lineNumber - 1;
    indent = lines[Math.max(0, Math.min(lines.length - 1, insertIndex))]?.match(/^[ \t]*/)?.[0] ?? "";
  } else {
    return {
      ok: false,
      message: "添加日志需要提供 functionName 或 line。",
    };
  }

  const statement = createLogStatement(extension, level, label, indent);
  lines.splice(insertIndex, 0, statement);

  return {
    ok: true,
    content: lines.join("\n"),
    line: insertIndex + 1,
    instruction: functionName ? `在 ${functionName} 中添加 ${level} 日志。` : `在第 ${insertIndex + 1} 行添加 ${level} 日志。`,
  };
}

function createLogStatement(extension, level, message, indent) {
  if (extension === ".py") {
    return `${indent}print(${JSON.stringify(message)})`;
  }

  return `${indent}console.${level}(${JSON.stringify(message)});`;
}

function removeDebugCodeFromContent(content, { includeWarn = false, includeError = false, includePrint = false } = {}) {
  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const hadFinalNewline = source.endsWith("\n");
  const lines = source.split("\n");

  if (hadFinalNewline) lines.pop();

  const consoleLevels = ["log", "debug", "trace"];

  if (includeWarn) consoleLevels.push("warn");
  if (includeError) consoleLevels.push("error");

  const consolePattern = new RegExp(`^\\s*console\\.(?:${consoleLevels.join("|")})\\s*\\([\\s\\S]*\\)\\s*;?\\s*$`);
  const printPattern = /^\s*print\s*\([\s\S]*\)\s*$/;
  const nextLines = [];
  let count = 0;

  for (const line of lines) {
    if (/^\s*debugger\s*;?\s*$/.test(line) || consolePattern.test(line) || (includePrint && printPattern.test(line))) {
      count += 1;
      continue;
    }

    nextLines.push(line);
  }

  if (count === 0) {
    return {
      ok: false,
      message: "没有找到可清理的调试语句。",
    };
  }

  return {
    ok: true,
    content: nextLines.length > 0 ? `${nextLines.join("\n")}${hadFinalNewline ? "\n" : ""}` : "",
    count,
  };
}

function updateConfigContent(content, filePath, keyPath, rawValue, { valueType } = {}) {
  const normalizedExtension = path.extname(String(filePath ?? "")).toLowerCase();

  if (normalizedExtension === ".json") {
    const parsed = parseJsonFileForEdit(content);

    if (!parsed.ok) return parsed;

    const valueResult = parseJsonToolValueSafe(rawValue, valueType);

    if (!valueResult.ok) return valueResult;

    const setResult = setJsonPathValue(parsed.value, keyPath, valueResult.value);

    if (!setResult.ok) return setResult;

    return {
      ok: true,
      kind: "json",
      content: `${JSON.stringify(parsed.value, null, parsed.indent)}\n`,
    };
  }

  if (isEnvLikePath(filePath)) {
    const key = sanitizeEnvKey(keyPath);

    if (!key) {
      return {
        ok: false,
        message: "这个配置文件类型只支持简单键名。",
      };
    }

    const updated = setEnvValue(content, key, String(rawValue ?? ""));

    return {
      ...updated,
      kind: "env",
    };
  }

  if ([".yaml", ".yml", ".toml", ".ini"].includes(normalizedExtension)) {
    return updateSimpleConfigLine(content, keyPath, rawValue, normalizedExtension);
  }

  return {
    ok: false,
    message: "update_config 暂时只支持 .json、.env、.npmrc、.ini、.toml、.yaml、.yml 配置文件。",
  };
}

function updateSimpleConfigLine(content, keyPath, rawValue, extension) {
  const key = String(keyPath ?? "").trim();

  if (!key || /\n/.test(key)) {
    return {
      ok: false,
      message: "配置键无效。",
    };
  }

  const source = String(content ?? "").replace(/\r\n/g, "\n");
  const hadFinalNewline = source.endsWith("\n");
  const lines = source ? source.split("\n") : [];

  if (hadFinalNewline) lines.pop();

  const separator = extension === ".yaml" || extension === ".yml" ? ":" : "=";
  const value = formatSimpleConfigValue(rawValue, extension);
  const nextLine = `${key}${separator} ${value}`;
  const keyPattern = new RegExp(`^\\s*${escapeRegExp(key)}\\s*[:=]`);
  let found = false;

  for (let index = 0; index < lines.length; index += 1) {
    if (!keyPattern.test(lines[index])) continue;

    lines[index] = nextLine;
    found = true;
    break;
  }

  if (!found) lines.push(nextLine);

  return {
    ok: true,
    kind: extension.replace(".", ""),
    content: `${lines.join("\n")}\n`,
  };
}

function formatSimpleConfigValue(value, extension) {
  if (typeof value === "number" || typeof value === "boolean") return String(value);

  const text = String(value ?? "");

  if (extension === ".yaml" || extension === ".yml") {
    return /[:#\n"'{}\[\],&*?|\-<>=!%@`]/.test(text) || /\s/.test(text) ? JSON.stringify(text) : text;
  }

  return /\s/.test(text) ? JSON.stringify(text) : text;
}

function normalizePathList(value) {
  const rawValues = Array.isArray(value)
    ? value
    : typeof value === "string" && value.trim().startsWith("[")
      ? parseJsonArray(value)
      : typeof value === "string"
        ? value.split(/\n|；|;/)
        : [];

  return uniqueStringList(
    rawValues
      .flatMap((item) => {
        const text = String(item ?? "").trim();

        if (!text) return [];
        if (text.includes("\n")) return text.split(/\n+/);

        return [text];
      })
      .map((item) => stripWrappingQuotes(String(item).trim()))
      .filter(Boolean),
  );
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(value);

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function resolveCodeFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    if (!isScannableTextPath(explicitPath)) {
      return {
        ok: false,
        message: `暂时只支持定位这些文本代码/配置文件：${SCANNABLE_TEXT_EXTENSIONS.join(", ")}`,
      };
    }

    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const exactMatch = await findFileByExactName(roots, target, SCANNABLE_TEXT_EXTENSIONS);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions: SCANNABLE_TEXT_EXTENSIONS,
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个代码文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

async function readCodeTextFile(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到代码文件：${filePath}`,
    };
  }

  if (!isScannableTextPath(absolutePath)) {
    return {
      ok: false,
      message: `暂时只支持这些文本代码/配置文件：${SCANNABLE_TEXT_EXTENSIONS.join(", ")}`,
    };
  }

  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_CODE_LOCATE_FILE_BYTES) {
    return {
      ok: false,
      message: `代码文件太大了，当前定位限制 ${Math.round(MAX_CODE_LOCATE_FILE_BYTES / 1024)}KB：${absolutePath}`,
    };
  }

  const content = await fs.readFile(absolutePath, "utf8");

  return {
    ok: true,
    file: {
      name: path.basename(absolutePath),
      path: absolutePath,
      extension: path.extname(absolutePath).toLowerCase(),
      size: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      kind: "code",
    },
    content,
  };
}

function locateCodeMatches(content, query, limit = MAX_CODE_LOCATE_MATCHES) {
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const tokens = expandCodeQueryTokens(query);
  const matches = [];
  const seenLines = new Set();

  for (const [index, line] of lines.entries()) {
    if (matches.length >= limit) break;

    const lowered = line.toLowerCase();
    const matchedTokens = tokens.filter((token) => lowered.includes(token.toLowerCase()));

    if (matchedTokens.length === 0 || seenLines.has(index)) continue;

    seenLines.add(index);
    matches.push({
      lineNumber: index + 1,
      text: line.trim().slice(0, 260),
      matched: matchedTokens.slice(0, 6),
      context: createLineContext(lines, index, 2),
    });
  }

  return matches;
}

function expandCodeQueryTokens(query) {
  const text = String(query ?? "").trim();
  const tokens = new Set();

  for (const token of text.split(/[\s,，、|/]+/)) {
    const normalized = token.trim();

    if (!normalized) continue;
    if (normalized.length >= 2 || /[\u4e00-\u9fff]/.test(normalized)) {
      tokens.add(normalized);
    }
  }

  const lowered = text.toLowerCase();

  if (/播放|音乐|音频|player|music|audio/.test(lowered)) {
    ["play", "pause", "howl", "audio", "song", "track", "seek", "volume", "currenttime"].forEach((token) =>
      tokens.add(token),
    );
  }

  if (/歌词|lyric/.test(lowered)) {
    ["lyric", "lyrics", "lrc", "line", "scroll"].forEach((token) => tokens.add(token));
  }

  if (/搜索|search/.test(lowered)) {
    ["search", "query", "keyword", "result"].forEach((token) => tokens.add(token));
  }

  if (/网易云|netease/.test(lowered)) {
    ["netease", "song-url", "music.163", "source"].forEach((token) => tokens.add(token));
  }

  return Array.from(tokens).slice(0, 24);
}

function createLineContext(lines, lineIndex, radius) {
  const start = Math.max(0, lineIndex - radius);
  const end = Math.min(lines.length - 1, lineIndex + radius);
  const context = [];

  for (let index = start; index <= end; index += 1) {
    context.push({
      lineNumber: index + 1,
      text: String(lines[index] ?? "").slice(0, 260),
    });
  }

  return context;
}

function formatCodeLocationMessage(file, query, matches) {
  const lines = matches.slice(0, 8).map((match) => {
    const text = match.text ? `：${match.text}` : "";

    return `${file.path}:${match.lineNumber}${text}`;
  });

  return `在 ${file.name} 里定位到 ${matches.length} 处和「${query}」相关的代码：\n${lines.join("\n")}`;
}

async function resolveScanTarget(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await pathExists(explicitPath))) {
    return {
      ok: true,
      path: explicitPath,
      kind: (await isDirectory(explicitPath)) ? "directory" : "file",
    };
  }

  const aliasRoot = resolveRootAlias(target, defaultRoots);

  if (aliasRoot && (await isDirectory(aliasRoot))) {
    return {
      ok: true,
      path: aliasRoot,
      kind: "directory",
    };
  }

  const directory = await resolveDirectory(target, defaultRoots);

  if (directory.ok) {
    return {
      ok: true,
      path: directory.path,
      kind: "directory",
    };
  }

  const file = await resolveCodeFile(target, defaultRoots);

  if (file.ok) {
    return {
      ok: true,
      path: file.path,
      kind: "file",
    };
  }

  return {
    ok: false,
    message: `没有找到要扫描的文件或文件夹：${target}`,
  };
}

async function scanDirectoryForSecrets(root, { modifiedWithinDays = 0 } = {}) {
  const files = await collectScannableFiles(root, { modifiedWithinDays, limit: MAX_SECRET_SCAN_FILES });
  const findings = [];
  let skippedFileCount = files.skippedFileCount;
  let scannedFileCount = 0;

  for (const file of files.files) {
    if (findings.length >= MAX_SECRET_FINDINGS) break;

    const result = await scanFileForSecrets(file.path);

    scannedFileCount += result.scannedFileCount;
    skippedFileCount += result.skippedFileCount;
    findings.push(...result.findings);
  }

  return {
    path: root,
    kind: "directory",
    scannedFileCount,
    skippedFileCount,
    totalCandidateFiles: files.files.length,
    totalFindings: findings.length,
    findings: findings.slice(0, MAX_SECRET_FINDINGS),
  };
}

async function collectScannableFiles(root, { modifiedWithinDays = 0, limit = MAX_SECRET_SCAN_FILES } = {}) {
  const files = [];
  const modifiedAfter = getModifiedAfterMs(modifiedWithinDays);
  let skippedFileCount = 0;
  let visited = 0;

  async function walk(directory, depth) {
    if (files.length >= limit || visited >= MAX_SEARCH_VISITS || depth > 8) return;

    const entries = await safeReadDir(directory);

    for (const entry of entries) {
      if (files.length >= limit || visited >= MAX_SEARCH_VISITS) break;

      const absolutePath = path.join(directory, entry.name);

      visited += 1;

      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) {
          await walk(absolutePath, depth + 1);
        }
        continue;
      }

      if (!entry.isFile()) continue;
      if (!isScannableTextPath(absolutePath)) {
        skippedFileCount += 1;
        continue;
      }

      const stats = await safeStat(absolutePath);

      if (!stats?.isFile()) continue;
      if (modifiedAfter && stats.mtimeMs < modifiedAfter) continue;

      files.push({
        path: absolutePath,
        name: entry.name,
        extension: path.extname(entry.name).toLowerCase(),
        size: stats.size,
        modifiedAt: stats.mtime.toISOString(),
      });
    }
  }

  await walk(root, 0);

  return {
    files,
    skippedFileCount,
    visited,
  };
}

async function scanFileForSecrets(filePath) {
  const absolutePath = resolveInputPath(filePath);
  const stats = absolutePath ? await safeStat(absolutePath) : null;

  if (!absolutePath || !stats?.isFile()) {
    return {
      path: filePath,
      kind: "file",
      scannedFileCount: 0,
      skippedFileCount: 1,
      totalFindings: 0,
      findings: [],
    };
  }

  if (!isScannableTextPath(absolutePath) || stats.size > MAX_SECRET_SCAN_BYTES) {
    return {
      path: absolutePath,
      kind: "file",
      scannedFileCount: 0,
      skippedFileCount: 1,
      totalFindings: 0,
      findings: [],
    };
  }

  const content = await fs.readFile(absolutePath, "utf8").catch(() => "");
  const findings = findSecretFindings(content, absolutePath);

  return {
    path: absolutePath,
    kind: "file",
    scannedFileCount: 1,
    skippedFileCount: 0,
    totalFindings: findings.length,
    findings: findings.slice(0, MAX_SECRET_FINDINGS),
  };
}

function findSecretFindings(content, filePath) {
  const findings = [];
  const lines = String(content ?? "").replace(/\r\n/g, "\n").split("\n");
  const patterns = getSecretPatterns();

  for (const [index, line] of lines.entries()) {
    if (findings.length >= MAX_SECRET_FINDINGS) break;

    for (const pattern of patterns) {
      pattern.regex.lastIndex = 0;

      let match;
      while ((match = pattern.regex.exec(line))) {
        const secretValue = match[pattern.secretGroup ?? 0] ?? match[0];

        findings.push({
          file: {
            name: path.basename(filePath),
            path: filePath,
            extension: path.extname(filePath).toLowerCase(),
          },
          lineNumber: index + 1,
          kind: pattern.kind,
          severity: pattern.severity,
          preview: maskSecretLine(line, secretValue).trim().slice(0, 260),
          valuePreview: maskSecretValue(secretValue),
        });

        if (findings.length >= MAX_SECRET_FINDINGS || match[0].length === 0) break;
      }
    }
  }

  return findings;
}

function getSecretPatterns() {
  return [
    {
      kind: "OpenAI/API key",
      severity: "high",
      regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,
    },
    {
      kind: "AWS access key",
      severity: "high",
      regex: /\bAKIA[0-9A-Z]{16}\b/g,
    },
    {
      kind: "GitHub token",
      severity: "high",
      regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
    },
    {
      kind: "Private key",
      severity: "high",
      regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    },
    {
      kind: "命名密钥字段",
      severity: "medium",
      regex:
        /\b(?:api[_-]?key|secret|token|password|passwd|access[_-]?token|refresh[_-]?token)\b\s*[:=]\s*["']?([A-Za-z0-9_\-./+=:]{8,})["']?/gi,
      secretGroup: 1,
    },
  ];
}

function maskSecretLine(line, secretValue) {
  const secret = String(secretValue ?? "");

  if (!secret) return String(line ?? "");

  return String(line ?? "").replace(secret, maskSecretValue(secret));
}

function maskSecretValue(value) {
  const text = String(value ?? "");

  if (text.length <= 8) return "[hidden]";

  return `${text.slice(0, 4)}...${text.slice(-4)}`;
}

function formatSecretScanMessage(scanResult) {
  const base = `已扫描 ${scanResult.scannedFileCount} 个文件`;

  if (scanResult.totalFindings <= 0) {
    return `${base}，没有发现明显的 API key、token、密码或私钥。`;
  }

  const lines = scanResult.findings.slice(0, 10).map((finding, index) => {
    return `${index + 1}. ${finding.kind} ${finding.file.path}:${finding.lineNumber} ${finding.preview}`;
  });

  return `${base}，发现 ${scanResult.totalFindings} 个疑似敏感片段：\n${lines.join("\n")}`;
}

async function proposeDocxRedTextRemoval(store, filePath, instruction) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  if (path.extname(absolutePath).toLowerCase() !== ".docx") {
    return {
      ok: false,
      message: "删除红字答案目前只支持 .docx 文件。",
    };
  }

  const transform = await removeRedTextFromDocx(absolutePath);

  if (!transform.ok) return transform;

  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: transform.buffer,
    originalStat: transform.originalStat,
    instruction,
    diff: createDocxRedTextRemovalDiff(absolutePath, transform),
    metadata: {
      kind: "docx-red-text-removal",
      removedRunCount: transform.removedRunCount,
      removedTextCount: transform.removedTexts.length,
      editedPartCount: transform.editedPartCount,
    },
  });

  return {
    ok: true,
    message: `已生成删除 ${path.basename(absolutePath)} 中红色文字的提案：检测到 ${transform.removedRunCount} 处红色文本。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".docx",
        kind: "docx",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

async function removeRedTextFromDocx(filePath) {
  const originalStat = await fs.stat(filePath);
  const data = await fs.readFile(filePath);
  const zip = await JSZip.loadAsync(data);
  const redStyleIds = await getRedStyleIds(zip);
  const removedTexts = [];
  const editedParts = [];
  let removedRunCount = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = removeRedRunsFromXml(xml, redStyleIds);

    if (result.removedRunCount <= 0) continue;

    removedRunCount += result.removedRunCount;
    removedTexts.push(...result.removedTexts);
    editedParts.push(entry.name);
    zip.file(entry.name, result.xml);
  }

  if (removedRunCount <= 0) {
    return {
      ok: false,
      message: "没有检测到可删除的红色文字。可能这些答案不是直接标红字体，而是样式、图片、批注或 WPS 特殊格式。",
    };
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return {
    ok: true,
    buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    removedRunCount,
    removedTexts: compactRemovedTexts(removedTexts),
    editedPartCount: editedParts.length,
    editedParts,
  };
}

async function getRedStyleIds(zip) {
  const entry = zip.file("word/styles.xml");

  if (!entry) return new Set();

  const stylesXml = await entry.async("text");
  const redStyleIds = new Set();
  const stylePattern = /<w:style\b[\s\S]*?<\/w:style>/g;
  let match;

  while ((match = stylePattern.exec(stylesXml))) {
    const styleXml = match[0];
    const styleId = getXmlAttribute(styleXml, "w:styleId") || getXmlAttribute(styleXml, "styleId");

    if (styleId && hasRedFormatting(styleXml)) {
      redStyleIds.add(styleId);
    }
  }

  return redStyleIds;
}

function removeRedRunsFromXml(xml, redStyleIds) {
  const removedTexts = [];
  let removedRunCount = 0;
  const resultXml = xml.replace(/<w:r\b[\s\S]*?<\/w:r>/g, (runXml) => {
    if (!runContainsReadableText(runXml) || !runHasRedText(runXml, redStyleIds)) {
      return runXml;
    }

    const text = extractRunText(runXml);

    if (text) {
      removedTexts.push(text);
    }

    removedRunCount += 1;
    return "";
  });

  return {
    xml: resultXml,
    removedRunCount,
    removedTexts,
  };
}

function runContainsReadableText(runXml) {
  return /<w:t\b|<w:tab\b|<w:br\b/.test(runXml);
}

function runHasRedText(runXml, redStyleIds) {
  const runProperties = runXml.match(/<w:rPr\b[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const styleId = getRunStyleId(runProperties);

  return hasRedFormatting(runProperties) || (styleId ? redStyleIds.has(styleId) : false);
}

function hasRedFormatting(xml) {
  return (
    hasRedColorAttribute(xml, /<w:color\b[^>]*>/g, "w:val") ||
    hasRedColorAttribute(xml, /<w:color\b[^>]*>/g, "val") ||
    hasRedColorAttribute(xml, /<w:u\b[^>]*>/g, "w:color") ||
    hasRedColorAttribute(xml, /<w:u\b[^>]*>/g, "color") ||
    /<w:highlight\b[^>]*(?:w:val|val)=["']red["']/i.test(xml)
  );
}

function hasRedColorAttribute(xml, tagPattern, attributeName) {
  let match;

  while ((match = tagPattern.exec(xml))) {
    const value = getXmlAttribute(match[0], attributeName);

    if (isRedColorValue(value)) return true;
  }

  return false;
}

function isRedColorValue(value) {
  const normalized = String(value ?? "").replace(/^#/, "").toLowerCase();

  if (!/^[0-9a-f]{6}$/.test(normalized)) return false;

  const red = Number.parseInt(normalized.slice(0, 2), 16);
  const green = Number.parseInt(normalized.slice(2, 4), 16);
  const blue = Number.parseInt(normalized.slice(4, 6), 16);

  return red >= 160 && green <= 100 && blue <= 100 && red >= green * 1.4 && red >= blue * 1.4;
}

function getRunStyleId(runPropertiesXml) {
  const styleTag = runPropertiesXml.match(/<w:rStyle\b[^>]*>/)?.[0] ?? "";

  return getXmlAttribute(styleTag, "w:val") || getXmlAttribute(styleTag, "val");
}

function getXmlAttribute(xml, attributeName) {
  const escapedName = attributeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(xml ?? "").match(new RegExp(`${escapedName}=["']([^"']+)["']`, "i"));

  return match?.[1] ?? "";
}

function extractRunText(runXml) {
  const parts = [];
  const tokenPattern = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
  let match;

  while ((match = tokenPattern.exec(runXml))) {
    if (typeof match[1] === "string") {
      parts.push(decodeXmlText(match[1]));
    } else if (match[0].startsWith("<w:tab")) {
      parts.push("\t");
    } else if (match[0].startsWith("<w:br")) {
      parts.push("\n");
    }
  }

  return parts.join("").replace(/\s+/g, " ").trim();
}

function decodeXmlText(text) {
  return String(text ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function compactRemovedTexts(values) {
  const result = [];
  const seen = new Set();

  for (const value of values) {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();

    if (!text || seen.has(text)) continue;

    seen.add(text);
    result.push(text);

    if (result.length >= MAX_DOCX_REMOVED_TEXT_PREVIEW) break;
  }

  return result;
}

function isDocxTextPart(name) {
  return (
    name === "word/document.xml" ||
    /^word\/(?:header|footer|footnotes|endnotes|comments)\d*\.xml$/i.test(name)
  );
}

function createDocxRedTextRemovalDiff(filePath, transform) {
  const removedLines = transform.removedTexts.slice(0, MAX_DOCX_REMOVED_TEXT_PREVIEW).map((text) => `- ${text}`);
  const omittedCount = Math.max(0, transform.removedRunCount - transform.removedTexts.length);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    "@@ 删除 Word 文档中的红色文字 @@",
    `检测到红色文本 run：${transform.removedRunCount} 处`,
    `修改 XML 部件：${transform.editedPartCount} 个`,
    ...removedLines,
    omittedCount > 0 ? `... 还有 ${omittedCount} 处红色文本未在预览中展开 ...` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function isRedTextRemovalInstruction(instruction) {
  const text = String(instruction ?? "");

  return /(?:红字|红色|标红|红色答案|标红答案)/.test(text) && /(?:删除|去掉|清除|移除|删掉|去除)/.test(text);
}

async function resolveDocxFile(target, defaultRoots) {
  return resolveFileWithExtension(target, defaultRoots, [".docx"], "docx_replace_text 只支持 .docx 文件。");
}

async function resolvePptxFile(target, defaultRoots) {
  return resolveFileWithExtension(target, defaultRoots, [".pptx"], "pptx_replace_text 只支持 .pptx 文件。");
}

async function resolvePdfFile(target, defaultRoots) {
  return resolveFileWithExtension(target, defaultRoots, [".pdf"], "pdf_annotate 只支持 .pdf 文件。");
}

async function resolveFileWithExtension(target, defaultRoots, extensions, unsupportedMessage) {
  const resolved = await resolveTextFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  if (!extensions.includes(path.extname(resolved.path).toLowerCase())) {
    return {
      ok: false,
      message: unsupportedMessage,
    };
  }

  return resolved;
}

async function proposeDocxTextReplacement(store, filePath, { searchText, replacement, occurrence }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const state = createReplacementState(occurrence);
  const editedParts = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = replaceTextInXmlContainers(
      xml,
      /<w:p\b[\s\S]*?<\/w:p>/g,
      () => /(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g,
      searchText,
      replacement,
      state,
    );

    if (result.count <= 0) continue;

    editedParts.push({ name: entry.name, count: result.count });
    zip.file(entry.name, result.xml);
  }

  if (state.replaced <= 0) {
    return {
      ok: false,
      message: `没有在 Word 文档中找到要替换的文字：${searchText}`,
    };
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `Word 文本替换：${searchText}`,
    diff: createOfficeReplaceDiff(absolutePath, "Word 文本替换", searchText, replacement, state.replaced, editedParts),
    metadata: {
      tool: "docx_replace_text",
      searchText,
      replacement,
      replacementCount: state.replaced,
      editedParts,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 Word 文本替换提案：替换 ${state.replaced} 处。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".docx",
        kind: "docx",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

async function proposeDocxHighlightedTextRemoval(store, filePath, { color, instruction }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const removedTexts = [];
  const editedParts = [];
  let removedRunCount = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = removeHighlightedRunsFromXml(xml, color);

    if (result.removedRunCount <= 0) continue;

    removedRunCount += result.removedRunCount;
    removedTexts.push(...result.removedTexts);
    editedParts.push(entry.name);
    zip.file(entry.name, result.xml);
  }

  if (removedRunCount <= 0) {
    return {
      ok: false,
      message: color ? `没有检测到 ${color} 高亮文字。` : "没有检测到高亮文字。",
    };
  }

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction,
    diff: createDocxRemovalDiff(absolutePath, "删除 Word 高亮文字", removedRunCount, editedParts, removedTexts),
    metadata: {
      tool: "docx_remove_highlighted_text",
      color,
      removedRunCount,
      editedParts,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成删除 ${path.basename(absolutePath)} 中高亮文字的提案：检测到 ${removedRunCount} 处。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

function removeHighlightedRunsFromXml(xml, color) {
  const wanted = normalizeHighlightColor(color);
  const removedTexts = [];
  let removedRunCount = 0;
  const nextXml = xml.replace(/<w:r\b[\s\S]*?<\/w:r>/g, (runXml) => {
    if (!runContainsReadableText(runXml) || !runHasHighlight(runXml, wanted)) return runXml;

    const text = extractRunText(runXml);

    if (text) removedTexts.push(text);

    removedRunCount += 1;
    return "";
  });

  return {
    xml: nextXml,
    removedRunCount,
    removedTexts,
  };
}

function normalizeHighlightColor(color) {
  const text = String(color ?? "").trim().toLowerCase();

  if (!text || text === "any" || text === "all") return "";

  return text;
}

function runHasHighlight(runXml, wanted) {
  const highlightTag = runXml.match(/<w:highlight\b[^>]*>/i)?.[0] ?? "";
  const value = (getXmlAttribute(highlightTag, "w:val") || getXmlAttribute(highlightTag, "val")).toLowerCase();

  if (!value || value === "none") return false;
  if (!wanted) return true;

  return value === wanted;
}

async function proposeDocxParagraphDeletion(store, filePath, { text, pattern, flags }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const matcher = createDocxParagraphMatcher({ text, pattern, flags });

  if (!matcher.ok) return matcher;

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const removedTexts = [];
  const editedParts = [];
  let removedCount = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = deleteParagraphsInXml(xml, matcher.match);

    if (result.removedCount <= 0) continue;

    removedCount += result.removedCount;
    removedTexts.push(...result.removedTexts);
    editedParts.push(entry.name);
    zip.file(entry.name, result.xml);
  }

  if (removedCount <= 0) {
    return {
      ok: false,
      message: "没有找到匹配的 Word 段落。",
    };
  }

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: `删除匹配段落：${text || pattern}`,
    diff: createDocxRemovalDiff(absolutePath, "删除 Word 匹配段落", removedCount, editedParts, removedTexts),
    metadata: {
      tool: "docx_delete_paragraphs_matching",
      removedCount,
      editedParts,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的段落删除提案：删除 ${removedCount} 段。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

function createDocxParagraphMatcher({ text, pattern, flags }) {
  if (pattern) {
    const regex = createSafeRegex(pattern, flags);

    if (!regex.ok) return regex;

    return {
      ok: true,
      match: (paragraphText) => regex.regex.test(paragraphText),
    };
  }

  return {
    ok: true,
    match: (paragraphText) => String(paragraphText ?? "").includes(text),
  };
}

function deleteParagraphsInXml(xml, matchParagraph) {
  const removedTexts = [];
  let removedCount = 0;
  const nextXml = xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraphXml) => {
    const text = extractParagraphText(paragraphXml);

    if (!text || !matchParagraph(text)) return paragraphXml;

    removedTexts.push(text);
    removedCount += 1;
    return "";
  });

  return {
    xml: nextXml,
    removedCount,
    removedTexts,
  };
}

async function proposeDocxParagraphRewrite(store, filePath, { searchText, paragraphIndex, newText, instruction, summarizeText }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const locator = createDocxParagraphLocator({ searchText, paragraphIndex });
  const found = await findDocxParagraphAsync(zip, locator);

  if (!found.ok) return found;

  let replacement = newText;

  if (!replacement) {
    const aiResult = await summarizeText(buildDocxParagraphRewritePrompt(found.text, instruction));

    if (!aiResult.ok) {
      return {
        ok: false,
        message: aiResult.error ?? "生成段落重写失败。",
      };
    }

    replacement = extractGeneratedFileContent(aiResult.content).trim();
  }

  if (!replacement) {
    return {
      ok: false,
      message: "没有生成有效的新段落内容。",
    };
  }

  const entry = zip.file(found.partName);
  const xml = await entry.async("text");
  const rewrittenXml = replaceNthParagraphInXml(xml, found.partParagraphIndex, replacement);

  zip.file(found.partName, rewrittenXml);

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: `重写 Word 段落：${searchText || paragraphIndex}`,
    diff: createSimpleTextDiff(absolutePath, "重写 Word 段落", found.text, replacement),
    metadata: {
      tool: "docx_rewrite_paragraph",
      partName: found.partName,
      paragraphIndex: found.globalIndex,
      oldText: found.text,
      newText: replacement,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的段落重写提案。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

function createDocxParagraphLocator({ searchText, paragraphIndex }) {
  const index = Number(paragraphIndex);

  if (Number.isInteger(index) && index > 0) {
    return {
      type: "index",
      index,
    };
  }

  return {
    type: "text",
    text: String(searchText ?? ""),
  };
}

async function findDocxParagraphAsync(zip, locator) {
  let globalIndex = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    let partParagraphIndex = 0;
    const paragraphPattern = /<w:p\b[\s\S]*?<\/w:p>/g;
    let match;

    while ((match = paragraphPattern.exec(xml))) {
      partParagraphIndex += 1;
      globalIndex += 1;

      const text = extractParagraphText(match[0]);

      if (
        (locator.type === "index" && globalIndex === locator.index) ||
        (locator.type === "text" && text.includes(locator.text))
      ) {
        return {
          ok: true,
          partName: entry.name,
          globalIndex,
          partParagraphIndex,
          text,
        };
      }
    }
  }

  return {
    ok: false,
    message: locator.type === "index" ? `没有找到第 ${locator.index} 个段落。` : `没有找到包含指定文本的段落：${locator.text}`,
  };
}

function replaceNthParagraphInXml(xml, paragraphIndex, newText) {
  let current = 0;

  return xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraphXml) => {
    current += 1;

    if (current !== paragraphIndex) return paragraphXml;

    return replaceParagraphText(paragraphXml, newText);
  });
}

function buildDocxParagraphRewritePrompt(oldText, instruction) {
  return [
    "请重写下面这个 Word 文档段落。",
    "只输出新段落文本，不要解释，不要 Markdown。",
    `用户要求：${instruction}`,
    "原段落：",
    oldText,
  ].join("\n");
}

async function proposeDocxHeadingEdit(store, filePath, { headingText, newText, level, occurrence }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const targetLevel = normalizeHeadingLevel(level);
  const state = createReplacementState(occurrence);
  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const entry = zip.file("word/document.xml");

  if (!entry) {
    return {
      ok: false,
      message: "Word 文档缺少 word/document.xml。",
    };
  }

  const xml = await entry.async("text");
  const result = editHeadingsInXml(xml, {
    headingText,
    newText,
    level: targetLevel,
    state,
  });

  if (result.count <= 0) {
    return {
      ok: false,
      message: `没有找到匹配的 Word 标题：${headingText}`,
    };
  }

  zip.file("word/document.xml", result.xml);

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: `编辑 Word 标题：${headingText}`,
    diff: createSimpleTextDiff(
      absolutePath,
      "编辑 Word 标题",
      headingText,
      `${newText || headingText}${targetLevel ? ` (Heading ${targetLevel})` : ""}`,
    ),
    metadata: {
      tool: "docx_edit_headings",
      headingText,
      newText,
      level: targetLevel,
      count: result.count,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的标题编辑提案：命中 ${result.count} 处。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

function normalizeHeadingLevel(level) {
  const number = Number(level);

  return Number.isInteger(number) && number >= 1 && number <= 9 ? number : 0;
}

function editHeadingsInXml(xml, { headingText, newText, level, state }) {
  let count = 0;
  const nextXml = xml.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraphXml) => {
    if (!isHeadingParagraph(paragraphXml)) return paragraphXml;

    const text = extractParagraphText(paragraphXml);

    if (!text.includes(headingText)) return paragraphXml;

    state.seen += 1;

    if (!shouldReplaceSeenOccurrence(state)) return paragraphXml;

    count += 1;
    let updated = newText ? replaceParagraphText(paragraphXml, newText) : paragraphXml;

    if (level) {
      updated = setParagraphHeadingLevel(updated, level);
    }

    return updated;
  });

  return {
    xml: nextXml,
    count,
  };
}

function isHeadingParagraph(paragraphXml) {
  const styleId = getParagraphStyleId(paragraphXml).toLowerCase();

  return /^heading[1-9]$/.test(styleId) || /^标题[1-9]$/.test(styleId);
}

function getParagraphStyleId(paragraphXml) {
  const styleTag = paragraphXml.match(/<w:pStyle\b[^>]*>/i)?.[0] ?? "";

  return getXmlAttribute(styleTag, "w:val") || getXmlAttribute(styleTag, "val");
}

function setParagraphHeadingLevel(paragraphXml, level) {
  const styleXml = `<w:pStyle w:val="Heading${level}"/>`;

  if (/<w:pPr\b[\s\S]*?<\/w:pPr>/.test(paragraphXml)) {
    return paragraphXml.replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/, (pPr) => {
      if (/<w:pStyle\b[^>]*\/>/.test(pPr)) {
        return pPr.replace(/<w:pStyle\b[^>]*\/>/, styleXml);
      }

      return pPr.replace(/(<w:pPr\b[^>]*>)/, `$1${styleXml}`);
    });
  }

  return paragraphXml.replace(/(<w:p\b[^>]*>)/, `$1<w:pPr>${styleXml}</w:pPr>`);
}

async function proposeDocxTableCellEdit(store, filePath, { tableIndex, row, column, text }) {
  const absolutePath = resolveInputPath(filePath);
  const tableNumber = Number(tableIndex);
  const rowNumber = Number(row);
  const columnNumber = Number(column);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  if (![tableNumber, rowNumber, columnNumber].every((number) => Number.isInteger(number) && number > 0)) {
    return {
      ok: false,
      message: "表格、行、列编号必须是从 1 开始的整数。",
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const entry = zip.file("word/document.xml");

  if (!entry) {
    return {
      ok: false,
      message: "Word 文档缺少 word/document.xml。",
    };
  }

  const xml = await entry.async("text");
  const result = editTableCellInXml(xml, {
    tableIndex: tableNumber,
    row: rowNumber,
    column: columnNumber,
    text,
  });

  if (!result.ok) return result;

  zip.file("word/document.xml", result.xml);

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: `编辑 Word 表格单元格：表 ${tableNumber} 第 ${rowNumber} 行第 ${columnNumber} 列`,
    diff: createSimpleTextDiff(absolutePath, "编辑 Word 表格单元格", result.oldText, text),
    metadata: {
      tool: "docx_edit_table_cell",
      tableIndex: tableNumber,
      row: rowNumber,
      column: columnNumber,
      oldText: result.oldText,
      newText: text,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的表格单元格修改提案。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

function editTableCellInXml(xml, { tableIndex, row, column, text }) {
  let currentTable = 0;
  let edited = false;
  let oldText = "";
  const nextXml = xml.replace(/<w:tbl\b[\s\S]*?<\/w:tbl>/g, (tableXml) => {
    currentTable += 1;

    if (currentTable !== tableIndex) return tableXml;

    let currentRow = 0;
    return tableXml.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (rowXml) => {
      currentRow += 1;

      if (currentRow !== row) return rowXml;

      let currentColumn = 0;
      return rowXml.replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (cellXml) => {
        currentColumn += 1;

        if (currentColumn !== column) return cellXml;

        oldText = extractParagraphText(cellXml);
        edited = true;
        return replaceTableCellText(cellXml, text);
      });
    });
  });

  if (!edited) {
    return {
      ok: false,
      message: `没有找到表 ${tableIndex} 第 ${row} 行第 ${column} 列。`,
    };
  }

  return {
    ok: true,
    xml: nextXml,
    oldText,
  };
}

function replaceTableCellText(cellXml, text) {
  const open = cellXml.match(/^<w:tc\b[^>]*>/)?.[0] ?? "<w:tc>";
  const close = "</w:tc>";
  const tcPr = cellXml.match(/<w:tcPr\b[\s\S]*?<\/w:tcPr>/)?.[0] ?? "";
  const paragraph = createWordParagraphXml(text);

  return `${open}${tcPr}${paragraph}${close}`;
}

async function proposeDocxCommentsRemoval(store, filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const result = await removeDocxCommentsFromZip(zip);

  if (result.removedCommentCount <= 0 && result.removedReferenceCount <= 0) {
    return {
      ok: false,
      message: "没有检测到 Word 批注。",
    };
  }

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: "删除 Word 批注。",
    diff: createDocxSimpleActionDiff(absolutePath, "删除 Word 批注", [
      `批注数量：${result.removedCommentCount}`,
      `清理锚点/引用：${result.removedReferenceCount}`,
    ]),
    metadata: {
      tool: "docx_remove_comments",
      ...result,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的批注删除提案：检测到 ${result.removedCommentCount} 条批注。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

async function removeDocxCommentsFromZip(zip) {
  let removedCommentCount = 0;
  let removedReferenceCount = 0;

  for (const entryName of ["word/comments.xml", "word/commentsExtended.xml", "word/commentsIds.xml"]) {
    const entry = zip.file(entryName);

    if (!entry) continue;

    if (entryName === "word/comments.xml") {
      const xml = await entry.async("text");
      removedCommentCount += (xml.match(/<w:comment\b/g) ?? []).length;
    }

    zip.remove(entryName);
  }

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = removeCommentMarkersFromXml(xml);

    if (result.removedCount <= 0) continue;

    removedReferenceCount += result.removedCount;
    zip.file(entry.name, result.xml);
  }

  await removeDocxCommentRelationships(zip);
  await removeContentTypeOverrides(zip, [
    "/word/comments.xml",
    "/word/commentsExtended.xml",
    "/word/commentsIds.xml",
  ]);

  return {
    removedCommentCount,
    removedReferenceCount,
  };
}

function removeCommentMarkersFromXml(xml) {
  let removedCount = 0;
  let nextXml = String(xml ?? "");
  const patterns = [
    /<w:commentRangeStart\b[^>]*\/>/g,
    /<w:commentRangeEnd\b[^>]*\/>/g,
    /<w:r\b[\s\S]*?<w:commentReference\b[^>]*\/>[\s\S]*?<\/w:r>/g,
    /<w:commentReference\b[^>]*\/>/g,
  ];

  for (const pattern of patterns) {
    nextXml = nextXml.replace(pattern, (match) => {
      removedCount += 1;
      return "";
    });
  }

  return {
    xml: nextXml,
    removedCount,
  };
}

async function removeDocxCommentRelationships(zip) {
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !/^word\/_rels\/.*\.rels$/i.test(entry.name)) continue;

    const xml = await entry.async("text");
    const nextXml = xml.replace(/<Relationship\b[^>]*(?:comments|commentExtended|commentsIds)[^>]*\/>/gi, "");

    if (nextXml !== xml) {
      zip.file(entry.name, nextXml);
    }
  }
}

async function removeContentTypeOverrides(zip, partNames) {
  const entry = zip.file("[Content_Types].xml");

  if (!entry) return;

  let xml = await entry.async("text");

  for (const partName of partNames) {
    const escaped = escapeRegExp(partName);
    xml = xml.replace(new RegExp(`<Override\\b[^>]*PartName=["']${escaped}["'][^>]*/>`, "gi"), "");
  }

  zip.file("[Content_Types].xml", xml);
}

async function proposeDocxAcceptRevisions(store, filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const result = await acceptRevisionsInZip(zip);

  if (result.changeCount <= 0) {
    return {
      ok: false,
      message: "没有检测到可接受的 Word 修订。",
    };
  }

  const buffer = await generateDocxBuffer(zip);
  const proposal = createDocxBinaryEditProposal(store, absolutePath, buffer, originalStat, {
    instruction: "接受 Word 修订。",
    diff: createDocxSimpleActionDiff(absolutePath, "接受 Word 修订", [
      `处理修订标记：${result.changeCount}`,
      `修改 XML 部件：${result.editedParts.length}`,
    ]),
    metadata: {
      tool: "docx_accept_revisions",
      ...result,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的接受修订提案：处理 ${result.changeCount} 处。确认后才会写入文件。`,
    path: absolutePath,
    proposal,
  });
}

async function acceptRevisionsInZip(zip) {
  let changeCount = 0;
  const editedParts = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isDocxRevisionPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = acceptRevisionsInXml(xml);

    if (result.changeCount <= 0 || result.xml === xml) continue;

    changeCount += result.changeCount;
    editedParts.push(entry.name);
    zip.file(entry.name, result.xml);
  }

  await removeTrackRevisionsSetting(zip);

  return {
    changeCount,
    editedParts,
  };
}

function isDocxRevisionPart(name) {
  return isDocxTextPart(name) || /^word\/(?:comments|footnotes|endnotes)\d*\.xml$/i.test(name);
}

function acceptRevisionsInXml(xml) {
  let changeCount = 0;
  let nextXml = String(xml ?? "");

  nextXml = nextXml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, () => {
    changeCount += 1;
    return "";
  });
  nextXml = nextXml.replace(/<w:moveFrom\b[\s\S]*?<\/w:moveFrom>/g, () => {
    changeCount += 1;
    return "";
  });
  nextXml = nextXml.replace(/<w:ins\b[^>]*>([\s\S]*?)<\/w:ins>/g, (_match, inner) => {
    changeCount += 1;
    return inner;
  });
  nextXml = nextXml.replace(/<w:moveTo\b[^>]*>([\s\S]*?)<\/w:moveTo>/g, (_match, inner) => {
    changeCount += 1;
    return inner;
  });
  nextXml = nextXml.replace(/<w:(rPrChange|pPrChange|tblPrChange|tcPrChange|trPrChange)\b[\s\S]*?<\/w:\1>/g, () => {
    changeCount += 1;
    return "";
  });
  nextXml = nextXml.replace(/<w:(?:delText)\b[^>]*>[\s\S]*?<\/w:delText>/g, () => {
    changeCount += 1;
    return "";
  });

  return {
    xml: nextXml,
    changeCount,
  };
}

async function removeTrackRevisionsSetting(zip) {
  const entry = zip.file("word/settings.xml");

  if (!entry) return;

  const xml = await entry.async("text");
  const nextXml = xml.replace(/<w:trackRevisions\b[^>]*\/>/g, "");

  if (nextXml !== xml) {
    zip.file("word/settings.xml", nextXml);
  }
}

async function proposeDocxCleanCopy(store, filePath, { outputPath, defaultRoots, removeComments, acceptRevisions, scrubMetadata }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  const targetPath = await resolveDocxCleanCopyPath(absolutePath, outputPath, defaultRoots);

  if (!targetPath.ok) return targetPath;

  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const actions = [];
  let commentsResult = { removedCommentCount: 0, removedReferenceCount: 0 };
  let revisionsResult = { changeCount: 0, editedParts: [] };

  if (removeComments) {
    commentsResult = await removeDocxCommentsFromZip(zip);
    actions.push(`删除批注 ${commentsResult.removedCommentCount} 条`);
  }

  if (acceptRevisions) {
    revisionsResult = await acceptRevisionsInZip(zip);
    actions.push(`接受修订 ${revisionsResult.changeCount} 处`);
  }

  if (scrubMetadata) {
    await scrubDocxMetadata(zip);
    actions.push("清理核心/应用元数据");
  }

  if (actions.length === 0) {
    actions.push("生成副本");
  }

  const buffer = await generateDocxBuffer(zip);
  const proposal = createEditProposal(store, {
    action: "binary_create",
    path: targetPath.path,
    fileName: path.basename(targetPath.path),
    newBuffer: buffer,
    instruction: "生成 Word 清洁副本。",
    diff: createDocxSimpleActionDiff(absolutePath, "生成 Word 清洁副本", [
      `输出文件：${targetPath.path}`,
      ...actions,
    ]),
    metadata: {
      tool: "docx_generate_clean_copy",
      sourcePath: absolutePath,
      targetPath: targetPath.path,
      commentsResult,
      revisionsResult,
      scrubMetadata,
    },
  });

  return createDocxProposalResult({
    okMessage: `已生成 ${path.basename(absolutePath)} 的清洁副本创建提案：${path.basename(targetPath.path)}。确认后才会创建文件。`,
    path: targetPath.path,
    proposal,
  });
}

async function resolveDocxCleanCopyPath(sourcePath, outputPath, defaultRoots) {
  let targetPath = "";

  if (outputPath) {
    targetPath = resolveOutputPath(outputPath, defaultRoots);
  } else {
    const extension = path.extname(sourcePath);
    const base = sourcePath.slice(0, sourcePath.length - extension.length);
    targetPath = `${base}.clean${extension}`;
  }

  if (!targetPath) {
    return {
      ok: false,
      message: `无法解析输出路径：${outputPath}`,
    };
  }

  if (path.extname(targetPath).toLowerCase() !== ".docx") {
    targetPath += ".docx";
  }

  if (await pathExists(targetPath)) {
    return {
      ok: false,
      message: `输出文件已经存在：${targetPath}`,
    };
  }

  if (!(await isDirectory(path.dirname(targetPath)))) {
    return {
      ok: false,
      message: `输出文件夹不存在：${path.dirname(targetPath)}`,
    };
  }

  return {
    ok: true,
    path: targetPath,
  };
}

async function scrubDocxMetadata(zip) {
  const core = zip.file("docProps/core.xml");

  if (core) {
    const xml = await core.async("text");
    const nextXml = xml
      .replace(/<dc:creator>[\s\S]*?<\/dc:creator>/g, "<dc:creator></dc:creator>")
      .replace(/<cp:lastModifiedBy>[\s\S]*?<\/cp:lastModifiedBy>/g, "<cp:lastModifiedBy></cp:lastModifiedBy>")
      .replace(/<cp:revision>[\s\S]*?<\/cp:revision>/g, "<cp:revision>1</cp:revision>");

    zip.file("docProps/core.xml", nextXml);
  }

  const app = zip.file("docProps/app.xml");

  if (app) {
    const xml = await app.async("text");
    const nextXml = xml.replace(/<Company>[\s\S]*?<\/Company>/g, "<Company></Company>");

    zip.file("docProps/app.xml", nextXml);
  }
}

async function previewDocxTextDiff(filePath, { compareTarget, defaultRoots, searchText, replacement, occurrence }) {
  const before = await extractDocxPlainText(filePath);

  if (!before.ok) return before;

  let afterText = "";
  let label = "";

  if (compareTarget) {
    const resolvedCompare = await resolveDocxFile(compareTarget, defaultRoots);

    if (!resolvedCompare.ok) return resolvedCompare;

    const after = await extractDocxPlainText(resolvedCompare.path);

    if (!after.ok) return after;

    afterText = after.text;
    label = resolvedCompare.path;
  } else {
    if (!searchText) {
      return {
        ok: false,
        message: "预览替换 diff 需要提供 searchText，或者提供 comparePath 对比另一个 .docx。",
      };
    }

    const state = createReplacementState(occurrence);
    afterText = before.text.split(searchText).join(replacement);

    if (state.mode !== "all") {
      const replaced = replaceExactText(before.text, searchText, replacement, occurrence);

      if (!replaced.ok) return replaced;

      afterText = replaced.content;
    }

    label = "替换预览";
  }

  const diff = createUnifiedDiff(before.text, afterText, filePath, label);

  return {
    ok: true,
    message: `已生成 Word 文本差异预览：\n${diff.slice(0, 6000)}`,
    data: {
      file: before.file,
      diff,
    },
  };
}

async function validateDocxOpenable(filePath) {
  const absolutePath = resolveInputPath(filePath);
  const validation = {
    valid: false,
    file: null,
    checks: [],
    stats: {
      paragraphCount: 0,
      tableCount: 0,
      commentCount: 0,
      revisionCount: 0,
    },
  };
  const stats = absolutePath ? await safeStat(absolutePath) : null;

  if (!absolutePath || !stats?.isFile()) {
    validation.checks.push({ name: "exists", ok: false, message: `文件不存在：${filePath}` });
    return validation;
  }

  validation.file = createFileInfo(absolutePath, stats, "docx");

  try {
    const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
    const required = ["[Content_Types].xml", "_rels/.rels", "word/document.xml"];

    for (const name of required) {
      validation.checks.push({
        name,
        ok: Boolean(zip.file(name)),
        message: zip.file(name) ? `存在 ${name}` : `缺少 ${name}`,
      });
    }

    const documentXml = await zip.file("word/document.xml")?.async("text");

    if (documentXml) {
      validation.stats.paragraphCount = (documentXml.match(/<w:p\b/g) ?? []).length;
      validation.stats.tableCount = (documentXml.match(/<w:tbl\b/g) ?? []).length;
      validation.stats.revisionCount = countDocxRevisionMarkers(documentXml);
      validation.checks.push({
        name: "documentXml",
        ok: validation.stats.paragraphCount > 0,
        message: `正文 XML 可读取，段落 ${validation.stats.paragraphCount} 个。`,
      });
    }

    const commentsXml = await zip.file("word/comments.xml")?.async("text").catch(() => "");
    validation.stats.commentCount = commentsXml ? (commentsXml.match(/<w:comment\b/g) ?? []).length : 0;
  } catch (error) {
    validation.checks.push({
      name: "zip",
      ok: false,
      message: `DOCX 解析失败：${error instanceof Error ? error.message : String(error)}`,
    });
  }

  validation.valid = validation.checks.length > 0 && validation.checks.every((check) => check.ok);

  return validation;
}

function formatDocxValidationMessage(validation) {
  const fileName = validation.file?.name ?? "Word 文件";
  const status = validation.valid ? "通过" : "未通过";
  const checks = validation.checks.map((check) => `${check.ok ? "OK" : "FAIL"} ${check.message}`).join("\n");
  const stats = validation.stats
    ? `\n段落：${validation.stats.paragraphCount}，表格：${validation.stats.tableCount}，批注：${validation.stats.commentCount}，修订标记：${validation.stats.revisionCount}`
    : "";

  return `${fileName} 校验${status}。\n${checks}${stats}`;
}

function countDocxRevisionMarkers(xml) {
  return (
    (xml.match(/<w:ins\b/g) ?? []).length +
    (xml.match(/<w:del\b/g) ?? []).length +
    (xml.match(/<w:moveFrom\b/g) ?? []).length +
    (xml.match(/<w:moveTo\b/g) ?? []).length
  );
}

async function extractDocxPlainText(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 Word 文件：${filePath}`,
    };
  }

  try {
    const stats = await fs.stat(absolutePath);
    const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
    const text = await extractDocxPlainTextFromZip(zip);

    return {
      ok: true,
      file: createFileInfo(absolutePath, stats, "docx"),
      text,
    };
  } catch (error) {
    return {
      ok: false,
      message: `读取 Word 文本失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function extractDocxPlainTextFromZip(zip) {
  const parts = [];

  for (const name of ["word/document.xml", ...Object.keys(zip.files).filter((name) => /^word\/(?:header|footer)\d*\.xml$/i.test(name))]) {
    const entry = zip.file(name);

    if (!entry) continue;

    const xml = await entry.async("text");
    const paragraphs = [];
    let match;
    const paragraphPattern = /<w:p\b[\s\S]*?<\/w:p>/g;

    while ((match = paragraphPattern.exec(xml))) {
      const text = extractParagraphText(match[0]);

      if (text) paragraphs.push(text);
    }

    if (paragraphs.length) {
      parts.push(paragraphs.join("\n"));
    }
  }

  return parts.join("\n\n");
}

function extractParagraphText(paragraphXml) {
  const parts = [];
  const tokenPattern =
    /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:delText\b[^>]*>([\s\S]*?)<\/w:delText>/g;
  let match;

  while ((match = tokenPattern.exec(String(paragraphXml ?? "")))) {
    if (typeof match[1] === "string") {
      parts.push(decodeXmlText(match[1]));
    } else if (typeof match[2] === "string") {
      parts.push(decodeXmlText(match[2]));
    } else if (match[0].startsWith("<w:tab")) {
      parts.push("\t");
    } else if (match[0].startsWith("<w:br")) {
      parts.push("\n");
    }
  }

  return parts.join("").replace(/[ \t]+\n/g, "\n").replace(/\s+/g, " ").trim();
}

function replaceParagraphText(paragraphXml, text) {
  const open = paragraphXml.match(/^<w:p\b[^>]*>/)?.[0] ?? "<w:p>";
  const close = "</w:p>";
  const pPr = paragraphXml.match(/<w:pPr\b[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  const firstRunPr = paragraphXml.match(/<w:rPr\b[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const runs = createWordRunsXml(text, firstRunPr);

  return `${open}${pPr}${runs}${close}`;
}

function createWordParagraphXml(text) {
  return `<w:p>${createWordRunsXml(text, "")}</w:p>`;
}

function createWordRunsXml(text, runProperties = "") {
  const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  const runs = [];

  for (const [index, line] of lines.entries()) {
    if (index > 0) {
      runs.push(`<w:r>${runProperties}<w:br/></w:r>`);
    }

    runs.push(`<w:r>${runProperties}<w:t xml:space="preserve">${encodeXmlText(line)}</w:t></w:r>`);
  }

  return runs.join("");
}

async function generateDocxBuffer(zip) {
  return zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

function createDocxBinaryEditProposal(store, filePath, buffer, originalStat, { instruction, diff, metadata }) {
  return createEditProposal(store, {
    action: "binary_edit",
    path: filePath,
    fileName: path.basename(filePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction,
    diff,
    metadata,
  });
}

function createDocxProposalResult({ okMessage, path: filePath, proposal }) {
  return {
    ok: true,
    message: okMessage,
    data: {
      file: {
        name: path.basename(filePath),
        path: filePath,
        extension: ".docx",
        kind: "docx",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function createDocxRemovalDiff(filePath, title, count, editedParts, removedTexts) {
  const partLines = editedParts.slice(0, 12).map((part) => `# ${part}`);
  const removedLines = compactRemovedTexts(removedTexts).slice(0, MAX_DOCX_REMOVED_TEXT_PREVIEW).map((text) => `- ${text}`);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} @@`,
    `删除数量：${count}`,
    ...partLines,
    ...removedLines,
  ].join("\n");
}

function createSimpleTextDiff(filePath, title, oldText, newText) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} @@`,
    `- ${String(oldText ?? "").replace(/\s+/g, " ").trim() || "(空)"}`,
    `+ ${String(newText ?? "").replace(/\s+/g, " ").trim() || "(空)"}`,
  ].join("\n");
}

function createDocxSimpleActionDiff(filePath, title, lines) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} @@`,
    ...lines,
  ].join("\n");
}

async function proposePptxTextReplacement(store, filePath, { searchText, replacement, occurrence }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PPT 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const state = createReplacementState(occurrence);
  const editedParts = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isPptxSlideTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = replaceTextInXmlContainers(
      xml,
      /<a:p\b[\s\S]*?<\/a:p>/g,
      () => /(<a:t\b[^>]*>)([\s\S]*?)(<\/a:t>)/g,
      searchText,
      replacement,
      state,
    );

    if (result.count <= 0) continue;

    editedParts.push({ name: entry.name, count: result.count });
    zip.file(entry.name, result.xml);
  }

  if (state.replaced <= 0) {
    return {
      ok: false,
      message: `没有在 PPT 中找到要替换的文字：${searchText}`,
    };
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `PPT 文本替换：${searchText}`,
    diff: createOfficeReplaceDiff(absolutePath, "PPT 文本替换", searchText, replacement, state.replaced, editedParts),
    metadata: {
      tool: "pptx_replace_text",
      searchText,
      replacement,
      replacementCount: state.replaced,
      editedParts,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 PPT 文本替换提案：替换 ${state.replaced} 处。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pptx",
        kind: "presentation",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

async function readPptxDeck(filePath, { maxSlides } = {}) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PPT 文件：${filePath}`,
    };
  }

  try {
    const stats = await fs.stat(absolutePath);
    const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
    const deck = await getPptxDeckStructure(zip);

    if (!deck.ok) return deck;

    const limit = clampInteger(maxSlides, 1, MAX_PPTX_PREVIEW_SLIDES, MAX_PPTX_PREVIEW_SLIDES);
    const slides = [];

    for (const slide of deck.slides.slice(0, limit)) {
      const slideXml = await zip.file(slide.partName)?.async("text");
      const notesXml = slide.notesPartName ? await zip.file(slide.notesPartName)?.async("text") : "";
      const paragraphs = extractPptxParagraphs(slideXml ?? "");
      const notes = extractPptxParagraphs(notesXml ?? "");

      slides.push({
        number: slide.number,
        partName: slide.partName,
        title: paragraphs.find(Boolean) ?? "",
        text: paragraphs.join("\n"),
        notes: notes.join("\n"),
        textCount: paragraphs.length,
        hasNotes: notes.length > 0,
      });
    }

    return {
      ok: true,
      message: `已读取 ${path.basename(absolutePath)}：${deck.slides.length} 页幻灯片。`,
      data: {
        file: createFileInfo(absolutePath, stats, "presentation"),
        slideCount: deck.slides.length,
        slides,
        omittedSlideCount: Math.max(0, deck.slides.length - slides.length),
        warnings: deck.warnings,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `PPT 读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function proposePptxSlideTextReplacement(store, filePath, { slides, searchText, replacement, occurrence }) {
  const loaded = await loadPptxForEdit(filePath);

  if (!loaded.ok) return loaded;

  const selected = selectPptxSlides(loaded.deck, slides);

  if (!selected.ok) return selected;

  const state = createReplacementState(occurrence);
  const editedParts = [];

  for (const slide of selected.slides) {
    const entry = loaded.zip.file(slide.partName);

    if (!entry) continue;

    const xml = await entry.async("text");
    const result = replaceTextInXmlContainers(
      xml,
      /<a:p\b[\s\S]*?<\/a:p>/g,
      () => /(<a:t\b[^>]*>)([\s\S]*?)(<\/a:t>)/g,
      searchText,
      replacement,
      state,
    );

    if (result.count <= 0) continue;

    editedParts.push({ name: slide.partName, slideNumber: slide.number, count: result.count });
    loaded.zip.file(slide.partName, result.xml);
  }

  if (state.replaced <= 0) {
    return {
      ok: false,
      message: `没有在指定 PPT 幻灯片中找到要替换的文字：${searchText}`,
    };
  }

  const proposal = await createPptxBinaryProposal(store, loaded, {
    instruction: `PPT 指定页文本替换：${searchText}`,
    diff: createOfficeReplaceDiff(
      loaded.absolutePath,
      `PPT 指定页文本替换：${selected.numbers.join(", ")}`,
      searchText,
      replacement,
      state.replaced,
      editedParts,
    ),
    metadata: {
      tool: "pptx_edit_slide_text",
      slides: selected.numbers,
      searchText,
      replacement,
      replacementCount: state.replaced,
      editedParts,
    },
  });

  return createPptxProposalResult(loaded.absolutePath, proposal, {
    message: `已生成 ${path.basename(loaded.absolutePath)} 的指定页文字替换提案：替换 ${state.replaced} 处。确认后才会写入文件。`,
  });
}

async function proposePptxDeleteSlides(store, filePath, { slides }) {
  const loaded = await loadPptxForEdit(filePath);

  if (!loaded.ok) return loaded;

  const selected = selectPptxSlides(loaded.deck, slides);

  if (!selected.ok) return selected;

  if (selected.slides.length >= loaded.deck.slides.length) {
    return {
      ok: false,
      message: "不能删除 PPT 的全部幻灯片。",
    };
  }

  const deleteRidSet = new Set(selected.slides.map((slide) => slide.relationshipId));
  const deletePartSet = new Set();

  for (const slide of selected.slides) {
    deletePartSet.add(slide.partName);
    deletePartSet.add(getPptxSlideRelsPath(slide.partName));
    if (slide.notesPartName) {
      deletePartSet.add(slide.notesPartName);
      deletePartSet.add(getPptxNotesRelsPath(slide.notesPartName));
    }
  }

  loaded.zip.file("ppt/presentation.xml", removePptxSlideIds(loaded.deck.presentationXml, deleteRidSet));
  loaded.zip.file("ppt/_rels/presentation.xml.rels", removeOfficeRelationships(loaded.deck.presentationRelsXml, deleteRidSet));

  const contentTypes = await loaded.zip.file("[Content_Types].xml")?.async("text");

  if (contentTypes) {
    loaded.zip.file("[Content_Types].xml", removeContentTypeOverrides(contentTypes, deletePartSet));
  }

  for (const partName of deletePartSet) {
    loaded.zip.remove(partName);
  }

  const proposal = await createPptxBinaryProposal(store, loaded, {
    instruction: `删除 PPT 幻灯片：${selected.numbers.join(", ")}`,
    diff: createPptxSlideActionDiff(loaded.absolutePath, "删除 PPT 幻灯片", [
      `原页数：${loaded.deck.slides.length}`,
      `删除页码：${selected.numbers.join(", ")}`,
      `新页数：${loaded.deck.slides.length - selected.slides.length}`,
    ]),
    metadata: {
      tool: "pptx_delete_slides",
      slides: selected.numbers,
      originalSlideCount: loaded.deck.slides.length,
      newSlideCount: loaded.deck.slides.length - selected.slides.length,
    },
  });

  return createPptxProposalResult(loaded.absolutePath, proposal, {
    message: `已生成 ${path.basename(loaded.absolutePath)} 的删除幻灯片提案：删除 ${selected.slides.length} 页。确认后才会写入文件。`,
  });
}

async function proposePptxDuplicateSlide(store, filePath, { slideNumber, afterSlide }) {
  const loaded = await loadPptxForEdit(filePath);

  if (!loaded.ok) return loaded;

  const number = Number(slideNumber);

  if (!Number.isInteger(number) || number < 1 || number > loaded.deck.slides.length) {
    return {
      ok: false,
      message: `要复制的幻灯片页码无效：${slideNumber}`,
    };
  }

  const source = loaded.deck.slides[number - 1];
  const newSlideNumber = getNextPptxSlidePartNumber(loaded.zip);
  const newPartName = `ppt/slides/slide${newSlideNumber}.xml`;
  const newRelPartName = `ppt/slides/_rels/slide${newSlideNumber}.xml.rels`;
  const sourceXml = await loaded.zip.file(source.partName)?.async("text");
  const sourceRelsXml = await loaded.zip.file(getPptxSlideRelsPath(source.partName))?.async("text");

  if (!sourceXml) {
    return {
      ok: false,
      message: `源幻灯片缺少 XML：${source.partName}`,
    };
  }

  loaded.zip.file(newPartName, sourceXml);

  if (sourceRelsXml) {
    loaded.zip.file(newRelPartName, removePptxNotesRelationships(sourceRelsXml));
  }

  const nextRid = getNextRelationshipId(loaded.deck.presentationRelationships);
  const nextSlideId = getNextPptxSlideId(loaded.deck.slideIds);
  const target = `slides/slide${newSlideNumber}.xml`;
  const newRelationshipXml = createOfficeRelationshipXml({
    id: nextRid,
    type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide",
    target,
  });
  const afterNumber = clampInteger(afterSlide, 0, loaded.deck.slides.length, source.number);
  const insertIndex = afterNumber <= 0 ? loaded.deck.slides.length : Math.min(afterNumber, loaded.deck.slides.length);
  const newSlideIdXml = `<p:sldId id="${nextSlideId}" r:id="${nextRid}"/>`;

  loaded.zip.file(
    "ppt/presentation.xml",
    insertPptxSlideId(loaded.deck.presentationXml, newSlideIdXml, insertIndex),
  );
  loaded.zip.file(
    "ppt/_rels/presentation.xml.rels",
    insertOfficeRelationship(loaded.deck.presentationRelsXml, newRelationshipXml),
  );

  const contentTypes = await loaded.zip.file("[Content_Types].xml")?.async("text");

  if (contentTypes) {
    loaded.zip.file(
      "[Content_Types].xml",
      upsertContentTypeOverride(
        contentTypes,
        `/${newPartName}`,
        "application/vnd.openxmlformats-officedocument.presentationml.slide+xml",
      ),
    );
  }

  const proposal = await createPptxBinaryProposal(store, loaded, {
    instruction: `复制 PPT 第 ${source.number} 页`,
    diff: createPptxSlideActionDiff(loaded.absolutePath, "复制 PPT 幻灯片", [
      `源页码：${source.number}`,
      `插入到第 ${insertIndex + 1} 页位置`,
      `新增部件：${newPartName}`,
    ]),
    metadata: {
      tool: "pptx_duplicate_slide",
      sourceSlide: source.number,
      insertedAt: insertIndex + 1,
      newPartName,
    },
  });

  return createPptxProposalResult(loaded.absolutePath, proposal, {
    message: `已生成 ${path.basename(loaded.absolutePath)} 的复制幻灯片提案：复制第 ${source.number} 页。确认后才会写入文件。`,
  });
}

async function proposePptxReorderSlides(store, filePath, { order }) {
  const loaded = await loadPptxForEdit(filePath);

  if (!loaded.ok) return loaded;

  const numbers = normalizePageNumberList(order);

  if (numbers.length !== loaded.deck.slides.length || new Set(numbers).size !== numbers.length) {
    return {
      ok: false,
      message: `重排 PPT 需要提供完整且不重复的页码顺序。当前共 ${loaded.deck.slides.length} 页。`,
    };
  }

  if (numbers.some((number) => number < 1 || number > loaded.deck.slides.length)) {
    return {
      ok: false,
      message: `页码超出范围。当前共 ${loaded.deck.slides.length} 页。`,
    };
  }

  const reorderedSlideIds = numbers.map((number) => loaded.deck.slideIds[number - 1].xml);
  const nextPresentationXml = replacePptxSlideIdList(loaded.deck.presentationXml, reorderedSlideIds);

  loaded.zip.file("ppt/presentation.xml", nextPresentationXml);

  const proposal = await createPptxBinaryProposal(store, loaded, {
    instruction: `重排 PPT 幻灯片：${numbers.join(", ")}`,
    diff: createPptxSlideActionDiff(loaded.absolutePath, "重排 PPT 幻灯片", [
      `原顺序：${loaded.deck.slides.map((slide) => slide.number).join(", ")}`,
      `新顺序：${numbers.join(", ")}`,
    ]),
    metadata: {
      tool: "pptx_reorder_slides",
      order: numbers,
    },
  });

  return createPptxProposalResult(loaded.absolutePath, proposal, {
    message: `已生成 ${path.basename(loaded.absolutePath)} 的幻灯片重排提案。确认后才会写入文件。`,
  });
}

async function validatePptxDeck(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PPT 文件：${filePath}`,
    };
  }

  const validation = {
    valid: false,
    warnings: [],
    errors: [],
    slideCount: 0,
  };

  try {
    const stats = await fs.stat(absolutePath);
    const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
    const deck = await getPptxDeckStructure(zip);

    if (!deck.ok) {
      validation.errors.push(deck.message);
    } else {
      validation.slideCount = deck.slides.length;
      validation.warnings.push(...deck.warnings);

      for (const slide of deck.slides) {
        if (!zip.file(slide.partName)) validation.errors.push(`缺少幻灯片部件：${slide.partName}`);
      }
    }

    validation.valid = validation.errors.length === 0 && validation.slideCount > 0;

    return {
      ok: validation.valid,
      message: validation.valid
        ? `PPT 可打开：${path.basename(absolutePath)}，共 ${validation.slideCount} 页。${validation.warnings.length ? `提示：${validation.warnings.join("；")}` : ""}`
        : `PPT 校验未通过：${validation.errors.join("；")}`,
      data: {
        ...validation,
        file: createFileInfo(absolutePath, stats, "presentation"),
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `PPT 校验失败：${error instanceof Error ? error.message : String(error)}`,
      data: validation,
    };
  }
}

async function loadPptxForEdit(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PPT 文件：${filePath}`,
    };
  }

  if (path.extname(absolutePath).toLowerCase() !== ".pptx") {
    return {
      ok: false,
      message: "PPT 工具只支持 .pptx 文件。",
    };
  }

  try {
    const originalStat = await fs.stat(absolutePath);
    const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
    const deck = await getPptxDeckStructure(zip);

    if (!deck.ok) return deck;

    return {
      ok: true,
      absolutePath,
      originalStat,
      zip,
      deck,
    };
  } catch (error) {
    return {
      ok: false,
      message: `PPT 读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function getPptxDeckStructure(zip) {
  const presentationEntry = zip.file("ppt/presentation.xml");
  const relsEntry = zip.file("ppt/_rels/presentation.xml.rels");

  if (!presentationEntry || !relsEntry) {
    return {
      ok: false,
      message: "PPT 文件缺少 ppt/presentation.xml 或 presentation.xml.rels。",
    };
  }

  const presentationXml = await presentationEntry.async("text");
  const presentationRelsXml = await relsEntry.async("text");
  const slideIds = parsePptxSlideIds(presentationXml);
  const relationships = parseOfficeRelationships(presentationRelsXml);
  const relationshipMap = new Map(relationships.map((relationship) => [relationship.id, relationship]));
  const warnings = [];
  const slides = [];

  for (const [index, slideId] of slideIds.entries()) {
    const relationship = relationshipMap.get(slideId.relationshipId);

    if (!relationship) {
      warnings.push(`幻灯片 ${index + 1} 缺少 relationship：${slideId.relationshipId}`);
      continue;
    }

    const partName = resolveOfficeRelationshipTarget("ppt/presentation.xml", relationship.target);
    const slideRelsPath = getPptxSlideRelsPath(partName);
    const slideRelsXml = await zip.file(slideRelsPath)?.async("text");
    const notesPartName = slideRelsXml ? findPptxNotesPartName(partName, slideRelsXml) : "";

    slides.push({
      number: slides.length + 1,
      slideId: slideId.id,
      relationshipId: slideId.relationshipId,
      partName,
      slideRelsPath,
      notesPartName,
    });
  }

  if (slides.length === 0) {
    const fallback = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((first, second) => getSlideNumber(first) - getSlideNumber(second));

    warnings.push("未能从 presentation.xml 解析幻灯片顺序，已按 slideN.xml 文件名排序。");
    fallback.forEach((partName, index) => {
      slides.push({
        number: index + 1,
        slideId: "",
        relationshipId: "",
        partName,
        slideRelsPath: getPptxSlideRelsPath(partName),
        notesPartName: "",
      });
    });
  }

  return {
    ok: true,
    presentationXml,
    presentationRelsXml,
    presentationRelationships: relationships,
    slideIds,
    slides,
    warnings,
  };
}

function parsePptxSlideIds(presentationXml) {
  const result = [];
  const list = presentationXml.match(/<p:sldIdLst\b[\s\S]*?<\/p:sldIdLst>/)?.[0] ?? "";
  const pattern = /<p:sldId\b[^>]*\/>/g;
  let match;

  while ((match = pattern.exec(list))) {
    result.push({
      xml: match[0],
      id: getXmlAttribute(match[0], "id"),
      relationshipId: getXmlAttribute(match[0], "r:id"),
    });
  }

  return result;
}

function parseOfficeRelationships(xml) {
  const result = [];
  const pattern = /<Relationship\b[^>]*\/>/g;
  let match;

  while ((match = pattern.exec(String(xml ?? "")))) {
    result.push({
      xml: match[0],
      id: getXmlAttribute(match[0], "Id"),
      type: getXmlAttribute(match[0], "Type"),
      target: getXmlAttribute(match[0], "Target"),
    });
  }

  return result;
}

function resolveOfficeRelationshipTarget(sourcePartName, target) {
  const text = String(target ?? "");

  if (text.startsWith("/")) return text.replace(/^\/+/, "");

  const sourceDirectory = path.posix.dirname(sourcePartName);

  return path.posix.normalize(path.posix.join(sourceDirectory, text));
}

function findPptxNotesPartName(slidePartName, slideRelsXml) {
  const relationships = parseOfficeRelationships(slideRelsXml);
  const notes = relationships.find((relationship) => /\/notesSlide$/i.test(relationship.type));

  return notes ? resolveOfficeRelationshipTarget(slidePartName, notes.target) : "";
}

function extractPptxParagraphs(xml) {
  const paragraphs = [];
  const paragraphPattern = /<a:p\b[\s\S]*?<\/a:p>/g;
  let match;

  while ((match = paragraphPattern.exec(String(xml ?? "")))) {
    const texts = [];
    let textMatch;
    const textPattern = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;

    while ((textMatch = textPattern.exec(match[0]))) {
      texts.push(decodeXmlText(textMatch[1]));
    }

    const text = texts.join("").replace(/\s+/g, " ").trim();

    if (text) paragraphs.push(text);
  }

  return paragraphs;
}

function selectPptxSlides(deck, slides) {
  const numbers = normalizePageNumberList(slides);

  if (numbers.length === 0) {
    return {
      ok: false,
      message: "需要提供 PPT 页码，例如 slides: [1, 3]。",
    };
  }

  const invalid = numbers.filter((number) => number < 1 || number > deck.slides.length);

  if (invalid.length > 0) {
    return {
      ok: false,
      message: `PPT 页码超出范围：${invalid.join(", ")}。当前共 ${deck.slides.length} 页。`,
    };
  }

  return {
    ok: true,
    numbers,
    slides: numbers.map((number) => deck.slides[number - 1]),
  };
}

function getPptxSlideRelsPath(slidePartName) {
  const fileName = path.posix.basename(slidePartName);

  return `${path.posix.dirname(slidePartName)}/_rels/${fileName}.rels`;
}

function getPptxNotesRelsPath(notesPartName) {
  const fileName = path.posix.basename(notesPartName);

  return `${path.posix.dirname(notesPartName)}/_rels/${fileName}.rels`;
}

function removePptxSlideIds(presentationXml, deleteRidSet) {
  return presentationXml.replace(/<p:sldId\b[^>]*\/>/g, (slideIdXml) =>
    deleteRidSet.has(getXmlAttribute(slideIdXml, "r:id")) ? "" : slideIdXml,
  );
}

function removeOfficeRelationships(relsXml, deleteRidSet) {
  return relsXml.replace(/<Relationship\b[^>]*\/>/g, (relationshipXml) =>
    deleteRidSet.has(getXmlAttribute(relationshipXml, "Id")) ? "" : relationshipXml,
  );
}

function removeContentTypeOverrides(contentTypesXml, partNames) {
  return contentTypesXml.replace(/<Override\b[^>]*\/>/g, (overrideXml) => {
    const partName = getXmlAttribute(overrideXml, "PartName").replace(/^\/+/, "");

    return partNames.has(partName) ? "" : overrideXml;
  });
}

function getNextPptxSlidePartNumber(zip) {
  const numbers = Object.keys(zip.files)
    .map((name) => getSlideNumber(name))
    .filter((number) => number > 0);

  return Math.max(0, ...numbers) + 1;
}

function getSlideNumber(name) {
  return Number(String(name ?? "").match(/slide(\d+)\.xml$/i)?.[1] ?? 0);
}

function getNextRelationshipId(relationships) {
  const numbers = relationships
    .map((relationship) => Number(String(relationship.id).match(/^rId(\d+)$/i)?.[1]))
    .filter(Number.isFinite);

  return `rId${Math.max(0, ...numbers) + 1}`;
}

function getNextPptxSlideId(slideIds) {
  const numbers = slideIds.map((slideId) => Number(slideId.id)).filter(Number.isFinite);

  return Math.max(255, ...numbers) + 1;
}

function createOfficeRelationshipXml({ id, type, target }) {
  return `<Relationship Id="${escapeXmlAttribute(id)}" Type="${escapeXmlAttribute(type)}" Target="${escapeXmlAttribute(target)}"/>`;
}

function insertOfficeRelationship(relsXml, relationshipXml) {
  if (/<\/Relationships>/i.test(relsXml)) {
    return relsXml.replace(/<\/Relationships>/i, `${relationshipXml}</Relationships>`);
  }

  return relsXml + relationshipXml;
}

function insertPptxSlideId(presentationXml, slideIdXml, insertIndex) {
  const listMatch = presentationXml.match(/<p:sldIdLst\b[\s\S]*?<\/p:sldIdLst>/);

  if (!listMatch) return presentationXml;

  const slideIds = [];
  let match;
  const pattern = /<p:sldId\b[^>]*\/>/g;

  while ((match = pattern.exec(listMatch[0]))) {
    slideIds.push(match[0]);
  }

  slideIds.splice(Math.max(0, Math.min(insertIndex, slideIds.length)), 0, slideIdXml);

  const nextList = listMatch[0].replace(/(<p:sldIdLst\b[^>]*>)[\s\S]*?(<\/p:sldIdLst>)/, `$1${slideIds.join("")}$2`);

  return presentationXml.replace(listMatch[0], nextList);
}

function replacePptxSlideIdList(presentationXml, slideIdXmlList) {
  return presentationXml.replace(/(<p:sldIdLst\b[^>]*>)[\s\S]*?(<\/p:sldIdLst>)/, `$1${slideIdXmlList.join("")}$2`);
}

function upsertContentTypeOverride(contentTypesXml, partName, contentType) {
  const normalizedPartName = partName.startsWith("/") ? partName : `/${partName}`;

  if (contentTypesXml.includes(`PartName="${normalizedPartName}"`)) return contentTypesXml;

  const overrideXml = `<Override PartName="${escapeXmlAttribute(normalizedPartName)}" ContentType="${escapeXmlAttribute(contentType)}"/>`;

  return contentTypesXml.replace(/<\/Types>/i, `${overrideXml}</Types>`);
}

function removePptxNotesRelationships(slideRelsXml) {
  return slideRelsXml.replace(/<Relationship\b[^>]*\/>/g, (relationshipXml) =>
    /\/notesSlide$/i.test(getXmlAttribute(relationshipXml, "Type")) ? "" : relationshipXml,
  );
}

function createPptxSlideActionDiff(filePath, title, lines) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} @@`,
    ...lines,
  ].join("\n");
}

async function createPptxBinaryProposal(store, loaded, { instruction, diff, metadata }) {
  const buffer = await loaded.zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return createEditProposal(store, {
    action: "binary_edit",
    path: loaded.absolutePath,
    fileName: path.basename(loaded.absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: loaded.originalStat.size,
      mtimeMs: loaded.originalStat.mtimeMs,
    },
    instruction,
    diff,
    metadata,
  });
}

function createPptxProposalResult(absolutePath, proposal, { message }) {
  return {
    ok: true,
    message,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pptx",
        kind: "presentation",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function isPptxSlideTextPart(name) {
  return /^ppt\/slides\/slide\d+\.xml$/i.test(name) || /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name);
}

function createReplacementState(occurrence) {
  const raw = String(occurrence ?? "all").trim().toLowerCase();
  const number = Number(raw);

  if (Number.isInteger(number) && number > 0) {
    return {
      mode: "number",
      target: number,
      seen: 0,
      replaced: 0,
    };
  }

  return {
    mode: raw === "first" ? "first" : "all",
    target: raw === "first" ? 1 : 0,
    seen: 0,
    replaced: 0,
  };
}

function replaceTextInXmlContainers(xml, containerPattern, createTextPattern, searchText, replacement, state) {
  let count = 0;
  const nextXml = xml.replace(containerPattern, (containerXml) => {
    const result = replaceTextInsideXmlContainer(containerXml, createTextPattern, searchText, replacement, state);

    count += result.count;
    return result.xml;
  });

  return {
    xml: nextXml,
    count,
  };
}

function replaceTextInsideXmlContainer(containerXml, createTextPattern, searchText, replacement, state) {
  const tokens = [];
  const pattern = createTextPattern();
  let plainText = "";
  let match;

  while ((match = pattern.exec(containerXml))) {
    const text = decodeXmlText(match[2] ?? "");
    tokens.push({
      open: match[1],
      close: match[3],
      text,
      start: plainText.length,
      end: plainText.length + text.length,
    });
    plainText += text;
  }

  if (tokens.length === 0) {
    return {
      xml: containerXml,
      count: 0,
    };
  }

  const matches = collectReplacementMatches(plainText, searchText, state);

  if (matches.length === 0) {
    return {
      xml: containerXml,
      count: 0,
    };
  }

  const values = tokens.map((token) => token.text);

  for (const item of matches.slice().reverse()) {
    applyReplacementToTokenValues(tokens, values, item.start, item.end, replacement);
  }

  let tokenIndex = 0;
  const nextXml = containerXml.replace(createTextPattern(), () => {
    const token = tokens[tokenIndex];
    const value = values[tokenIndex] ?? "";

    tokenIndex += 1;

    return `${ensureXmlSpacePreserve(token.open, value)}${encodeXmlText(value)}${token.close}`;
  });

  return {
    xml: nextXml,
    count: matches.length,
  };
}

function collectReplacementMatches(text, searchText, state) {
  const matches = [];
  const target = String(searchText ?? "");
  let index = String(text ?? "").indexOf(target);

  while (target && index >= 0) {
    state.seen += 1;

    if (shouldReplaceSeenOccurrence(state)) {
      matches.push({
        start: index,
        end: index + target.length,
      });
      state.replaced += 1;
    }

    index = text.indexOf(target, index + target.length);
  }

  return matches;
}

function shouldReplaceSeenOccurrence(state) {
  if (state.mode === "all") return true;

  return state.seen === state.target;
}

function applyReplacementToTokenValues(tokens, values, start, end, replacement) {
  const startTokenIndex = findTokenIndexForStart(tokens, start);
  const endTokenIndex = findTokenIndexForEnd(tokens, end);

  if (startTokenIndex < 0 || endTokenIndex < 0) return;

  const startToken = tokens[startTokenIndex];
  const endToken = tokens[endTokenIndex];
  const startOffset = start - startToken.start;
  const endOffset = end - endToken.start;

  if (startTokenIndex === endTokenIndex) {
    values[startTokenIndex] =
      values[startTokenIndex].slice(0, startOffset) + replacement + values[startTokenIndex].slice(endOffset);
    return;
  }

  values[startTokenIndex] = values[startTokenIndex].slice(0, startOffset) + replacement;

  for (let index = startTokenIndex + 1; index < endTokenIndex; index += 1) {
    values[index] = "";
  }

  values[endTokenIndex] = values[endTokenIndex].slice(endOffset);
}

function findTokenIndexForStart(tokens, offset) {
  return tokens.findIndex((token) => offset >= token.start && offset < token.end);
}

function findTokenIndexForEnd(tokens, offset) {
  return tokens.findIndex((token) => offset > token.start && offset <= token.end);
}

function encodeXmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function ensureXmlSpacePreserve(openTag, value) {
  if (!/^\s|\s$/.test(String(value ?? "")) || /\bxml:space=/.test(openTag)) return openTag;

  return openTag.replace(/>$/, ' xml:space="preserve">');
}

function createOfficeReplaceDiff(filePath, title, searchText, replacement, count, editedParts) {
  const partLines = editedParts.slice(0, 12).map((part) => `# ${part.name}: ${part.count} 处`);
  const omitted = editedParts.length > partLines.length ? `# ... 还有 ${editedParts.length - partLines.length} 个部件未展开` : "";

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} @@`,
    `替换次数：${count}`,
    ...partLines,
    omitted,
    `- ${searchText}`,
    `+ ${replacement || "(空)"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function resolveSpreadsheetFile(target, defaultRoots) {
  const resolved = await resolveTextFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  const extension = path.extname(resolved.path).toLowerCase();

  if (extension !== ".xlsx" && extension !== ".xls") {
    return {
      ok: false,
      message: "表格工具只支持 .xlsx 或 .xls 表格文件。",
    };
  }

  return resolved;
}

async function proposeXlsxSetCell(store, filePath, { sheetName, cellAddress, value, valueType, formula }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  const extension = path.extname(absolutePath).toLowerCase();

  if (extension !== ".xlsx" && extension !== ".xls") {
    return {
      ok: false,
      message: "xlsx_set_cell 只支持 .xlsx 或 .xls 表格文件。",
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const workbook = XLSX.readFile(absolutePath, {
    cellDates: true,
    cellFormula: true,
    cellStyles: true,
  });
  const targetSheetName = sheetName || workbook.SheetNames[0];
  const worksheet = workbook.Sheets[targetSheetName];

  if (!worksheet) {
    return {
      ok: false,
      message: `没有找到工作表：${targetSheetName}。可用工作表：${workbook.SheetNames.join(", ")}`,
    };
  }

  const normalizedCell = normalizeCellAddress(cellAddress);

  if (!normalizedCell.ok) return normalizedCell;

  const oldCell = worksheet[normalizedCell.address];
  const oldDisplay = oldCell ? XLSX.utils.format_cell(oldCell) : "";
  const newCellResult = createSpreadsheetCell(value, valueType, formula);

  if (!newCellResult.ok) return newCellResult;

  worksheet[normalizedCell.address] = {
    ...(oldCell?.s ? { s: oldCell.s } : {}),
    ...(oldCell?.z ? { z: oldCell.z } : {}),
    ...newCellResult.cell,
  };
  expandWorksheetRef(worksheet, normalizedCell.address);

  const bookType = extension === ".xls" ? "xls" : "xlsx";
  const buffer = XLSX.write(workbook, {
    type: "buffer",
    bookType,
    cellStyles: true,
  });
  const newDisplay = XLSX.utils.format_cell(worksheet[normalizedCell.address]);
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `设置 ${targetSheetName}!${normalizedCell.address}`,
    diff: createXlsxCellDiff(absolutePath, targetSheetName, normalizedCell.address, oldDisplay, newDisplay),
    metadata: {
      tool: "xlsx_set_cell",
      sheetName: targetSheetName,
      cell: normalizedCell.address,
      oldValue: oldDisplay,
      newValue: newDisplay,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的单元格修改提案：${targetSheetName}!${normalizedCell.address}。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension,
        kind: "spreadsheet",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function normalizeCellAddress(cellAddress) {
  const address = String(cellAddress ?? "").trim().toUpperCase();

  if (!/^[A-Z]{1,3}[1-9]\d*$/.test(address)) {
    return {
      ok: false,
      message: `单元格地址无效：${cellAddress}`,
    };
  }

  try {
    XLSX.utils.decode_cell(address);

    return {
      ok: true,
      address,
    };
  } catch {
    return {
      ok: false,
      message: `单元格地址无效：${cellAddress}`,
    };
  }
}

function createSpreadsheetCell(value, valueType, formula) {
  if (formula !== undefined && formula !== null && String(formula).trim()) {
    return {
      ok: true,
      cell: {
        f: String(formula).trim().replace(/^=/, ""),
        t: "n",
      },
    };
  }

  const parsedResult = parseJsonToolValueSafe(value, valueType);

  if (!parsedResult.ok) return parsedResult;

  const parsed = parsedResult.value;

  if (parsed === null || parsed === undefined || parsed === "") {
    return {
      ok: true,
      cell: {
        t: "z",
        v: undefined,
      },
    };
  }

  if (typeof parsed === "number") {
    return {
      ok: true,
      cell: {
        t: "n",
        v: parsed,
      },
    };
  }

  if (typeof parsed === "boolean") {
    return {
      ok: true,
      cell: {
        t: "b",
        v: parsed,
      },
    };
  }

  if (parsed instanceof Date) {
    return {
      ok: true,
      cell: {
        t: "d",
        v: parsed,
      },
    };
  }

  return {
    ok: true,
    cell: {
      t: "s",
      v: String(parsed),
    },
  };
}

function expandWorksheetRef(worksheet, cellAddress) {
  const cell = XLSX.utils.decode_cell(cellAddress);
  const existingRange = worksheet["!ref"]
    ? XLSX.utils.decode_range(worksheet["!ref"])
    : {
        s: { r: cell.r, c: cell.c },
        e: { r: cell.r, c: cell.c },
      };

  existingRange.s.r = Math.min(existingRange.s.r, cell.r);
  existingRange.s.c = Math.min(existingRange.s.c, cell.c);
  existingRange.e.r = Math.max(existingRange.e.r, cell.r);
  existingRange.e.c = Math.max(existingRange.e.c, cell.c);
  worksheet["!ref"] = XLSX.utils.encode_range(existingRange);
}

function createXlsxCellDiff(filePath, sheetName, cellAddress, oldDisplay, newDisplay) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 修改表格单元格 ${sheetName}!${cellAddress} @@`,
    `- ${oldDisplay || "(空)"}`,
    `+ ${newDisplay || "(空)"}`,
  ].join("\n");
}

async function proposeXlsxDeleteRows(
  store,
  filePath,
  { sheetName, rows, startRow, endRow, whereColumn, equals, contains, pattern, headerRow },
) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const extension = path.extname(absolutePath).toLowerCase();
  const workbook = XLSX.readFile(absolutePath, {
    cellDates: true,
    cellFormula: true,
    raw: false,
  });
  const targetSheetName = sheetName || workbook.SheetNames[0];
  const worksheet = workbook.Sheets[targetSheetName];

  if (!worksheet) {
    return {
      ok: false,
      message: `没有找到工作表：${targetSheetName}。可用工作表：${workbook.SheetNames.join(", ")}`,
    };
  }

  const aoa = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    blankrows: true,
    defval: "",
    raw: false,
  });
  const deleteIndexes = selectRowsForDeletion(aoa, {
    rows,
    startRow,
    endRow,
    whereColumn,
    equals,
    contains,
    pattern,
    headerRow,
  });

  if (!deleteIndexes.ok) return deleteIndexes;

  if (deleteIndexes.indexes.length === 0) {
    return {
      ok: false,
      message: "没有匹配到需要删除的行。",
    };
  }

  const deleteSet = new Set(deleteIndexes.indexes);
  const nextAoa = aoa.filter((_row, index) => !deleteSet.has(index));
  const nextWorksheet = XLSX.utils.aoa_to_sheet(nextAoa);

  preserveWorksheetColumnsAndMerges(worksheet, nextWorksheet);
  workbook.Sheets[targetSheetName] = nextWorksheet;

  const buffer = XLSX.write(workbook, {
    type: "buffer",
    bookType: extension === ".xls" ? "xls" : "xlsx",
  });
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `删除 ${targetSheetName} 中 ${deleteIndexes.indexes.length} 行`,
    diff: createXlsxDeleteRowsDiff(absolutePath, targetSheetName, aoa, deleteIndexes.indexes, deleteIndexes.reason),
    metadata: {
      tool: "xlsx_delete_rows",
      sheetName: targetSheetName,
      deletedRows: deleteIndexes.indexes.map((index) => index + 1),
      reason: deleteIndexes.reason,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的删除行提案：${targetSheetName} 删除 ${deleteIndexes.indexes.length} 行。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension,
        kind: "spreadsheet",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function selectRowsForDeletion(aoa, options) {
  const explicitRows = normalizeRowNumberList(options.rows);

  if (explicitRows.length > 0 || options.startRow || options.endRow) {
    const start = Math.max(1, Number(options.startRow || explicitRows[0] || 1));
    const end = Math.max(start, Number(options.endRow || explicitRows.at(-1) || start));
    const rows = explicitRows.length > 0 ? explicitRows : rangeNumbers(start, end);
    const indexes = rows
      .map((row) => row - 1)
      .filter((index) => index >= 0 && index < aoa.length);

    return {
      ok: true,
      indexes: uniqueNumberList(indexes),
      reason: explicitRows.length > 0 ? `指定行：${rows.join(", ")}` : `行范围：${start}-${end}`,
    };
  }

  if (!options.whereColumn) {
    return {
      ok: false,
      message: "删除表格行需要提供 rows/startRow/endRow，或 whereColumn + equals/contains/pattern 条件。",
    };
  }

  const headerRowIndex = Math.max(0, clampInteger(options.headerRow, 1, 100000, 1) - 1);
  const columnIndex = resolveAoaColumnIndex(aoa, options.whereColumn, headerRowIndex);

  if (columnIndex < 0) {
    return {
      ok: false,
      message: `没有找到列：${options.whereColumn}`,
    };
  }

  const predicate = createRowDeletePredicate(options);

  if (!predicate.ok) return predicate;

  const indexes = [];

  for (let index = headerRowIndex + 1; index < aoa.length; index += 1) {
    const cellText = String(aoa[index]?.[columnIndex] ?? "");

    if (predicate.test(cellText)) {
      indexes.push(index);
    }
  }

  return {
    ok: true,
    indexes,
    reason: `列 ${options.whereColumn} ${predicate.description}`,
  };
}

function normalizeRowNumberList(value) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,\s，、;；]+/)
      : [];

  return uniqueNumberList(
    raw
      .map((item) => Number(item))
      .filter((number) => Number.isInteger(number) && number > 0),
  ).sort((first, second) => first - second);
}

function rangeNumbers(start, end) {
  const result = [];

  for (let value = start; value <= end; value += 1) {
    result.push(value);
  }

  return result;
}

function uniqueNumberList(values) {
  return Array.from(new Set(values));
}

function resolveAoaColumnIndex(aoa, column, headerRowIndex) {
  const text = String(column ?? "").trim();
  const number = Number(text);

  if (Number.isInteger(number) && number > 0) {
    return number - 1;
  }

  const headers = aoa[headerRowIndex] ?? [];
  const normalized = normalizeName(text);
  const headerIndex = headers.findIndex((header) => normalizeName(header) === normalized);

  if (headerIndex >= 0) return headerIndex;

  if (/^[A-Za-z]{1,3}$/.test(text)) {
    return XLSX.utils.decode_col(text.toUpperCase());
  }

  return -1;
}

function createRowDeletePredicate({ equals, contains, pattern }) {
  if (pattern) {
    const regex = createSafeRegex(String(pattern), "i");

    if (!regex.ok) return regex;

    return {
      ok: true,
      description: `匹配正则 /${pattern}/i`,
      test: (value) => regex.regex.test(value),
    };
  }

  if (contains !== undefined && contains !== null) {
    const needle = String(contains);

    return {
      ok: true,
      description: `包含「${needle}」`,
      test: (value) => String(value).includes(needle),
    };
  }

  if (equals !== undefined && equals !== null) {
    const expected = String(equals);

    return {
      ok: true,
      description: `等于「${expected}」`,
      test: (value) => String(value) === expected,
    };
  }

  return {
    ok: false,
    message: "条件删除行需要提供 equals、contains 或 pattern。",
  };
}

function preserveWorksheetColumnsAndMerges(sourceWorksheet, targetWorksheet) {
  if (sourceWorksheet["!cols"]) targetWorksheet["!cols"] = sourceWorksheet["!cols"];
}

function createXlsxDeleteRowsDiff(filePath, sheetName, aoa, indexes, reason) {
  const rowLines = indexes.slice(0, 24).map((index) => {
    const preview = (aoa[index] ?? []).slice(0, 12).join(" | ");

    return `- 第 ${index + 1} 行：${preview}`;
  });
  const omitted = indexes.length > rowLines.length ? `... 还有 ${indexes.length - rowLines.length} 行未在预览中展开 ...` : "";

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 删除表格行 ${sheetName} @@`,
    `原因：${reason}`,
    `删除行数：${indexes.length}`,
    ...rowLines,
    omitted,
  ]
    .filter(Boolean)
    .join("\n");
}

async function proposeXlsxSummarySheet(store, filePath, { summarySheetName, replaceExisting }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const extension = path.extname(absolutePath).toLowerCase();
  const workbook = XLSX.readFile(absolutePath, {
    cellDates: true,
    cellFormula: true,
    raw: false,
  });
  const targetSheetName = resolveSummarySheetName(workbook, summarySheetName, replaceExisting);
  const summaryAoa = buildWorkbookSummaryAoa(workbook, targetSheetName);
  const summaryWorksheet = XLSX.utils.aoa_to_sheet(summaryAoa);

  summaryWorksheet["!cols"] = [
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
  ];

  if (workbook.Sheets[targetSheetName]) {
    delete workbook.Sheets[targetSheetName];
    workbook.SheetNames = workbook.SheetNames.filter((name) => name !== targetSheetName);
  }

  XLSX.utils.book_append_sheet(workbook, summaryWorksheet, targetSheetName);

  const buffer = XLSX.write(workbook, {
    type: "buffer",
    bookType: extension === ".xls" ? "xls" : "xlsx",
  });
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `生成汇总工作表：${targetSheetName}`,
    diff: createXlsxSummarySheetDiff(absolutePath, targetSheetName, summaryAoa),
    metadata: {
      tool: "xlsx_generate_summary_sheet",
      summarySheetName: targetSheetName,
      rowCount: summaryAoa.length,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的汇总工作表提案：${targetSheetName}。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension,
        kind: "spreadsheet",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function resolveSummarySheetName(workbook, summarySheetName, replaceExisting) {
  const baseName = summarySheetName || "汇总";

  if (replaceExisting || !workbook.Sheets[baseName]) return baseName;

  let index = 2;
  let name = `${baseName}${index}`;

  while (workbook.Sheets[name]) {
    index += 1;
    name = `${baseName}${index}`;
  }

  return name;
}

function buildWorkbookSummaryAoa(workbook, summarySheetName) {
  const rows = [
    ["工作簿汇总"],
    ["生成时间", new Date().toLocaleString("zh-CN")],
    ["汇总表", summarySheetName],
    [],
    ["工作表", "数据行数", "列数", "表头预览"],
  ];

  for (const sheetName of workbook.SheetNames) {
    if (sheetName === summarySheetName) continue;

    const worksheet = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: false,
    });
    const maxColumns = aoa.reduce((max, row) => Math.max(max, row.length), 0);
    const headers = (aoa[0] ?? []).filter(Boolean).slice(0, 8).join("、");

    rows.push([sheetName, Math.max(0, aoa.length - 1), maxColumns, headers]);
  }

  rows.push([]);
  rows.push(["数值列统计"]);
  rows.push(["工作表", "列", "数量", "求和", "平均", "最小", "最大"]);

  for (const sheetName of workbook.SheetNames) {
    if (sheetName === summarySheetName) continue;

    const stats = collectSheetNumericStats(workbook.Sheets[sheetName]);

    for (const stat of stats) {
      rows.push([
        sheetName,
        stat.header,
        stat.count,
        roundStatNumber(stat.sum),
        roundStatNumber(stat.sum / stat.count),
        roundStatNumber(stat.min),
        roundStatNumber(stat.max),
      ]);
    }
  }

  return rows;
}

function collectSheetNumericStats(worksheet) {
  const aoa = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: "",
    blankrows: false,
    raw: false,
  });
  const headers = aoa[0] ?? [];
  const maxColumns = aoa.reduce((max, row) => Math.max(max, row.length), 0);
  const stats = [];

  for (let column = 0; column < maxColumns; column += 1) {
    const values = [];

    for (let row = 1; row < aoa.length; row += 1) {
      const number = parseLocalizedNumber(aoa[row]?.[column]);

      if (Number.isFinite(number)) values.push(number);
    }

    if (values.length === 0) continue;

    stats.push({
      header: headers[column] || XLSX.utils.encode_col(column),
      count: values.length,
      sum: values.reduce((total, value) => total + value, 0),
      min: Math.min(...values),
      max: Math.max(...values),
    });
  }

  return stats;
}

function parseLocalizedNumber(value) {
  if (typeof value === "number") return value;

  const text = String(value ?? "").replace(/,/g, "").trim();

  if (!text || !/^-?\d+(?:\.\d+)?$/.test(text)) return Number.NaN;

  return Number(text);
}

function roundStatNumber(value) {
  return Math.round(value * 10000) / 10000;
}

function createXlsxSummarySheetDiff(filePath, sheetName, summaryAoa) {
  const previewRows = summaryAoa.slice(0, 18).map((row) => `+ ${row.join(" | ")}`);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 生成汇总工作表 ${sheetName} @@`,
    `新增/替换工作表：${sheetName}`,
    ...previewRows,
    summaryAoa.length > previewRows.length ? `+ ... 还有 ${summaryAoa.length - previewRows.length} 行汇总内容 ...` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function readSpreadsheetWorkbook(filePath, { maxRows, maxSheets } = {}) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  try {
    const workbook = XLSX.readFile(absolutePath, {
      cellDates: true,
      cellFormula: true,
      cellStyles: true,
      raw: false,
    });
    const stats = await fs.stat(absolutePath);
    const rowLimit = clampInteger(maxRows, 1, 200, MAX_SPREADSHEET_PREVIEW_ROWS);
    const sheetLimit = clampInteger(maxSheets, 1, 100, workbook.SheetNames.length || 1);
    const sheetNames = workbook.SheetNames.slice(0, sheetLimit);
    const sheets = sheetNames.map((name) => summarizeWorksheetForRead(workbook.Sheets[name], name, rowLimit));

    return {
      ok: true,
      message: `已读取 ${path.basename(absolutePath)}：${workbook.SheetNames.length} 个工作表。`,
      data: {
        file: createSpreadsheetFileInfo(absolutePath, stats),
        sheetCount: workbook.SheetNames.length,
        sheets,
        omittedSheetCount: Math.max(0, workbook.SheetNames.length - sheets.length),
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `表格读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function summarizeWorksheetForRead(worksheet, sheetName, rowLimit) {
  const rangeInfo = getWorksheetRangeInfo(worksheet);
  const counts = countWorksheetCells(worksheet);
  const rows = XLSX.utils
    .sheet_to_json(worksheet, {
      header: 1,
      defval: "",
      blankrows: false,
      raw: false,
    })
    .slice(0, rowLimit);

  return {
    name: sheetName,
    range: rangeInfo.range,
    rowCount: rangeInfo.rowCount,
    columnCount: rangeInfo.columnCount,
    nonEmptyCellCount: counts.nonEmptyCellCount,
    formulaCount: counts.formulaCount,
    errorCellCount: counts.errorCellCount,
    previewRows: rows,
    omittedRowCount: Math.max(0, rangeInfo.rowCount - rows.length),
  };
}

function getWorksheetRangeInfo(worksheet) {
  if (!worksheet?.["!ref"]) {
    return {
      range: "",
      rowCount: 0,
      columnCount: 0,
    };
  }

  const range = XLSX.utils.decode_range(worksheet["!ref"]);

  return {
    range: worksheet["!ref"],
    rowCount: Math.max(0, range.e.r - range.s.r + 1),
    columnCount: Math.max(0, range.e.c - range.s.c + 1),
  };
}

function countWorksheetCells(worksheet) {
  let nonEmptyCellCount = 0;
  let formulaCount = 0;
  let errorCellCount = 0;

  for (const [address, cell] of Object.entries(worksheet ?? {})) {
    if (address.startsWith("!")) continue;

    nonEmptyCellCount += 1;
    if (cell?.f) formulaCount += 1;
    if (cell?.t === "e" || /^#(?:DIV\/0|N\/A|NAME|NULL|NUM|REF|VALUE)!?$/i.test(String(cell?.w ?? cell?.v ?? ""))) {
      errorCellCount += 1;
    }
  }

  return {
    nonEmptyCellCount,
    formulaCount,
    errorCellCount,
  };
}

async function proposeXlsxSetRange(store, filePath, { sheetName, startCell, range, values, valueType }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_set_range");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const target = getWorkbookWorksheet(workbook, sheetName);

  if (!target.ok) return target;

  const normalizedRange = normalizeCellRangeAddress(range || startCell);

  if (!normalizedRange.ok) return normalizedRange;

  const matrix = normalizeSpreadsheetMatrix(values);

  if (!matrix.ok) return matrix;

  const explicitRange = Boolean(range);
  const rangeHeight = normalizedRange.range.e.r - normalizedRange.range.s.r + 1;
  const rangeWidth = normalizedRange.range.e.c - normalizedRange.range.s.c + 1;

  if (explicitRange && (matrix.values.length > rangeHeight || getMatrixWidth(matrix.values) > rangeWidth)) {
    return {
      ok: false,
      message: `values 超出指定区域 ${normalizedRange.address}。`,
    };
  }

  const cellCount = matrix.values.reduce((total, row) => total + row.length, 0);

  if (cellCount > MAX_SPREADSHEET_EDIT_CELLS) {
    return {
      ok: false,
      message: `一次最多批量修改 ${MAX_SPREADSHEET_EDIT_CELLS} 个单元格。`,
    };
  }

  const changes = [];

  for (let rowOffset = 0; rowOffset < matrix.values.length; rowOffset += 1) {
    const row = matrix.values[rowOffset] ?? [];

    for (let columnOffset = 0; columnOffset < row.length; columnOffset += 1) {
      const address = XLSX.utils.encode_cell({
        r: normalizedRange.range.s.r + rowOffset,
        c: normalizedRange.range.s.c + columnOffset,
      });
      const oldCell = target.worksheet[address];
      const rawValue = row[columnOffset];
      const formula = typeof rawValue === "string" && rawValue.trim().startsWith("=") ? rawValue.trim() : undefined;
      const cellResult = createSpreadsheetCell(formula ? undefined : rawValue, valueType, formula);

      if (!cellResult.ok) return cellResult;

      target.worksheet[address] = {
        ...(oldCell?.s ? { s: oldCell.s } : {}),
        ...(oldCell?.z ? { z: oldCell.z } : {}),
        ...cellResult.cell,
      };
      changes.push({
        address,
        oldDisplay: oldCell ? XLSX.utils.format_cell(oldCell) : "",
        newDisplay: XLSX.utils.format_cell(target.worksheet[address]),
      });
      expandWorksheetRef(target.worksheet, address);
    }
  }

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_set_range",
    instruction: `批量设置 ${target.name}!${normalizedRange.address}`,
    diff: createXlsxRangeDiff(absolutePath, target.name, "批量修改表格区域", changes),
    metadata: {
      tool: "xlsx_set_range",
      sheetName: target.name,
      range: normalizedRange.address,
      changedCellCount: changes.length,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的区域修改提案：${target.name}!${normalizedRange.address}，共 ${changes.length} 个单元格。确认后才会写入文件。`,
  });
}

async function proposeXlsxAddRow(store, filePath, { sheetName, rowData, headerRow, afterRow, beforeRow }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_add_row");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const target = getWorkbookWorksheet(workbook, sheetName);

  if (!target.ok) return target;

  const aoa = worksheetToAoa(target.worksheet, { raw: false, blankrows: true });
  const headerRowIndex = Math.max(0, clampInteger(headerRow, 1, 100000, 1) - 1);
  const headers = aoa[headerRowIndex] ?? [];
  const rowResult = normalizeSpreadsheetRowData(rowData, headers);

  if (!rowResult.ok) return rowResult;

  const insertionIndex = resolveSpreadsheetInsertionIndex(aoa, { afterRow, beforeRow });

  if (!insertionIndex.ok) return insertionIndex;

  shiftWorksheetRowsDown(target.worksheet, insertionIndex.index, rowResult.values.length);

  for (let column = 0; column < rowResult.values.length; column += 1) {
    const address = XLSX.utils.encode_cell({ r: insertionIndex.index, c: column });
    const styleSource = target.worksheet[XLSX.utils.encode_cell({ r: Math.max(0, insertionIndex.index - 1), c: column })];
    const cellResult = createSpreadsheetCell(rowResult.values[column]);

    if (!cellResult.ok) return cellResult;

    target.worksheet[address] = {
      ...(styleSource?.s ? { s: styleSource.s } : {}),
      ...(styleSource?.z ? { z: styleSource.z } : {}),
      ...cellResult.cell,
    };
    expandWorksheetRef(target.worksheet, address);
  }

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_add_row",
    instruction: `新增 ${target.name} 第 ${insertionIndex.index + 1} 行`,
    diff: createXlsxAddRowDiff(absolutePath, target.name, insertionIndex.index + 1, rowResult.values),
    metadata: {
      tool: "xlsx_add_row",
      sheetName: target.name,
      rowNumber: insertionIndex.index + 1,
      valueCount: rowResult.values.length,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的新增行提案：${target.name} 第 ${insertionIndex.index + 1} 行。确认后才会写入文件。`,
  });
}

async function filterSpreadsheetRows(filePath, { sheetName, whereColumn, equals, contains, pattern, headerRow, limit }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  const workbook = XLSX.readFile(absolutePath, {
    cellDates: true,
    cellFormula: true,
    raw: false,
  });
  const target = getWorkbookWorksheet(workbook, sheetName);

  if (!target.ok) return target;

  const aoa = worksheetToAoa(target.worksheet, { raw: false, blankrows: false });
  const selected = selectAoaRows(aoa, {
    whereColumn,
    equals,
    contains,
    pattern,
    headerRow,
  });

  if (!selected.ok) return selected;

  const maxRows = clampInteger(limit, 1, 200, 30);
  const headerRowIndex = Math.max(0, clampInteger(headerRow, 1, 100000, 1) - 1);
  const headers = aoa[headerRowIndex] ?? [];
  const rows = selected.indexes.slice(0, maxRows).map((index) => ({
    rowNumber: index + 1,
    values: aoa[index] ?? [],
    object: createRowObject(headers, aoa[index] ?? []),
  }));

  return {
    ok: true,
    message: `已在 ${target.name} 中筛选到 ${selected.indexes.length} 行，返回 ${rows.length} 行预览。`,
    data: {
      file: createSpreadsheetFileInfo(absolutePath),
      sheetName: target.name,
      reason: selected.reason,
      totalMatches: selected.indexes.length,
      rows,
      omittedRowCount: Math.max(0, selected.indexes.length - rows.length),
    },
  };
}

async function proposeXlsxUpdateFormula(store, filePath, { sheetName, range, formula }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_update_formula");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const target = getWorkbookWorksheet(workbook, sheetName);

  if (!target.ok) return target;

  const normalizedRange = normalizeCellRangeAddress(range);

  if (!normalizedRange.ok) return normalizedRange;

  const formulaText = String(formula ?? "").trim().replace(/^=/, "");

  if (!formulaText) {
    return {
      ok: false,
      message: "公式不能为空。",
    };
  }

  const addresses = listRangeAddresses(normalizedRange.range);

  if (addresses.length > MAX_SPREADSHEET_EDIT_CELLS) {
    return {
      ok: false,
      message: `一次最多修改 ${MAX_SPREADSHEET_EDIT_CELLS} 个公式单元格。`,
    };
  }

  const changes = [];

  for (const address of addresses) {
    const oldCell = target.worksheet[address];
    target.worksheet[address] = {
      ...(oldCell?.s ? { s: oldCell.s } : {}),
      ...(oldCell?.z ? { z: oldCell.z } : {}),
      f: formulaText,
      t: "n",
    };
    expandWorksheetRef(target.worksheet, address);
    changes.push({
      address,
      oldDisplay: oldCell?.f ? `=${oldCell.f}` : oldCell ? XLSX.utils.format_cell(oldCell) : "",
      newDisplay: `=${formulaText}`,
    });
  }

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_update_formula",
    instruction: `修改 ${target.name}!${normalizedRange.address} 公式`,
    diff: createXlsxRangeDiff(absolutePath, target.name, "修改表格公式", changes),
    metadata: {
      tool: "xlsx_update_formula",
      sheetName: target.name,
      range: normalizedRange.address,
      formula: `=${formulaText}`,
      changedCellCount: changes.length,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的公式修改提案：${target.name}!${normalizedRange.address}。确认后才会写入文件。`,
  });
}

async function proposeXlsxCreateSheet(store, filePath, { sheetName, values, replaceExisting }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_create_sheet");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const nameResult = validateSpreadsheetSheetName(sheetName);

  if (!nameResult.ok) return nameResult;

  if (workbook.Sheets[nameResult.name] && !replaceExisting) {
    return {
      ok: false,
      message: `工作表已存在：${nameResult.name}。如需覆盖请传 replaceExisting: true。`,
    };
  }

  const matrix = values === undefined ? { ok: true, values: [] } : normalizeSpreadsheetMatrix(values);

  if (!matrix.ok) return matrix;

  if (workbook.Sheets[nameResult.name]) {
    delete workbook.Sheets[nameResult.name];
    workbook.SheetNames = workbook.SheetNames.filter((name) => name !== nameResult.name);
  }

  const worksheet = XLSX.utils.aoa_to_sheet(matrix.values);
  XLSX.utils.book_append_sheet(workbook, worksheet, nameResult.name);

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_create_sheet",
    instruction: `${replaceExisting ? "替换" : "创建"}工作表 ${nameResult.name}`,
    diff: createXlsxCreateSheetDiff(absolutePath, nameResult.name, matrix.values, replaceExisting),
    metadata: {
      tool: "xlsx_create_sheet",
      sheetName: nameResult.name,
      replaceExisting: Boolean(replaceExisting),
      rowCount: matrix.values.length,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的${replaceExisting ? "替换" : "创建"}工作表提案：${nameResult.name}。确认后才会写入文件。`,
  });
}

async function proposeXlsxRenameSheet(store, filePath, { oldSheetName, newSheetName }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_rename_sheet");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const target = getWorkbookWorksheet(workbook, oldSheetName);

  if (!target.ok) return target;

  const nameResult = validateSpreadsheetSheetName(newSheetName);

  if (!nameResult.ok) return nameResult;

  if (workbook.Sheets[nameResult.name]) {
    return {
      ok: false,
      message: `工作表已存在：${nameResult.name}`,
    };
  }

  workbook.Sheets[nameResult.name] = workbook.Sheets[target.name];
  delete workbook.Sheets[target.name];
  workbook.SheetNames = workbook.SheetNames.map((name) => (name === target.name ? nameResult.name : name));

  if (Array.isArray(workbook.Workbook?.Sheets)) {
    for (const sheet of workbook.Workbook.Sheets) {
      if (sheet.name === target.name) sheet.name = nameResult.name;
    }
  }

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_rename_sheet",
    instruction: `重命名工作表 ${target.name} -> ${nameResult.name}`,
    diff: [
      `--- ${absolutePath}`,
      `+++ ${absolutePath}`,
      "@@ 重命名工作表 @@",
      `- ${target.name}`,
      `+ ${nameResult.name}`,
    ].join("\n"),
    metadata: {
      tool: "xlsx_rename_sheet",
      oldSheetName: target.name,
      newSheetName: nameResult.name,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的工作表重命名提案：${target.name} -> ${nameResult.name}。确认后才会写入文件。`,
  });
}

async function proposeXlsxStyleCells(store, filePath, { sheetName, range, style, ...styleArgs }) {
  const loaded = await loadSpreadsheetForEdit(filePath, "xlsx_style_cells");

  if (!loaded.ok) return loaded;

  const { absolutePath, extension, originalStat, workbook } = loaded;
  const target = getWorkbookWorksheet(workbook, sheetName);

  if (!target.ok) return target;

  const normalizedRange = normalizeCellRangeAddress(range);

  if (!normalizedRange.ok) return normalizedRange;

  const styleResult = normalizeSpreadsheetStyle({ ...(isPlainObject(style) ? style : {}), ...styleArgs });

  if (!styleResult.ok) return styleResult;

  const addresses = listRangeAddresses(normalizedRange.range);

  if (addresses.length > MAX_SPREADSHEET_EDIT_CELLS) {
    return {
      ok: false,
      message: `一次最多设置 ${MAX_SPREADSHEET_EDIT_CELLS} 个单元格样式。`,
    };
  }

  for (const address of addresses) {
    const oldCell = target.worksheet[address] ?? { t: "z" };

    target.worksheet[address] = {
      ...oldCell,
      s: mergeSpreadsheetStyle(oldCell.s, styleResult.style),
    };
    expandWorksheetRef(target.worksheet, address);
  }

  const proposal = createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, {
    tool: "xlsx_style_cells",
    instruction: `设置 ${target.name}!${normalizedRange.address} 样式`,
    diff: createXlsxStyleDiff(absolutePath, target.name, normalizedRange.address, styleResult.description, addresses.length),
    metadata: {
      tool: "xlsx_style_cells",
      sheetName: target.name,
      range: normalizedRange.address,
      cellCount: addresses.length,
      style: styleResult.description,
    },
  });

  return createSpreadsheetProposalResult(absolutePath, extension, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的样式修改提案：${target.name}!${normalizedRange.address}。确认后才会写入文件。`,
  });
}

async function validateSpreadsheetWorkbook(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  try {
    const workbook = XLSX.readFile(absolutePath, {
      cellDates: true,
      cellFormula: true,
      cellStyles: true,
      raw: false,
    });
    const stats = await fs.stat(absolutePath);
    const sheets = workbook.SheetNames.map((name) => {
      const worksheet = workbook.Sheets[name];
      const rangeInfo = getWorksheetRangeInfo(worksheet);
      const counts = countWorksheetCells(worksheet);
      const warnings = [];

      if (!rangeInfo.range) warnings.push("空工作表");
      if (counts.errorCellCount > 0) warnings.push(`${counts.errorCellCount} 个错误单元格`);

      return {
        name,
        ...rangeInfo,
        ...counts,
        warnings,
      };
    });
    const warnings = [];

    if (workbook.SheetNames.length === 0) warnings.push("工作簿没有工作表");
    for (const sheet of sheets) {
      if (sheet.warnings.length > 0) warnings.push(`${sheet.name}: ${sheet.warnings.join("、")}`);
    }

    return {
      ok: true,
      message:
        warnings.length > 0
          ? `表格可打开，但发现 ${warnings.length} 条提示：${warnings.slice(0, 5).join("；")}`
          : `表格可打开：${path.basename(absolutePath)}，共 ${workbook.SheetNames.length} 个工作表。`,
      data: {
        valid: true,
        file: createSpreadsheetFileInfo(absolutePath, stats),
        sheetCount: workbook.SheetNames.length,
        sheets,
        warnings,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `表格校验失败：${error instanceof Error ? error.message : String(error)}`,
      data: {
        valid: false,
      },
    };
  }
}

async function resolveCsvFile(target, defaultRoots) {
  const explicitPath = resolveInputPath(target);

  if (explicitPath && (await isFile(explicitPath))) {
    if (path.extname(explicitPath).toLowerCase() !== ".csv") {
      return {
        ok: false,
        message: "csv_edit_rows 只支持 .csv 文件。",
      };
    }

    return { ok: true, path: explicitPath };
  }

  const roots = resolveSearchRoots("", defaultRoots);
  const exactMatch = await findFileByExactName(roots, target, [".csv"]);

  if (exactMatch) {
    return {
      ok: true,
      path: exactMatch,
      data: { matchType: "exactName" },
    };
  }

  const result = await searchFiles({
    query: target,
    roots,
    extensions: [".csv"],
    limit: 5,
  });

  if (result.files.length === 0) {
    return {
      ok: false,
      message: `没有找到这个 CSV 文件：${target}`,
      data: result,
    };
  }

  return {
    ok: true,
    path: result.files[0].path,
    data: { candidates: result.files },
  };
}

async function proposeCsvEditRows(store, filePath, options) {
  const original = await readCsvEditableFile(filePath);

  if (!original.ok) return original;

  const parsed = parseCsvContent(original.content);

  if (!parsed.ok) return parsed;

  if (parsed.rows.length > MAX_CSV_EDIT_ROWS) {
    return {
      ok: false,
      message: `CSV 行数太多，当前单次编辑限制 ${MAX_CSV_EDIT_ROWS} 行。`,
    };
  }

  const headerRowIndex = Math.max(0, clampInteger(options.headerRow, 1, 100000, 1) - 1);
  const headers = parsed.rows[headerRowIndex] ?? [];
  const selected =
    options.updates !== undefined || options.deleteRows
      ? selectAoaRows(parsed.rows, {
          rows: options.rows,
          startRow: options.startRow,
          endRow: options.endRow,
          whereColumn: options.whereColumn,
          equals: options.equals,
          contains: options.contains,
          pattern: options.pattern,
          headerRow: options.headerRow,
        })
      : { ok: true, indexes: [], reason: "未筛选行" };

  if (!selected.ok) return selected;

  const nextRows = parsed.rows.map((row) => [...row]);
  const changeLines = [];

  if (options.updates !== undefined) {
    const updates = normalizeCsvUpdates(options.updates);

    if (!updates.ok) return updates;

    if (selected.indexes.length === 0) {
      return {
        ok: false,
        message: "没有匹配到需要更新的 CSV 行。",
      };
    }

    for (const rowIndex of selected.indexes) {
      for (const [columnName, value] of Object.entries(updates.values)) {
        const columnIndex = resolveAoaColumnIndex(nextRows, columnName, headerRowIndex);

        if (columnIndex < 0) {
          return {
            ok: false,
            message: `没有找到 CSV 列：${columnName}`,
          };
        }

        nextRows[rowIndex][columnIndex] = String(value ?? "");
      }

      changeLines.push(`~ 第 ${rowIndex + 1} 行：${JSON.stringify(updates.values)}`);
    }
  }

  if (options.deleteRows) {
    if (selected.indexes.length === 0) {
      return {
        ok: false,
        message: "没有匹配到需要删除的 CSV 行。",
      };
    }

    const deleteSet = new Set(selected.indexes);
    const kept = nextRows.filter((_row, index) => !deleteSet.has(index));
    nextRows.length = 0;
    nextRows.push(...kept);
    changeLines.push(...selected.indexes.slice(0, 20).map((index) => `- 第 ${index + 1} 行`));
  }

  if (options.addRows !== undefined && options.addRows !== null && options.addRows !== "") {
    const rowsToAdd = normalizeCsvRowsToAdd(options.addRows, headers);

    if (!rowsToAdd.ok) return rowsToAdd;

    for (const row of rowsToAdd.rows) {
      nextRows.push(row.map((value) => String(value ?? "")));
      changeLines.push(`+ ${row.join(" | ")}`);
    }
  }

  const nextContent = serializeCsvRows(nextRows, parsed.delimiter, parsed.finalNewline);
  const addedRowCount =
    options.addRows !== undefined && options.addRows !== null && options.addRows !== ""
      ? normalizeCsvRowsToAdd(options.addRows, headers).rows?.length ?? 0
      : 0;
  const proposalResult = createTextEditProposal(store, original, nextContent, {
    instruction: `编辑 CSV 行：${selected.reason}`,
    metadata: {
      tool: "csv_edit_rows",
      updatedRowCount: options.updates !== undefined ? selected.indexes.length : 0,
      deletedRowCount: options.deleteRows ? selected.indexes.length : 0,
      addedRowCount,
    },
  });

  if (!proposalResult.ok) return proposalResult;

  proposalResult.proposal.diff = createCsvEditDiff(original.file.path, changeLines);

  return {
    ok: true,
    message: `已生成 ${original.file.name} 的 CSV 编辑提案。确认后才会写入文件。`,
    data: {
      file: original.file,
      proposal: toPublicProposal(proposalResult.proposal),
    },
  };
}

async function loadSpreadsheetForEdit(filePath, toolName) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到表格文件：${filePath}`,
    };
  }

  const extension = path.extname(absolutePath).toLowerCase();

  if (extension !== ".xlsx" && extension !== ".xls") {
    return {
      ok: false,
      message: `${toolName} 只支持 .xlsx 或 .xls 表格文件。`,
    };
  }

  const originalStat = await fs.stat(absolutePath);

  try {
    return {
      ok: true,
      absolutePath,
      extension,
      originalStat,
      workbook: XLSX.readFile(absolutePath, {
        cellDates: true,
        cellFormula: true,
        cellStyles: true,
        raw: false,
      }),
    };
  } catch (error) {
    return {
      ok: false,
      message: `表格读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function getWorkbookWorksheet(workbook, sheetName) {
  const targetSheetName = sheetName || workbook.SheetNames[0];
  const worksheet = workbook.Sheets[targetSheetName];

  if (!worksheet) {
    return {
      ok: false,
      message: `没有找到工作表：${targetSheetName || "(空)"}。可用工作表：${workbook.SheetNames.join(", ")}`,
    };
  }

  return {
    ok: true,
    name: targetSheetName,
    worksheet,
  };
}

function worksheetToAoa(worksheet, { raw = false, blankrows = true } = {}) {
  return XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    blankrows,
    defval: "",
    raw,
  });
}

function createSpreadsheetBinaryProposal(store, absolutePath, workbook, extension, originalStat, { instruction, diff, metadata }) {
  return createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: XLSX.write(workbook, {
      type: "buffer",
      bookType: extension === ".xls" ? "xls" : "xlsx",
      cellStyles: true,
    }),
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction,
    diff,
    metadata,
  });
}

function createSpreadsheetProposalResult(absolutePath, extension, proposal, { message }) {
  return {
    ok: true,
    message,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension,
        kind: "spreadsheet",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function createSpreadsheetFileInfo(filePath, stats) {
  return {
    name: path.basename(filePath),
    path: filePath,
    extension: path.extname(filePath).toLowerCase(),
    size: stats?.size ?? 0,
    modifiedAt: stats?.mtime ? stats.mtime.toISOString() : "",
    kind: "spreadsheet",
  };
}

function normalizeCellRangeAddress(address) {
  const text = String(address ?? "").trim().toUpperCase();

  if (!text) {
    return {
      ok: false,
      message: "单元格或区域地址不能为空。",
    };
  }

  if (/^[A-Z]{1,3}[1-9]\d*$/.test(text)) {
    const cell = XLSX.utils.decode_cell(text);

    return {
      ok: true,
      address: text,
      range: {
        s: cell,
        e: cell,
      },
    };
  }

  if (/^[A-Z]{1,3}[1-9]\d*:[A-Z]{1,3}[1-9]\d*$/.test(text)) {
    try {
      return {
        ok: true,
        address: text,
        range: XLSX.utils.decode_range(text),
      };
    } catch {
      return {
        ok: false,
        message: `单元格区域无效：${address}`,
      };
    }
  }

  return {
    ok: false,
    message: `单元格或区域地址无效：${address}`,
  };
}

function listRangeAddresses(range) {
  const addresses = [];

  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      addresses.push(XLSX.utils.encode_cell({ r: row, c: column }));
    }
  }

  return addresses;
}

function normalizeSpreadsheetMatrix(values) {
  const parsed = parseSpreadsheetToolValue(values);

  if (!parsed.ok) return parsed;

  const raw = parsed.value;

  if (!Array.isArray(raw)) {
    return {
      ok: false,
      message: "values 必须是数组或二维数组。",
    };
  }

  const matrix = raw.every((item) => Array.isArray(item)) ? raw : [raw];

  return {
    ok: true,
    values: matrix.map((row) => row.map((value) => value)),
  };
}

function parseSpreadsheetToolValue(value) {
  if (typeof value !== "string") {
    return {
      ok: true,
      value,
    };
  }

  const text = value.trim();

  if (!text) {
    return {
      ok: false,
      message: "表格值不能为空。",
    };
  }

  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      return {
        ok: true,
        value: JSON.parse(text),
      };
    } catch (error) {
      return {
        ok: false,
        message: `表格值 JSON 解析失败：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  const parsedRows = parseCsvRows(text, detectCsvDelimiter(text));

  if (!parsedRows.ok) return parsedRows;

  return {
    ok: true,
    value: parsedRows.rows,
  };
}

function getMatrixWidth(matrix) {
  return matrix.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
}

function normalizeSpreadsheetRowData(rowData, headers) {
  const parsed = parseSpreadsheetToolValue(rowData);

  if (!parsed.ok) return parsed;

  const value = parsed.value;

  if (Array.isArray(value)) {
    if (value.every((item) => Array.isArray(item))) {
      return {
        ok: true,
        values: value[0] ?? [],
      };
    }

    return {
      ok: true,
      values: value,
    };
  }

  if (isPlainObject(value)) {
    const headerValues = headers.map((header) => String(header ?? ""));
    const mapped = headerValues.length > 0 ? headerValues.map((header) => value[header] ?? "") : Object.values(value);

    return {
      ok: true,
      values: mapped,
    };
  }

  return {
    ok: true,
    values: [value],
  };
}

function resolveSpreadsheetInsertionIndex(aoa, { afterRow, beforeRow }) {
  if (beforeRow !== undefined && beforeRow !== null && beforeRow !== "") {
    const row = Number(beforeRow);

    if (!Number.isInteger(row) || row < 1) {
      return {
        ok: false,
        message: `beforeRow 无效：${beforeRow}`,
      };
    }

    return {
      ok: true,
      index: Math.max(0, Math.min(row - 1, aoa.length)),
    };
  }

  if (afterRow !== undefined && afterRow !== null && afterRow !== "") {
    const row = Number(afterRow);

    if (!Number.isInteger(row) || row < 0) {
      return {
        ok: false,
        message: `afterRow 无效：${afterRow}`,
      };
    }

    return {
      ok: true,
      index: Math.max(0, Math.min(row, aoa.length)),
    };
  }

  return {
    ok: true,
    index: aoa.length,
  };
}

function shiftWorksheetRowsDown(worksheet, startRowIndex, columnCount) {
  const existingRange = worksheet["!ref"] ? XLSX.utils.decode_range(worksheet["!ref"]) : null;

  if (!existingRange) return;

  const maxColumn = Math.max(existingRange.e.c, columnCount - 1);

  for (let row = existingRange.e.r; row >= startRowIndex; row -= 1) {
    for (let column = maxColumn; column >= existingRange.s.c; column -= 1) {
      const from = XLSX.utils.encode_cell({ r: row, c: column });
      const to = XLSX.utils.encode_cell({ r: row + 1, c: column });

      if (worksheet[from]) {
        worksheet[to] = worksheet[from];
        delete worksheet[from];
      } else {
        delete worksheet[to];
      }
    }
  }

  if (Array.isArray(worksheet["!merges"])) {
    worksheet["!merges"] = worksheet["!merges"].map((merge) => {
      const next = {
        s: { ...merge.s },
        e: { ...merge.e },
      };

      if (next.s.r >= startRowIndex) next.s.r += 1;
      if (next.e.r >= startRowIndex) next.e.r += 1;

      return next;
    });
  }

  existingRange.e.r += 1;
  existingRange.e.c = Math.max(existingRange.e.c, columnCount - 1);
  worksheet["!ref"] = XLSX.utils.encode_range(existingRange);
}

function selectAoaRows(aoa, options) {
  const explicitRows = normalizeRowNumberList(options.rows);

  if (explicitRows.length > 0 || options.startRow || options.endRow) {
    const start = Math.max(1, Number(options.startRow || explicitRows[0] || 1));
    const end = Math.max(start, Number(options.endRow || explicitRows.at(-1) || start));
    const rows = explicitRows.length > 0 ? explicitRows : rangeNumbers(start, end);
    const indexes = rows
      .map((row) => row - 1)
      .filter((index) => index >= 0 && index < aoa.length);

    return {
      ok: true,
      indexes: uniqueNumberList(indexes),
      reason: explicitRows.length > 0 ? `指定行：${rows.join(", ")}` : `行范围：${start}-${end}`,
    };
  }

  if (!options.whereColumn) {
    return {
      ok: false,
      message: "筛选或编辑行需要提供 rows/startRow/endRow，或 whereColumn + equals/contains/pattern 条件。",
    };
  }

  const headerRowIndex = Math.max(0, clampInteger(options.headerRow, 1, 100000, 1) - 1);
  const columnIndex = resolveAoaColumnIndex(aoa, options.whereColumn, headerRowIndex);

  if (columnIndex < 0) {
    return {
      ok: false,
      message: `没有找到列：${options.whereColumn}`,
    };
  }

  const predicate = createRowDeletePredicate(options);

  if (!predicate.ok) return predicate;

  const indexes = [];

  for (let index = headerRowIndex + 1; index < aoa.length; index += 1) {
    const cellText = String(aoa[index]?.[columnIndex] ?? "");

    if (predicate.test(cellText)) indexes.push(index);
  }

  return {
    ok: true,
    indexes,
    reason: `列 ${options.whereColumn} ${predicate.description}`,
  };
}

function createRowObject(headers, values) {
  const result = {};

  headers.forEach((header, index) => {
    const key = String(header ?? "").trim() || XLSX.utils.encode_col(index);
    result[key] = values[index] ?? "";
  });

  return result;
}

function validateSpreadsheetSheetName(sheetName) {
  const name = String(sheetName ?? "").trim();

  if (!name) {
    return {
      ok: false,
      message: "工作表名称不能为空。",
    };
  }

  if (name.length > 31) {
    return {
      ok: false,
      message: "Excel 工作表名称最多 31 个字符。",
    };
  }

  if (/[\\/?*[\]:]/.test(name)) {
    return {
      ok: false,
      message: "Excel 工作表名称不能包含这些字符：\\ / ? * [ ] :",
    };
  }

  return {
    ok: true,
    name,
  };
}

function normalizeSpreadsheetStyle(args) {
  const style = {};
  const descriptions = [];

  if (args.bold !== undefined) {
    style.font = {
      ...(style.font ?? {}),
      bold: Boolean(args.bold),
    };
    descriptions.push(`粗体=${Boolean(args.bold)}`);
  }

  if (args.italic !== undefined) {
    style.font = {
      ...(style.font ?? {}),
      italic: Boolean(args.italic),
    };
    descriptions.push(`斜体=${Boolean(args.italic)}`);
  }

  if (args.underline !== undefined) {
    style.font = {
      ...(style.font ?? {}),
      underline: Boolean(args.underline),
    };
    descriptions.push(`下划线=${Boolean(args.underline)}`);
  }

  const fontColor = normalizeSpreadsheetColor(args.fontColor);

  if (fontColor) {
    style.font = {
      ...(style.font ?? {}),
      color: { rgb: fontColor },
    };
    descriptions.push(`字体色=#${fontColor}`);
  }

  const fillColor = normalizeSpreadsheetColor(args.fillColor);

  if (fillColor) {
    style.fill = {
      patternType: "solid",
      fgColor: { rgb: fillColor },
    };
    descriptions.push(`填充色=#${fillColor}`);
  }

  if (args.numberFormat) {
    style.numFmt = String(args.numberFormat);
    descriptions.push(`数字格式=${args.numberFormat}`);
  }

  if (args.horizontal || args.vertical) {
    style.alignment = {};
    if (args.horizontal) style.alignment.horizontal = String(args.horizontal);
    if (args.vertical) style.alignment.vertical = String(args.vertical);
    descriptions.push(`对齐=${[args.horizontal, args.vertical].filter(Boolean).join("/")}`);
  }

  if (descriptions.length === 0) {
    return {
      ok: false,
      message: "没有拿到要设置的样式，例如 bold、fontColor、fillColor、numberFormat。",
    };
  }

  return {
    ok: true,
    style,
    description: descriptions.join("，"),
  };
}

function normalizeSpreadsheetColor(value) {
  const colorMap = {
    red: "FF0000",
    红色: "FF0000",
    blue: "0000FF",
    蓝色: "0000FF",
    green: "008000",
    绿色: "008000",
    yellow: "FFFF00",
    黄色: "FFFF00",
    black: "000000",
    黑色: "000000",
    white: "FFFFFF",
    白色: "FFFFFF",
  };
  const text = String(value ?? "").trim();

  if (!text) return "";

  if (colorMap[text]) return colorMap[text];

  const hex = text.replace(/^#/, "").toUpperCase();

  if (/^[0-9A-F]{6}$/.test(hex)) return hex;
  if (/^[0-9A-F]{8}$/.test(hex)) return hex;

  return "";
}

function mergeSpreadsheetStyle(oldStyle, nextStyle) {
  return {
    ...(oldStyle ?? {}),
    ...nextStyle,
    font: {
      ...(oldStyle?.font ?? {}),
      ...(nextStyle.font ?? {}),
    },
    fill: nextStyle.fill ? { ...(oldStyle?.fill ?? {}), ...nextStyle.fill } : oldStyle?.fill,
    alignment: nextStyle.alignment ? { ...(oldStyle?.alignment ?? {}), ...nextStyle.alignment } : oldStyle?.alignment,
  };
}

function createXlsxRangeDiff(filePath, sheetName, title, changes) {
  const lines = changes.slice(0, 36).flatMap((change) => [
    `- ${change.address}: ${change.oldDisplay || "(空)"}`,
    `+ ${change.address}: ${change.newDisplay || "(空)"}`,
  ]);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${title} ${sheetName} @@`,
    ...lines,
    changes.length > 36 ? `... 还有 ${changes.length - 36} 个单元格未在预览中展开 ...` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function createXlsxAddRowDiff(filePath, sheetName, rowNumber, values) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 新增表格行 ${sheetName}!${rowNumber} @@`,
    `+ 第 ${rowNumber} 行：${values.join(" | ")}`,
  ].join("\n");
}

function createXlsxCreateSheetDiff(filePath, sheetName, values, replaceExisting) {
  const preview = values.slice(0, 18).map((row) => `+ ${row.join(" | ")}`);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ ${replaceExisting ? "替换" : "创建"}工作表 ${sheetName} @@`,
    `${replaceExisting ? "替换" : "新增"}工作表：${sheetName}`,
    ...preview,
    values.length > preview.length ? `+ ... 还有 ${values.length - preview.length} 行未在预览中展开 ...` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function createXlsxStyleDiff(filePath, sheetName, range, description, cellCount) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 设置表格样式 ${sheetName}!${range} @@`,
    `区域：${sheetName}!${range}`,
    `单元格数：${cellCount}`,
    `样式：${description}`,
  ].join("\n");
}

async function readCsvEditableFile(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 CSV 文件：${filePath}`,
    };
  }

  if (path.extname(absolutePath).toLowerCase() !== ".csv") {
    return {
      ok: false,
      message: "csv_edit_rows 只支持 .csv 文件。",
    };
  }

  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_EDIT_FILE_BYTES) {
    return {
      ok: false,
      message: `CSV 文件太大了，当前修改限制 ${Math.round(MAX_EDIT_FILE_BYTES / 1024)}KB：${absolutePath}`,
    };
  }

  return {
    ok: true,
    file: {
      name: path.basename(absolutePath),
      path: absolutePath,
      extension: ".csv",
      size: stats.size,
      modifiedAt: stats.mtime.toISOString(),
      kind: "csv",
    },
    content: await fs.readFile(absolutePath, "utf8"),
    stat: {
      size: stats.size,
      mtimeMs: stats.mtimeMs,
    },
  };
}

function parseCsvContent(content) {
  const text = String(content ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const delimiter = detectCsvDelimiter(text);
  const parsed = parseCsvRows(text, delimiter);

  if (!parsed.ok) return parsed;

  return {
    ok: true,
    delimiter,
    finalNewline: text.endsWith("\n"),
    rows: parsed.rows,
  };
}

function detectCsvDelimiter(text) {
  const sampleLine = String(text ?? "")
    .split(/\n/)
    .find((line) => line.trim()) ?? "";
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = -1;

  for (const candidate of candidates) {
    const count = countDelimiterOutsideQuotes(sampleLine, candidate);

    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }

  return best;
}

function countDelimiterOutsideQuotes(line, delimiter) {
  let count = 0;
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && char === delimiter) {
      count += 1;
    }
  }

  return count;
}

function parseCsvRows(content, delimiter = ",") {
  const text = String(content ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  if (!text) {
    return {
      ok: true,
      rows: [],
    };
  }

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    return {
      ok: false,
      message: "CSV 引号未闭合，无法安全编辑。",
    };
  }

  if (field || row.length > 0 || !text.endsWith("\n")) {
    row.push(field);
    rows.push(row);
  }

  return {
    ok: true,
    rows,
  };
}

function serializeCsvRows(rows, delimiter, finalNewline) {
  const text = rows.map((row) => row.map((value) => serializeCsvField(value, delimiter)).join(delimiter)).join("\n");

  return finalNewline && text ? `${text}\n` : text;
}

function serializeCsvField(value, delimiter) {
  const text = String(value ?? "");

  if (text.includes('"') || text.includes("\n") || text.includes("\r") || text.includes(delimiter)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function normalizeCsvUpdates(updates) {
  const parsed = parseSpreadsheetToolValue(updates);

  if (!parsed.ok) return parsed;

  if (!isPlainObject(parsed.value)) {
    return {
      ok: false,
      message: "CSV updates 必须是对象，例如 {\"状态\":\"完成\"}。",
    };
  }

  return {
    ok: true,
    values: parsed.value,
  };
}

function normalizeCsvRowsToAdd(addRows, headers) {
  const parsed = parseSpreadsheetToolValue(addRows);

  if (!parsed.ok) return parsed;

  const value = parsed.value;
  const rawRows = Array.isArray(value) && value.every((item) => Array.isArray(item) || isPlainObject(item)) ? value : [value];
  const rows = [];

  for (const row of rawRows) {
    const normalized = normalizeSpreadsheetRowData(row, headers);

    if (!normalized.ok) return normalized;

    rows.push(normalized.values);
  }

  return {
    ok: true,
    rows,
  };
}

function createCsvEditDiff(filePath, changeLines) {
  const lines = changeLines.slice(0, 60);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    "@@ 编辑 CSV 行 @@",
    ...lines,
    changeLines.length > lines.length ? `... 还有 ${changeLines.length - lines.length} 条变更未在预览中展开 ...` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function proposePdfAnnotation(store, filePath, { page, x, y, text, fontSize, color }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const pdfDoc = await PDFDocument.load(await fs.readFile(absolutePath));
  const pageCount = pdfDoc.getPageCount();
  const pageNumber = clampInteger(page, 1, pageCount, 1);
  const targetPage = pdfDoc.getPage(pageNumber - 1);
  const size = clampInteger(fontSize, 8, 32, 12);
  const font = await embedPdfAnnotationFont(pdfDoc);
  const { width, height } = targetPage.getSize();
  const lines = wrapPdfAnnotationText(text, font, size, Math.min(360, width - 72));
  const boxWidth = Math.min(Math.max(...lines.map((line) => font.widthOfTextAtSize(line, size))) + 20, width - 48);
  const lineHeight = size * 1.35;
  const boxHeight = Math.max(36, lines.length * lineHeight + 18);
  const left = clampNumber(Number(x), 24, Math.max(24, width - boxWidth - 24), 48);
  const top = clampNumber(Number(y), 24, Math.max(24, height - boxHeight - 24), 64);
  const bottom = height - top - boxHeight;
  const annotationColor = parsePdfRgbColor(color);

  targetPage.drawRectangle({
    x: left,
    y: bottom,
    width: boxWidth,
    height: boxHeight,
    color: rgb(1, 0.96, 0.58),
    opacity: 0.72,
    borderColor: annotationColor,
    borderWidth: 1,
  });

  lines.forEach((line, index) => {
    targetPage.drawText(line, {
      x: left + 10,
      y: bottom + boxHeight - 14 - size - index * lineHeight,
      size,
      font,
      color: annotationColor,
    });
  });

  const buffer = Buffer.from(await pdfDoc.save());
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `PDF 第 ${pageNumber} 页添加批注`,
    diff: createPdfAnnotationDiff(absolutePath, pageNumber, left, top, text),
    metadata: {
      tool: "pdf_annotate",
      page: pageNumber,
      x: left,
      y: top,
      text,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 PDF 批注提案：第 ${pageNumber} 页。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pdf",
        kind: "pdf",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

async function embedPdfAnnotationFont(pdfDoc) {
  const fontPath = findPdfAnnotationFontPath();

  if (fontPath) {
    try {
      pdfDoc.registerFontkit(fontkit);
      return pdfDoc.embedFont(await fs.readFile(fontPath));
    } catch {
      // Fall back to Helvetica if a system font cannot be embedded.
    }
  }

  return pdfDoc.embedFont(StandardFonts.Helvetica);
}

function findPdfAnnotationFontPath() {
  const candidates = [
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/Library/Fonts/Arial Unicode.ttf",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/System/Library/Fonts/Supplemental/Songti.ttc",
  ];

  return candidates.find((candidate) => fsSync.existsSync(candidate)) || "";
}

function wrapPdfAnnotationText(text, font, size, maxWidth) {
  const paragraphs = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  const lines = [];

  for (const paragraph of paragraphs) {
    const units = /[\u4e00-\u9fff]/.test(paragraph) ? Array.from(paragraph) : paragraph.split(/(\s+)/);
    let line = "";

    for (const unit of units) {
      const candidate = `${line}${unit}`;

      if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) {
        lines.push(line.trimEnd());
        line = unit.trimStart();
      } else {
        line = candidate;
      }
    }

    lines.push(line.trimEnd() || " ");
  }

  return lines.slice(0, 24);
}

function parsePdfRgbColor(value) {
  const text = String(value ?? "").trim();
  const hex = text.match(/^#?([0-9a-f]{6})$/i)?.[1];

  if (hex) {
    return rgb(
      Number.parseInt(hex.slice(0, 2), 16) / 255,
      Number.parseInt(hex.slice(2, 4), 16) / 255,
      Number.parseInt(hex.slice(4, 6), 16) / 255,
    );
  }

  return rgb(0.18, 0.2, 0.28);
}

function clampNumber(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback;

  return Math.min(max, Math.max(min, value));
}

function createPdfAnnotationDiff(filePath, page, x, y, text) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    `@@ 添加 PDF 批注 @@`,
    `页码：${page}`,
    `位置：x=${Math.round(x)}, y=${Math.round(y)}（从页面左上角计算）`,
    `+ ${String(text ?? "").replace(/\s+/g, " ").trim()}`,
  ].join("\n");
}

async function proposeImageTransform(store, target, defaultRoots, options) {
  const resolved = await resolveImageFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  const absolutePath = resolved.path;
  const stats = await fs.stat(absolutePath);

  if (stats.size > MAX_IMAGE_EDIT_BYTES) {
    return {
      ok: false,
      message: `图片太大了，当前编辑限制 ${Math.round(MAX_IMAGE_EDIT_BYTES / 1024 / 1024)}MB：${absolutePath}`,
    };
  }

  const originalMetadata = await sharp(absolutePath).metadata();
  const requestedOutputFormat = options.outputPath ? normalizeImageFormat(path.extname(options.outputPath).slice(1)) : "";
  const transform = await buildImageTransform(absolutePath, originalMetadata, {
    ...options,
    format: options.format || requestedOutputFormat,
  });

  if (!transform.ok) return transform;

  const outputPath = resolveImageOutputPath(absolutePath, options.outputPath, transform.format, defaultRoots);

  if (!outputPath.ok) return outputPath;

  const action = outputPath.path === absolutePath ? "binary_edit" : "binary_create";
  const proposal = createEditProposal(store, {
    action,
    path: outputPath.path,
    sourcePath: absolutePath,
    fileName: path.basename(outputPath.path),
    newBuffer: transform.buffer,
    originalStat:
      action === "binary_edit"
        ? {
            size: stats.size,
            mtimeMs: stats.mtimeMs,
          }
        : undefined,
    instruction: transform.instruction,
    diff: createImageTransformDiff(absolutePath, outputPath.path, originalMetadata, transform.metadata, transform.instruction),
    metadata: {
      tool: `image_${options.operation}`,
      operation: options.operation,
      sourcePath: absolutePath,
      outputPath: outputPath.path,
      original: pickImageMetadata(originalMetadata),
      result: pickImageMetadata(transform.metadata),
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的图片${transform.label}提案：${path.basename(outputPath.path)}。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(outputPath.path),
        path: outputPath.path,
        extension: path.extname(outputPath.path).toLowerCase(),
        kind: "image",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

async function readImageInfo(target, defaultRoots) {
  const resolved = await resolveImageFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  const absolutePath = resolved.path;
  const stats = await fs.stat(absolutePath);

  try {
    const metadata = await sharp(absolutePath).metadata();

    return {
      ok: true,
      message: `已读取 ${path.basename(absolutePath)}：${metadata.width || "?"}x${metadata.height || "?"}，${metadata.format || "unknown"}。`,
      data: {
        file: createFileInfo(absolutePath, stats, "image"),
        image: pickImageMetadata({
          ...metadata,
          size: stats.size,
        }),
        metadata: pickImageInfoMetadata(metadata),
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `图片读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function validateImageFile(target, defaultRoots) {
  const resolved = await resolveImageFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  const absolutePath = resolved.path;
  const stats = await fs.stat(absolutePath);
  const validation = {
    valid: false,
    warnings: [],
  };

  try {
    const metadata = await sharp(absolutePath).metadata();

    if (!metadata.width || !metadata.height) validation.warnings.push("没有读取到有效宽高");
    if (!metadata.format) validation.warnings.push("没有读取到有效格式");

    validation.valid = Boolean(metadata.width && metadata.height && metadata.format);

    return {
      ok: validation.valid,
      message: validation.valid
        ? `图片可解析：${path.basename(absolutePath)}，${metadata.width}x${metadata.height}，${metadata.format}。`
        : `图片校验未通过：${validation.warnings.join("；")}`,
      data: {
        ...validation,
        file: createFileInfo(absolutePath, stats, "image"),
        image: pickImageMetadata({
          ...metadata,
          size: stats.size,
        }),
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `图片校验失败：${error instanceof Error ? error.message : String(error)}`,
      data: {
        ...validation,
        valid: false,
      },
    };
  }
}

async function resolveImageFile(target, defaultRoots) {
  const resolved = await resolveTextFile(target, defaultRoots);

  if (!resolved.ok) return resolved;

  if (!isImageExtension(path.extname(resolved.path).toLowerCase())) {
    return {
      ok: false,
      message: "该工具只支持图片文件。",
    };
  }

  return resolved;
}

async function buildImageTransform(filePath, metadata, options) {
  const operation = options.operation;
  let pipeline = sharp(filePath);
  let format = normalizeImageFormat(options.format || metadata.format || path.extname(filePath).slice(1)) || "png";
  let instruction = "";
  let label = "";

  if (operation === "resize") {
    const width = parseOptionalPositiveInteger(options.width);
    const height = parseOptionalPositiveInteger(options.height);

    if (!width && !height) {
      return {
        ok: false,
        message: "图片缩放需要提供 width 或 height。",
      };
    }

    pipeline = pipeline.resize({
      width,
      height,
      fit: normalizeSharpFit(options.fit),
      withoutEnlargement: false,
    });
    instruction = `图片缩放：${width || "auto"} x ${height || "auto"}`;
    label = "缩放";
  } else if (operation === "crop") {
    const region = normalizeImageRegion(options, metadata);

    if (!region.ok) return region;

    pipeline = pipeline.extract(region.region);
    instruction = `图片裁剪：x=${region.region.left}, y=${region.region.top}, ${region.region.width}x${region.region.height}`;
    label = "裁剪";
  } else if (operation === "rotate") {
    const angle = normalizeImageRotationAngle(options.angle);

    if (!angle.ok) return angle;

    pipeline = pipeline.rotate(angle.angle, {
      background: normalizeSharpColor(options.background ?? "#00000000"),
    });
    instruction = `图片旋转：${angle.angle} 度`;
    label = "旋转";
  } else if (operation === "flip") {
    const flip = normalizeImageFlipOptions(options);

    if (!flip.ok) return flip;

    if (flip.horizontal) pipeline = pipeline.flop();
    if (flip.vertical) pipeline = pipeline.flip();
    instruction = `图片翻转：${flip.description}`;
    label = "翻转";
  } else if (operation === "redact") {
    const region = normalizeImageRegion(options, metadata);

    if (!region.ok) return region;

    const color = normalizeSharpColor(options.color ?? "#000000");

    pipeline = pipeline.composite([
      {
        input: {
          create: {
            width: region.region.width,
            height: region.region.height,
            channels: 4,
            background: color,
          },
        },
        left: region.region.left,
        top: region.region.top,
      },
    ]);
    instruction = `图片遮挡：x=${region.region.left}, y=${region.region.top}, ${region.region.width}x${region.region.height}`;
    label = "遮挡";
  } else if (operation === "blur_area") {
    const region = normalizeImageRegion(options, metadata);

    if (!region.ok) return region;

    const sigma = normalizeImageBlurSigma(options.sigma);
    const blurredRegion = await sharp(filePath).extract(region.region).blur(sigma).toBuffer();

    pipeline = pipeline.composite([
      {
        input: blurredRegion,
        left: region.region.left,
        top: region.region.top,
      },
    ]);
    instruction = `图片局部模糊：x=${region.region.left}, y=${region.region.top}, ${region.region.width}x${region.region.height}, sigma=${sigma}`;
    label = "局部模糊";
  } else if (operation === "watermark_text") {
    const watermark = createImageWatermarkSvg(metadata, options);

    if (!watermark.ok) return watermark;

    pipeline = pipeline.composite([
      {
        input: Buffer.from(watermark.svg),
        left: 0,
        top: 0,
      },
    ]);
    instruction = `图片文字水印：${watermark.description}`;
    label = "文字水印";
  } else if (operation === "convert") {
    format = normalizeImageFormat(options.format);

    if (!format) {
      return {
        ok: false,
        message: "目标图片格式只支持 png、jpeg、jpg、webp、avif、tiff。",
      };
    }

    instruction = `图片格式转换：${metadata.format || "unknown"} -> ${format}`;
    label = "格式转换";
  } else if (operation === "compress") {
    format = normalizeImageFormat(options.format || metadata.format || path.extname(filePath).slice(1)) || "jpeg";
    instruction = `图片压缩：${format}, quality=${clampInteger(options.quality, 1, 100, 78)}`;
    label = "压缩";
  } else if (operation === "remove_metadata") {
    format = normalizeImageFormat(options.format || metadata.format || path.extname(filePath).slice(1)) || "png";
    instruction = "移除图片元数据";
    label = "移除元数据";
  } else {
    return {
      ok: false,
      message: `未知图片操作：${operation}`,
    };
  }

  pipeline = applySharpOutputFormat(pipeline, format, options.quality);

  const buffer = await pipeline.toBuffer();
  const nextMetadata = await sharp(buffer).metadata();
  nextMetadata.size = buffer.length;

  return {
    ok: true,
    buffer,
    metadata: nextMetadata,
    format,
    instruction,
    label,
  };
}

function parseOptionalPositiveInteger(value) {
  const number = Number(value);

  if (!Number.isFinite(number) || number <= 0) return undefined;

  return Math.round(number);
}

function normalizeImageRegion(options, metadata) {
  const imageWidth = Number(metadata.width) || 0;
  const imageHeight = Number(metadata.height) || 0;
  const left = Math.max(0, Math.round(Number(options.left)));
  const top = Math.max(0, Math.round(Number(options.top)));
  const width = Math.round(Number(options.width));
  const height = Math.round(Number(options.height));

  if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return {
      ok: false,
      message: "图片区域需要提供 left/top/width/height。",
    };
  }

  if (width <= 0 || height <= 0 || left >= imageWidth || top >= imageHeight) {
    return {
      ok: false,
      message: "图片区域无效或超出图片范围。",
    };
  }

  return {
    ok: true,
    region: {
      left,
      top,
      width: Math.min(width, imageWidth - left),
      height: Math.min(height, imageHeight - top),
    },
  };
}

function normalizeSharpFit(value) {
  const fit = String(value ?? "inside").toLowerCase();

  return ["cover", "contain", "fill", "inside", "outside"].includes(fit) ? fit : "inside";
}

function normalizeSharpColor(value) {
  const text = String(value ?? "#000000").trim();

  if (/^#[0-9a-f]{6}$/i.test(text) || /^#[0-9a-f]{8}$/i.test(text)) return text;

  return "#000000";
}

function normalizeImageRotationAngle(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return {
      ok: false,
      message: "图片旋转需要提供 angle/degrees，例如 90。",
    };
  }

  return {
    ok: true,
    angle: ((number % 360) + 360) % 360,
  };
}

function normalizeImageFlipOptions(options) {
  const direction = String(options.direction ?? "").toLowerCase();
  const horizontal =
    options.horizontal === true ||
    direction === "horizontal" ||
    direction === "h" ||
    direction === "x" ||
    direction === "水平";
  const vertical =
    options.vertical === true ||
    direction === "vertical" ||
    direction === "v" ||
    direction === "y" ||
    direction === "垂直";

  if (!horizontal && !vertical) {
    return {
      ok: false,
      message: "图片翻转需要提供 direction: horizontal/vertical，或 horizontal/vertical 布尔值。",
    };
  }

  return {
    ok: true,
    horizontal,
    vertical,
    description: [horizontal ? "水平" : "", vertical ? "垂直" : ""].filter(Boolean).join("+"),
  };
}

function normalizeImageBlurSigma(value) {
  const number = Number(value);

  if (!Number.isFinite(number) || number <= 0) return 12;

  return Math.min(100, Math.max(0.3, number));
}

function createImageWatermarkSvg(metadata, options) {
  const imageWidth = Number(metadata.width) || 0;
  const imageHeight = Number(metadata.height) || 0;
  const text = String(options.text ?? "").replace(/\r\n/g, "\n").trim();

  if (!imageWidth || !imageHeight) {
    return {
      ok: false,
      message: "没有读取到有效图片尺寸，无法添加水印。",
    };
  }

  if (!text) {
    return {
      ok: false,
      message: "水印文字不能为空。",
    };
  }

  const fontSize = clampInteger(options.fontSize, 8, Math.max(24, Math.round(Math.min(imageWidth, imageHeight) / 4)), 28);
  const margin = clampInteger(options.margin, 0, Math.max(imageWidth, imageHeight), Math.max(12, Math.round(fontSize * 0.8)));
  const opacity = clampNumber(Number(options.opacity), 0.05, 1, 0.45);
  const color = normalizeSvgColor(options.color ?? "#FFFFFF");
  const position = normalizeWatermarkPosition(options.position);
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 6);
  const lineHeight = Math.round(fontSize * 1.25);
  const blockHeight = lineHeight * lines.length;
  const coordinates = getWatermarkCoordinates(position, {
    imageWidth,
    imageHeight,
    margin,
    blockHeight,
  });
  const tspans = lines
    .map((line, index) => {
      const dy = index === 0 ? 0 : lineHeight;

      return `<tspan x="${coordinates.x}" dy="${dy}">${encodeXmlText(line.slice(0, 160))}</tspan>`;
    })
    .join("");
  const shadowDy = Math.max(1, Math.round(fontSize / 18));
  const svg = [
    `<svg width="${imageWidth}" height="${imageHeight}" viewBox="0 0 ${imageWidth} ${imageHeight}" xmlns="http://www.w3.org/2000/svg">`,
    `<text x="${coordinates.x}" y="${coordinates.y + shadowDy}" text-anchor="${coordinates.anchor}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="#000000" opacity="${Math.min(0.4, opacity)}">${tspans}</text>`,
    `<text x="${coordinates.x}" y="${coordinates.y}" text-anchor="${coordinates.anchor}" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="700" fill="${color}" opacity="${opacity}">${tspans}</text>`,
    "</svg>",
  ].join("");

  return {
    ok: true,
    svg,
    description: `${position}，${fontSize}px，opacity=${opacity}`,
  };
}

function normalizeWatermarkPosition(value) {
  const text = normalizeName(value);
  const map = {
    topleft: "top-left",
    左上: "top-left",
    左上角: "top-left",
    top: "top",
    上方: "top",
    topright: "top-right",
    右上: "top-right",
    右上角: "top-right",
    left: "left",
    左侧: "left",
    center: "center",
    中间: "center",
    居中: "center",
    right: "right",
    右侧: "right",
    bottomleft: "bottom-left",
    左下: "bottom-left",
    左下角: "bottom-left",
    bottom: "bottom",
    下方: "bottom",
    bottomright: "bottom-right",
    右下: "bottom-right",
    右下角: "bottom-right",
  };

  return map[text] ?? "bottom-right";
}

function getWatermarkCoordinates(position, { imageWidth, imageHeight, margin, blockHeight }) {
  const vertical = position.includes("top")
    ? "top"
    : position.includes("bottom")
      ? "bottom"
      : position === "top" || position === "bottom"
        ? position
        : "center";
  const horizontal = position.includes("left")
    ? "left"
    : position.includes("right")
      ? "right"
      : position === "left" || position === "right"
        ? position
        : "center";
  const x = horizontal === "left" ? margin : horizontal === "right" ? imageWidth - margin : Math.round(imageWidth / 2);
  const y =
    vertical === "top"
      ? margin + blockHeight / 2
      : vertical === "bottom"
        ? imageHeight - margin - blockHeight + blockHeight / 2
        : Math.round(imageHeight / 2) - blockHeight / 2 + blockHeight / 2;

  return {
    x,
    y,
    anchor: horizontal === "left" ? "start" : horizontal === "right" ? "end" : "middle",
  };
}

function normalizeSvgColor(value) {
  const color = normalizeSharpColor(value);

  return /^#[0-9a-f]{8}$/i.test(color) ? color.slice(0, 7) : color;
}

function normalizeImageFormat(value) {
  const format = String(value ?? "").replace(/^\./, "").toLowerCase();

  if (format === "jpg") return "jpeg";
  if (["png", "jpeg", "webp", "avif", "tiff"].includes(format)) return format;

  return "";
}

function applySharpOutputFormat(pipeline, format, quality) {
  const normalizedQuality = clampInteger(quality, 1, 100, 88);

  if (format === "png") return pipeline.png({ compressionLevel: Math.round((100 - normalizedQuality) / 100 * 9) });
  if (format === "jpeg") return pipeline.jpeg({ quality: normalizedQuality });
  if (format === "webp") return pipeline.webp({ quality: normalizedQuality });
  if (format === "avif") return pipeline.avif({ quality: normalizedQuality });
  if (format === "tiff") return pipeline.tiff({ quality: normalizedQuality });

  return pipeline;
}

function resolveImageOutputPath(sourcePath, outputPath, format, defaultRoots) {
  if (outputPath) {
    const resolved = resolveOutputPath(outputPath, defaultRoots);

    if (!resolved) {
      return {
        ok: false,
        message: `无法解析图片输出路径：${outputPath}`,
      };
    }

    return {
      ok: true,
      path: ensureImageExtension(resolved, format),
    };
  }

  const sourceExtension = path.extname(sourcePath).toLowerCase();
  const targetExtension = imageExtensionForFormat(format);

  if (targetExtension && sourceExtension !== targetExtension) {
    const base = sourcePath.slice(0, sourcePath.length - sourceExtension.length);

    return {
      ok: true,
      path: `${base}.${format === "jpeg" ? "jpg" : format}`,
    };
  }

  return {
    ok: true,
    path: sourcePath,
  };
}

function ensureImageExtension(filePath, format) {
  if (path.extname(filePath)) return filePath;

  return `${filePath}${imageExtensionForFormat(format) || ".png"}`;
}

function imageExtensionForFormat(format) {
  if (format === "jpeg") return ".jpg";
  if (["png", "webp", "avif", "tiff"].includes(format)) return `.${format}`;

  return "";
}

function pickImageMetadata(metadata) {
  return {
    format: metadata.format,
    width: metadata.width,
    height: metadata.height,
    channels: metadata.channels,
    space: metadata.space,
    depth: metadata.depth,
    density: metadata.density,
    hasAlpha: metadata.hasAlpha,
    hasProfile: metadata.hasProfile,
    hasExif: Boolean(metadata.exif),
    hasIcc: Boolean(metadata.icc),
    orientation: metadata.orientation,
    size: metadata.size,
  };
}

function pickImageInfoMetadata(metadata) {
  return {
    pages: metadata.pages,
    pageHeight: metadata.pageHeight,
    loop: metadata.loop,
    delay: metadata.delay,
    compression: metadata.compression,
    resolutionUnit: metadata.resolutionUnit,
    chromaSubsampling: metadata.chromaSubsampling,
    isProgressive: metadata.isProgressive,
    paletteBitDepth: metadata.paletteBitDepth,
  };
}

function createImageTransformDiff(sourcePath, outputPath, originalMetadata, resultMetadata, instruction) {
  return [
    `--- ${sourcePath}`,
    `+++ ${outputPath}`,
    `@@ ${instruction} @@`,
    `- 格式：${originalMetadata.format || "unknown"}，尺寸：${originalMetadata.width || "?"}x${originalMetadata.height || "?"}`,
    `+ 格式：${resultMetadata.format || "unknown"}，尺寸：${resultMetadata.width || "?"}x${resultMetadata.height || "?"}`,
  ].join("\n");
}

async function proposePptxTheme(store, filePath, { fontFace, fontSize, color, bold }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PPT 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const zip = await JSZip.loadAsync(await fs.readFile(absolutePath));
  const theme = normalizePptxTheme({ fontFace, fontSize, color, bold });
  const editedParts = [];

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !isPptxSlideTextPart(entry.name)) continue;

    const xml = await entry.async("text");
    const result = applyThemeToPptxSlideXml(xml, theme);

    if (result.count <= 0) continue;

    editedParts.push({ name: entry.name, count: result.count });
    zip.file(entry.name, result.xml);
  }

  if (editedParts.length === 0) {
    return {
      ok: false,
      message: "没有在 PPT 中找到可应用主题的文字。",
    };
  }

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `PPT 主题统一：${theme.fontFace}, ${theme.fontSize}pt, ${theme.color}`,
    diff: createPptxThemeDiff(absolutePath, theme, editedParts),
    metadata: {
      tool: "pptx_apply_theme",
      theme,
      editedParts,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 PPT 主题统一提案：影响 ${editedParts.length} 个幻灯片部件。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pptx",
        kind: "presentation",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function normalizePptxTheme({ fontFace, fontSize, color, bold }) {
  const size = clampInteger(fontSize, 6, 80, 18);
  const hex = normalizeHexColor(color ?? "#1F2937");

  return {
    fontFace: fontFace || "Arial",
    fontSize: size,
    sizeValue: size * 100,
    color: hex,
    colorValue: hex.replace("#", "").toUpperCase(),
    bold: bold === true || String(bold).toLowerCase() === "true",
  };
}

function applyThemeToPptxSlideXml(xml, theme) {
  let count = 0;
  const nextXml = xml.replace(/<a:r\b[\s\S]*?<\/a:r>/g, (runXml) => {
    if (!/<a:t\b/.test(runXml)) return runXml;

    count += 1;
    return upsertPptxRunTheme(runXml, theme);
  });

  return {
    xml: nextXml,
    count,
  };
}

function upsertPptxRunTheme(runXml, theme) {
  const rPr = createPptxRunPropertyXml(theme);

  if (/<a:rPr\b[\s\S]*?<\/a:rPr>/.test(runXml)) {
    return runXml.replace(/<a:rPr\b[\s\S]*?<\/a:rPr>/, rPr);
  }

  if (/<a:rPr\b[^>]*\/>/.test(runXml)) {
    return runXml.replace(/<a:rPr\b[^>]*\/>/, rPr);
  }

  return runXml.replace(/(<a:r\b[^>]*>)/, `$1${rPr}`);
}

function createPptxRunPropertyXml(theme) {
  const boldAttr = theme.bold ? ' b="1"' : "";

  return [
    `<a:rPr lang="zh-CN" sz="${theme.sizeValue}"${boldAttr}>`,
    `<a:solidFill><a:srgbClr val="${theme.colorValue}"/></a:solidFill>`,
    `<a:latin typeface="${escapeXmlAttribute(theme.fontFace)}"/>`,
    `<a:ea typeface="${escapeXmlAttribute(theme.fontFace)}"/>`,
    `<a:cs typeface="${escapeXmlAttribute(theme.fontFace)}"/>`,
    "</a:rPr>",
  ].join("");
}

function createPptxThemeDiff(filePath, theme, editedParts) {
  const lines = editedParts.slice(0, 12).map((part) => `# ${part.name}: ${part.count} 段文字`);

  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    "@@ 统一 PPT 文字主题 @@",
    `字体：${theme.fontFace}`,
    `字号：${theme.fontSize}pt`,
    `颜色：${theme.color}`,
    `加粗：${theme.bold ? "是" : "否"}`,
    ...lines,
    editedParts.length > lines.length ? `# ... 还有 ${editedParts.length - lines.length} 个部件未展开` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function proposePdfDeletePages(store, filePath, { pages }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const sourceDoc = await PDFDocument.load(await fs.readFile(absolutePath));
  const pageCount = sourceDoc.getPageCount();
  const deletePages = uniqueNumberList(pages.filter((page) => page >= 1 && page <= pageCount)).sort((a, b) => a - b);

  if (deletePages.length === 0) {
    return {
      ok: false,
      message: `没有有效页码。该 PDF 共 ${pageCount} 页。`,
    };
  }

  if (deletePages.length >= pageCount) {
    return {
      ok: false,
      message: "不能删除 PDF 的全部页面。",
    };
  }

  const nextDoc = await PDFDocument.create();
  const keepIndexes = [];

  for (let index = 0; index < pageCount; index += 1) {
    if (!deletePages.includes(index + 1)) keepIndexes.push(index);
  }

  const copiedPages = await nextDoc.copyPages(sourceDoc, keepIndexes);
  copiedPages.forEach((page) => nextDoc.addPage(page));

  const buffer = Buffer.from(await nextDoc.save());
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `删除 PDF 页面：${deletePages.join(", ")}`,
    diff: createPdfDeletePagesDiff(absolutePath, pageCount, deletePages),
    metadata: {
      tool: "pdf_delete_pages",
      pages: deletePages,
      originalPageCount: pageCount,
      newPageCount: keepIndexes.length,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 PDF 删除页面提案：删除 ${deletePages.length} 页。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pdf",
        kind: "pdf",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function createPdfDeletePagesDiff(filePath, pageCount, deletePages) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    "@@ 删除 PDF 页面 @@",
    `原页数：${pageCount}`,
    `删除页码：${deletePages.join(", ")}`,
    `新页数：${pageCount - deletePages.length}`,
  ].join("\n");
}

async function proposePdfRedactArea(store, filePath, { page, x, y, width, height, color, replacementText }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const pdfDoc = await PDFDocument.load(await fs.readFile(absolutePath));
  const pageCount = pdfDoc.getPageCount();
  const pageNumber = clampInteger(page, 1, pageCount, 1);
  const targetPage = pdfDoc.getPage(pageNumber - 1);
  const pageSize = targetPage.getSize();
  const region = normalizePdfRegion({ x, y, width, height }, pageSize);

  if (!region.ok) return region;

  const fillColor = parsePdfRgbColor(color ?? "#FFFFFF");

  targetPage.drawRectangle({
    x: region.region.x,
    y: region.region.y,
    width: region.region.width,
    height: region.region.height,
    color: fillColor,
    opacity: 1,
  });

  if (replacementText) {
    const font = await embedPdfAnnotationFont(pdfDoc);
    const size = 11;
    const lines = wrapPdfAnnotationText(replacementText, font, size, region.region.width - 8);

    lines.slice(0, Math.floor(region.region.height / (size * 1.25))).forEach((line, index) => {
      targetPage.drawText(line, {
        x: region.region.x + 4,
        y: region.region.y + region.region.height - 6 - size - index * size * 1.25,
        size,
        font,
        color: rgb(0.12, 0.14, 0.18),
      });
    });
  }

  const buffer = Buffer.from(await pdfDoc.save());
  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: buffer,
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `遮挡 PDF 第 ${pageNumber} 页区域`,
    diff: createPdfRedactAreaDiff(absolutePath, pageNumber, region.region, replacementText),
    metadata: {
      tool: "pdf_redact_area",
      page: pageNumber,
      region: region.region,
      replacementText: replacementText || "",
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的 PDF 区域遮挡提案：第 ${pageNumber} 页。确认后才会写入文件。`,
    data: {
      file: {
        name: path.basename(absolutePath),
        path: absolutePath,
        extension: ".pdf",
        kind: "pdf",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function normalizePdfRegion({ x, y, width, height }, pageSize) {
  const regionWidth = Number(width);
  const regionHeight = Number(height);
  const left = Number(x);
  const top = Number(y);

  if (![regionWidth, regionHeight, left, top].every(Number.isFinite)) {
    return {
      ok: false,
      message: "PDF 区域需要提供 x/y/width/height，其中 x/y 从页面左上角计算。",
    };
  }

  if (regionWidth <= 0 || regionHeight <= 0 || left < 0 || top < 0) {
    return {
      ok: false,
      message: "PDF 区域尺寸无效。",
    };
  }

  const widthValue = Math.min(regionWidth, pageSize.width - left);
  const heightValue = Math.min(regionHeight, pageSize.height - top);

  if (widthValue <= 0 || heightValue <= 0) {
    return {
      ok: false,
      message: "PDF 区域超出页面范围。",
    };
  }

  return {
    ok: true,
    region: {
      x: left,
      y: pageSize.height - top - heightValue,
      top,
      width: widthValue,
      height: heightValue,
    },
  };
}

function createPdfRedactAreaDiff(filePath, page, region, replacementText) {
  return [
    `--- ${filePath}`,
    `+++ ${filePath}`,
    "@@ 遮挡 PDF 区域 @@",
    `页码：${page}`,
    `区域：x=${Math.round(region.x)}, top=${Math.round(region.top)}, ${Math.round(region.width)}x${Math.round(region.height)}`,
    replacementText ? `+ 替换文字：${String(replacementText).replace(/\s+/g, " ").trim()}` : "+ 遮挡为空白区域",
  ].join("\n");
}

async function readPdfDocument(filePath, { maxChars } = {}) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  try {
    const stats = await fs.stat(absolutePath);
    const data = await fs.readFile(absolutePath);
    const pdfDoc = await PDFDocument.load(data, {
      ignoreEncryption: true,
    });
    const pages = pdfDoc.getPages().map((page, index) => {
      const size = page.getSize();

      return {
        page: index + 1,
        width: Math.round(size.width),
        height: Math.round(size.height),
        rotation: page.getRotation().angle,
      };
    });
    const textResult = await extractReadableFileText(absolutePath, {
      maxChars: clampInteger(maxChars, 100, 20000, 4000),
    });

    return {
      ok: true,
      message: `已读取 ${path.basename(absolutePath)}：共 ${pages.length} 页。`,
      data: {
        file: createFileInfo(absolutePath, stats, "pdf"),
        pageCount: pages.length,
        pages,
        textPreview: textResult.ok ? textResult.content : "",
        textTruncated: Boolean(textResult.truncated),
        textError: textResult.ok ? "" : textResult.message,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `PDF 读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function proposePdfExtractPages(store, filePath, { pages, outputPath, defaultRoots }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const sourceDoc = await PDFDocument.load(await fs.readFile(absolutePath), {
    ignoreEncryption: true,
  });
  const pageCount = sourceDoc.getPageCount();
  const selectedPages = normalizeValidPdfPages(pages, pageCount);

  if (!selectedPages.ok) return selectedPages;

  const targetPath = resolvePdfOutputPath(absolutePath, outputPath, defaultRoots, `pages-${selectedPages.pages.join("-")}`);

  if (!targetPath.ok) return targetPath;

  if (targetPath.path === absolutePath) {
    return {
      ok: false,
      message: "PDF 抽取页面必须输出到新文件，不能覆盖原文件。",
    };
  }

  const nextDoc = await PDFDocument.create();
  const copiedPages = await nextDoc.copyPages(
    sourceDoc,
    selectedPages.pages.map((page) => page - 1),
  );
  copiedPages.forEach((page) => nextDoc.addPage(page));

  const proposal = createEditProposal(store, {
    action: "binary_create",
    path: targetPath.path,
    sourcePath: absolutePath,
    fileName: path.basename(targetPath.path),
    newBuffer: Buffer.from(await nextDoc.save()),
    instruction: `抽取 PDF 页面：${selectedPages.pages.join(", ")}`,
    diff: createPdfSimpleDiff(absolutePath, targetPath.path, "抽取 PDF 页面", [
      `源页数：${pageCount}`,
      `抽取页码：${selectedPages.pages.join(", ")}`,
      `新文件页数：${selectedPages.pages.length}`,
    ]),
    metadata: {
      tool: "pdf_extract_pages",
      sourcePath: absolutePath,
      outputPath: targetPath.path,
      pages: selectedPages.pages,
    },
  });

  return createPdfProposalResult(targetPath.path, proposal, {
    message: `已生成 PDF 抽取页面提案：${path.basename(targetPath.path)}。确认后才会创建文件。`,
  });
}

async function proposePdfMergeFiles(store, targets, { outputPath, defaultRoots }) {
  const uniqueTargets = uniqueStringList(targets).slice(0, MAX_PDF_MERGE_FILES);
  const resolvedFiles = [];
  const errors = [];

  for (const target of uniqueTargets) {
    const resolved = await resolvePdfFile(target, defaultRoots);

    if (!resolved.ok) {
      errors.push({ target, message: resolved.message });
      continue;
    }

    resolvedFiles.push(resolved.path);
  }

  if (resolvedFiles.length < 2) {
    return {
      ok: false,
      message: `PDF 合并需要至少两个有效 PDF。${errors[0]?.message ?? ""}`.trim(),
      data: { errors },
    };
  }

  const output = resolvePdfMergeOutputPath(resolvedFiles[0], outputPath, defaultRoots);

  if (!output.ok) return output;

  const nextDoc = await PDFDocument.create();
  const sourceSummaries = [];

  for (const file of resolvedFiles) {
    const sourceDoc = await PDFDocument.load(await fs.readFile(file), {
      ignoreEncryption: true,
    });
    const pageIndexes = Array.from({ length: sourceDoc.getPageCount() }, (_value, index) => index);
    const copiedPages = await nextDoc.copyPages(sourceDoc, pageIndexes);

    copiedPages.forEach((page) => nextDoc.addPage(page));
    sourceSummaries.push({
      path: file,
      pageCount: sourceDoc.getPageCount(),
    });
  }

  const proposal = createEditProposal(store, {
    action: "binary_create",
    path: output.path,
    fileName: path.basename(output.path),
    newBuffer: Buffer.from(await nextDoc.save()),
    instruction: `合并 PDF：${resolvedFiles.length} 个文件`,
    diff: createPdfSimpleDiff(resolvedFiles[0], output.path, "合并 PDF 文件", [
      `文件数：${resolvedFiles.length}`,
      `总页数：${sourceSummaries.reduce((total, item) => total + item.pageCount, 0)}`,
      ...sourceSummaries.slice(0, 12).map((item) => `+ ${path.basename(item.path)}：${item.pageCount} 页`),
      sourceSummaries.length > 12 ? `+ ... 还有 ${sourceSummaries.length - 12} 个文件未展开 ...` : "",
    ]),
    metadata: {
      tool: "pdf_merge_files",
      outputPath: output.path,
      sources: sourceSummaries,
      errors,
    },
  });

  return createPdfProposalResult(output.path, proposal, {
    message: `已生成 PDF 合并提案：${path.basename(output.path)}，共 ${nextDoc.getPageCount()} 页。确认后才会创建文件。`,
  });
}

async function proposePdfRotatePages(store, filePath, { pages, angle }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const rotation = normalizePdfRotationAngle(angle);

  if (!rotation.ok) return rotation;

  const originalStat = await fs.stat(absolutePath);
  const pdfDoc = await PDFDocument.load(await fs.readFile(absolutePath), {
    ignoreEncryption: true,
  });
  const pageCount = pdfDoc.getPageCount();
  const selected = pages ? normalizeValidPdfPages(pages, pageCount) : { ok: true, pages: rangeNumbers(1, pageCount) };

  if (!selected.ok) return selected;

  if (selected.pages.length > MAX_PDF_PAGE_OPERATIONS) {
    return {
      ok: false,
      message: `一次最多处理 ${MAX_PDF_PAGE_OPERATIONS} 页 PDF。`,
    };
  }

  for (const pageNumber of selected.pages) {
    const page = pdfDoc.getPage(pageNumber - 1);
    const current = page.getRotation().angle || 0;

    page.setRotation(degrees((current + rotation.angle + 360) % 360));
  }

  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: Buffer.from(await pdfDoc.save()),
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `旋转 PDF 页面：${selected.pages.join(", ")}，${rotation.angle} 度`,
    diff: createPdfSimpleDiff(absolutePath, absolutePath, "旋转 PDF 页面", [
      `页码：${selected.pages.join(", ")}`,
      `旋转角度：${rotation.angle} 度`,
    ]),
    metadata: {
      tool: "pdf_rotate_pages",
      pages: selected.pages,
      angle: rotation.angle,
    },
  });

  return createPdfProposalResult(absolutePath, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的 PDF 旋转页面提案：${selected.pages.length} 页。确认后才会写入文件。`,
  });
}

async function proposePdfReorderPages(store, filePath, { order }) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  const originalStat = await fs.stat(absolutePath);
  const sourceDoc = await PDFDocument.load(await fs.readFile(absolutePath), {
    ignoreEncryption: true,
  });
  const pageCount = sourceDoc.getPageCount();
  const numbers = normalizePageNumberList(order);

  if (numbers.length !== pageCount || new Set(numbers).size !== numbers.length) {
    return {
      ok: false,
      message: `重排 PDF 需要提供完整且不重复的页码顺序。当前共 ${pageCount} 页。`,
    };
  }

  if (numbers.some((number) => number < 1 || number > pageCount)) {
    return {
      ok: false,
      message: `页码超出范围。当前共 ${pageCount} 页。`,
    };
  }

  if (numbers.length > MAX_PDF_PAGE_OPERATIONS) {
    return {
      ok: false,
      message: `一次最多处理 ${MAX_PDF_PAGE_OPERATIONS} 页 PDF。`,
    };
  }

  const nextDoc = await PDFDocument.create();
  const copiedPages = await nextDoc.copyPages(
    sourceDoc,
    numbers.map((page) => page - 1),
  );
  copiedPages.forEach((page) => nextDoc.addPage(page));

  const proposal = createEditProposal(store, {
    action: "binary_edit",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer: Buffer.from(await nextDoc.save()),
    originalStat: {
      size: originalStat.size,
      mtimeMs: originalStat.mtimeMs,
    },
    instruction: `重排 PDF 页面：${numbers.join(", ")}`,
    diff: createPdfSimpleDiff(absolutePath, absolutePath, "重排 PDF 页面", [
      `原顺序：${rangeNumbers(1, pageCount).join(", ")}`,
      `新顺序：${numbers.join(", ")}`,
    ]),
    metadata: {
      tool: "pdf_reorder_pages",
      order: numbers,
    },
  });

  return createPdfProposalResult(absolutePath, proposal, {
    message: `已生成 ${path.basename(absolutePath)} 的 PDF 重排页面提案。确认后才会写入文件。`,
  });
}

async function validatePdfDocument(filePath) {
  const absolutePath = resolveInputPath(filePath);

  if (!absolutePath || !(await isFile(absolutePath))) {
    return {
      ok: false,
      message: `没有找到 PDF 文件：${filePath}`,
    };
  }

  try {
    const stats = await fs.stat(absolutePath);
    const pdfDoc = await PDFDocument.load(await fs.readFile(absolutePath), {
      ignoreEncryption: true,
    });
    const pages = pdfDoc.getPages().map((page, index) => {
      const size = page.getSize();

      return {
        page: index + 1,
        width: Math.round(size.width),
        height: Math.round(size.height),
        rotation: page.getRotation().angle,
      };
    });
    const warnings = [];

    if (pages.length === 0) warnings.push("PDF 没有页面");

    return {
      ok: pages.length > 0,
      message:
        pages.length > 0
          ? `PDF 可打开：${path.basename(absolutePath)}，共 ${pages.length} 页。`
          : `PDF 校验未通过：${warnings.join("；")}`,
      data: {
        valid: pages.length > 0,
        file: createFileInfo(absolutePath, stats, "pdf"),
        pageCount: pages.length,
        pages,
        warnings,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: `PDF 校验失败：${error instanceof Error ? error.message : String(error)}`,
      data: {
        valid: false,
      },
    };
  }
}

function normalizeValidPdfPages(value, pageCount) {
  const pages = normalizePageNumberList(value);
  const invalid = pages.filter((page) => page < 1 || page > pageCount);

  if (pages.length === 0) {
    return {
      ok: false,
      message: "没有拿到有效页码。",
    };
  }

  if (invalid.length > 0) {
    return {
      ok: false,
      message: `页码超出范围：${invalid.join(", ")}。当前共 ${pageCount} 页。`,
    };
  }

  if (pages.length > MAX_PDF_PAGE_OPERATIONS) {
    return {
      ok: false,
      message: `一次最多处理 ${MAX_PDF_PAGE_OPERATIONS} 页 PDF。`,
    };
  }

  return {
    ok: true,
    pages,
  };
}

function normalizePdfRotationAngle(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return {
      ok: false,
      message: `PDF 旋转角度无效：${value}`,
    };
  }

  const normalized = ((Math.round(number / 90) * 90) % 360 + 360) % 360;

  if (![0, 90, 180, 270].includes(normalized)) {
    return {
      ok: false,
      message: "PDF 旋转角度必须是 90 的倍数。",
    };
  }

  return {
    ok: true,
    angle: normalized,
  };
}

function resolvePdfOutputPath(sourcePath, outputPath, defaultRoots, suffix) {
  if (outputPath) {
    const resolved = resolveOutputPath(outputPath, defaultRoots);

    if (!resolved) {
      return {
        ok: false,
        message: `无法解析 PDF 输出路径：${outputPath}`,
      };
    }

    return {
      ok: true,
      path: ensurePdfExtension(resolved),
    };
  }

  const extension = path.extname(sourcePath);
  const base = sourcePath.slice(0, sourcePath.length - extension.length);

  return {
    ok: true,
    path: `${base}-${suffix || "output"}.pdf`,
  };
}

function resolvePdfMergeOutputPath(firstSourcePath, outputPath, defaultRoots) {
  if (outputPath) return resolvePdfOutputPath(firstSourcePath, outputPath, defaultRoots, "merged");

  return {
    ok: true,
    path: path.join(path.dirname(firstSourcePath), `merged-${Date.now()}.pdf`),
  };
}

function ensurePdfExtension(filePath) {
  return path.extname(filePath).toLowerCase() === ".pdf" ? filePath : `${filePath}.pdf`;
}

function createPdfSimpleDiff(sourcePath, targetPath, title, lines) {
  return [
    `--- ${sourcePath}`,
    `+++ ${targetPath}`,
    `@@ ${title} @@`,
    ...lines.filter(Boolean),
  ].join("\n");
}

function createPdfProposalResult(filePath, proposal, { message }) {
  return {
    ok: true,
    message,
    data: {
      file: {
        name: path.basename(filePath),
        path: filePath,
        extension: ".pdf",
        kind: "pdf",
      },
      proposal: toPublicProposal(proposal),
    },
  };
}

function normalizePageNumberList(value) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,\s，、;；]+/)
      : [value];

  return uniqueNumberList(
    raw.flatMap((item) => parsePageNumberToken(item)).filter((number) => Number.isInteger(number) && number > 0),
  );
}

function parsePageNumberToken(value) {
  const text = String(value ?? "").trim();

  if (!text) return [];

  const range = text.match(/^(\d+)\s*[-~至到]\s*(\d+)$/);

  if (range) {
    const start = Number(range[1]);
    const end = Number(range[2]);

    if (!Number.isInteger(start) || !Number.isInteger(end) || start <= 0 || end <= 0) return [];

    return start <= end ? rangeNumbers(start, end) : rangeNumbers(end, start).reverse();
  }

  const number = Number(text);

  return Number.isInteger(number) ? [number] : [];
}

async function proposeMultiFileCodePatch(store, paths, { defaultRoots, instruction, summarizeText }) {
  const files = [];
  const errors = [];
  const seen = new Set();

  for (const target of paths.slice(0, MAX_MULTI_CODE_FILES)) {
    const resolved = await resolveEditableTextFile(target, defaultRoots);

    if (!resolved.ok) {
      errors.push({ target, message: resolved.message });
      continue;
    }

    if (seen.has(resolved.path.toLowerCase())) continue;

    seen.add(resolved.path.toLowerCase());

    const file = await readEditableAnyTextFile(resolved.path);

    if (!file.ok) {
      errors.push({ target, message: file.message });
      continue;
    }

    if (file.stat.size > MAX_MULTI_CODE_FILE_BYTES) {
      errors.push({ target, message: `文件太大，跳过：${resolved.path}` });
      continue;
    }

    files.push(file);
  }

  if (files.length === 0) {
    return {
      ok: false,
      message: `没有可用于多文件修改的代码文件。${errors[0]?.message ?? ""}`.trim(),
      data: { errors },
    };
  }

  const aiResult = await summarizeText(buildMultiFileCodePatchPrompt(files, instruction));

  if (!aiResult.ok) {
    return {
      ok: false,
      message: aiResult.error ?? "生成多文件代码修改失败。",
      data: { files: files.map((file) => file.file), errors },
    };
  }

  const parsed = parseMultiFilePatchResponse(aiResult.content, files);

  if (!parsed.ok) {
    return {
      ok: false,
      message: parsed.message,
      data: { files: files.map((file) => file.file), errors },
    };
  }

  const edits = [];

  for (const item of parsed.files) {
    const original = files.find((file) => file.file.path === item.path);

    if (!original) continue;

    const newContent = String(item.content ?? "").replace(/\r\n/g, "\n");

    if (!newContent || newContent === original.content) continue;

    edits.push({
      path: original.file.path,
      fileName: original.file.name,
      originalContent: original.content,
      newContent,
      originalStat: original.stat,
    });
  }

  if (edits.length === 0) {
    return {
      ok: false,
      message: "AI 没有生成有效的多文件修改内容，或修改后内容与原文件一致。",
      data: { files: files.map((file) => file.file), errors },
    };
  }

  const proposal = createEditProposal(store, {
    action: "multi_edit",
    path: commonParentDirectory(edits.map((edit) => edit.path)),
    fileName: `${edits.length} 个文件`,
    fileEdits: edits,
    instruction,
    diff: createMultiFileDiff(edits),
    metadata: {
      tool: "multi_file_code_patch",
      fileCount: edits.length,
      files: edits.map((edit) => edit.path),
      errors,
    },
  });

  return {
    ok: true,
    message: `已生成多文件代码修改提案：${edits.length} 个文件。确认后才会写入文件。`,
    data: {
      files: edits.map((edit) => ({
        name: edit.fileName,
        path: edit.path,
        extension: path.extname(edit.path).toLowerCase(),
        kind: "code",
      })),
      proposal: toPublicProposal(proposal),
      errors,
    },
  };
}

function buildMultiFileCodePatchPrompt(files, instruction) {
  const blocks = files
    .map((file, index) =>
      [
        `文件 ${index + 1}`,
        `路径：${file.file.path}`,
        "内容：",
        "```",
        file.content,
        "```",
      ].join("\n"),
    )
    .join("\n\n");

  return [
    "你正在辅助用户进行多文件代码修改。",
    "请返回严格 JSON，不要 Markdown，不要解释。",
    "格式：{\"files\":[{\"path\":\"绝对路径\",\"content\":\"修改后的完整文件内容\"}]}",
    "只返回需要修改的文件；每个 content 必须是完整文件内容，不能省略未修改部分。",
    `用户修改要求：${instruction}`,
    blocks,
  ]
    .join("\n")
    .slice(0, MAX_MULTI_CODE_PROMPT_CHARS);
}

function parseMultiFilePatchResponse(content, originalFiles) {
  const jsonText = extractJsonFromText(content);

  if (!jsonText) {
    return {
      ok: false,
      message: "AI 没有返回多文件修改 JSON。",
    };
  }

  try {
    const parsed = JSON.parse(jsonText);
    const allowedPaths = new Set(originalFiles.map((file) => file.file.path));
    const files = Array.isArray(parsed.files)
      ? parsed.files
          .map((file) => ({
            path: String(file?.path ?? ""),
            content: typeof file?.content === "string" ? file.content : "",
          }))
          .filter((file) => allowedPaths.has(file.path) && file.content)
      : [];

    if (files.length === 0) {
      return {
        ok: false,
        message: "AI 返回了 JSON，但没有包含可应用的文件修改。",
      };
    }

    return {
      ok: true,
      files,
    };
  } catch (error) {
    return {
      ok: false,
      message: `多文件修改 JSON 解析失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function extractJsonFromText(content) {
  const text = String(content ?? "").trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;

  if (candidate.startsWith("{") && candidate.endsWith("}")) return candidate;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  return start >= 0 && end > start ? candidate.slice(start, end + 1) : "";
}

function createMultiFileDiff(edits) {
  return edits.map((edit) => createUnifiedDiff(edit.originalContent, edit.newContent, edit.path, edit.path)).join("\n\n");
}

function commonParentDirectory(paths) {
  if (paths.length === 0) return process.cwd();

  const splitPaths = paths.map((filePath) => path.dirname(filePath).split(path.sep));
  const first = splitPaths[0];
  const common = [];

  for (let index = 0; index < first.length; index += 1) {
    if (splitPaths.every((parts) => parts[index] === first[index])) {
      common.push(first[index]);
    } else {
      break;
    }
  }

  return common.join(path.sep) || path.sep;
}

function normalizeHexColor(value) {
  const text = String(value ?? "").trim();
  const hex = text.match(/^#?([0-9a-f]{6})$/i)?.[1];

  return hex ? `#${hex.toUpperCase()}` : "#1F2937";
}

function escapeXmlAttribute(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function createBatchEditPlan(files, instruction) {
  const steps = files.map((file, index) => {
    const tool = suggestEditToolForFile(file, instruction);

    return {
      index: index + 1,
      file: {
        name: file.name,
        path: file.path,
        extension: file.extension,
        modifiedAt: file.modifiedAt,
      },
      suggestedTool: tool.name,
      reason: tool.reason,
      risk: tool.risk,
      requiredArgs: tool.requiredArgs,
    };
  });

  return {
    title: "批量修改计划",
    instruction,
    totalFiles: files.length,
    steps,
    warnings: createBatchEditWarnings(steps),
  };
}

function suggestEditToolForFile(file, instruction) {
  const extension = String(file.extension ?? path.extname(file.path)).toLowerCase();
  const text = String(instruction ?? "");

  if (extension === ".docx" && isRedTextRemovalInstruction(text)) {
    return {
      name: "docx_remove_red_text",
      reason: "Word 文档红字/标红答案删除需要结构化处理。",
      risk: "high",
      requiredArgs: ["path"],
    };
  }

  if (extension === ".docx" && /(?:高亮|highlight)/i.test(text) && /(?:删除|去掉|清除|移除|删掉|去除)/.test(text)) {
    return {
      name: "docx_remove_highlighted_text",
      reason: "Word 高亮文字需要按 run 属性结构化删除。",
      risk: "high",
      requiredArgs: ["path"],
    };
  }

  if (extension === ".docx" && /(?:替换|改成|把.+?变成|replace)/i.test(text)) {
    return {
      name: "docx_replace_text",
      reason: "Word 正文替换需要在 .docx 结构中处理，避免损坏格式。",
      risk: "high",
      requiredArgs: ["path", "searchText", "replacement"],
    };
  }

  if (extension === ".docx" && /(?:批注|comment)/i.test(text) && /(?:删除|去掉|清除|移除|删掉|去除)/.test(text)) {
    return {
      name: "docx_remove_comments",
      reason: "Word 批注需要同时清理 comments.xml、关系和正文锚点。",
      risk: "high",
      requiredArgs: ["path"],
    };
  }

  if (extension === ".docx" && /(?:接受修订|接受所有修订|accept.+revision|tracked changes)/i.test(text)) {
    return {
      name: "docx_accept_revisions",
      reason: "Word 修订需要处理 w:ins/w:del/move 标记。",
      risk: "high",
      requiredArgs: ["path"],
    };
  }

  if (extension === ".docx" && /(?:清洁副本|干净副本|clean copy|去批注.*修订|最终版)/i.test(text)) {
    return {
      name: "docx_generate_clean_copy",
      reason: "生成 Word 清洁副本会保留原文件并创建新文件。",
      risk: "high",
      requiredArgs: ["path", "outputPath 可选"],
    };
  }

  if (extension === ".docx" && /(?:表格|单元格|cell)/i.test(text)) {
    return {
      name: "docx_edit_table_cell",
      reason: "Word 表格单元格需要明确表格、行、列位置。",
      risk: "high",
      requiredArgs: ["path", "tableIndex", "row", "column", "text"],
    };
  }

  if (extension === ".xlsx" || extension === ".xls") {
    if (/(?:读取|预览|查看|有哪些工作表|sheet.+list|read|preview)/i.test(text)) {
      return {
        name: "xlsx_read_workbook",
        reason: "读取表格结构和预览不需要修改文件。",
        risk: "low",
        requiredArgs: ["path"],
      };
    }

    if (/(?:删除.+行|删.+行|delete.+row)/i.test(text)) {
      return {
        name: "xlsx_delete_rows",
        reason: "表格删除行需要明确行号或列条件。",
        risk: "high",
        requiredArgs: ["path", "sheetName", "rows 或 whereColumn 条件"],
      };
    }

    if (/(?:新增.+行|添加.+行|追加.+行|add.+row|append.+row)/i.test(text)) {
      return {
        name: "xlsx_add_row",
        reason: "表格新增行需要明确行数据。",
        risk: "high",
        requiredArgs: ["path", "sheetName", "rowData"],
      };
    }

    if (/(?:公式|formula)/i.test(text)) {
      return {
        name: "xlsx_update_formula",
        reason: "表格公式修改需要明确单元格或区域和公式。",
        risk: "high",
        requiredArgs: ["path", "sheetName", "cell/range", "formula"],
      };
    }

    if (/(?:创建.+工作表|新增.+工作表|新建.+工作表|create.+sheet|add.+sheet)/i.test(text)) {
      return {
        name: "xlsx_create_sheet",
        reason: "创建工作表需要明确新工作表名称。",
        risk: "high",
        requiredArgs: ["path", "sheetName"],
      };
    }

    if (/(?:重命名.+工作表|工作表.+改名|rename.+sheet)/i.test(text)) {
      return {
        name: "xlsx_rename_sheet",
        reason: "重命名工作表需要原名称和新名称。",
        risk: "high",
        requiredArgs: ["path", "oldSheetName", "newSheetName"],
      };
    }

    if (/(?:样式|格式|颜色|粗体|填充|style|format|bold|color)/i.test(text)) {
      return {
        name: "xlsx_style_cells",
        reason: "表格样式修改需要明确区域和样式参数。",
        risk: "high",
        requiredArgs: ["path", "sheetName", "range", "style"],
      };
    }

    if (/(?:汇总|统计|summary|报表)/i.test(text)) {
      return {
        name: "xlsx_generate_summary_sheet",
        reason: "表格统计汇总适合生成独立汇总工作表。",
        risk: "high",
        requiredArgs: ["path", "summarySheetName"],
      };
    }

    return {
      name: "xlsx_set_cell",
      reason: "表格修改需要指定工作表、单元格和值。",
      risk: "high",
      requiredArgs: ["path", "sheetName", "cell", "value"],
    };
  }

  if (extension === ".csv") {
    return {
      name: "csv_edit_rows",
      reason: "CSV 行级修改支持按条件更新、删除或追加行。",
      risk: "high",
      requiredArgs: ["path", "updates/deleteRows/addRows"],
    };
  }

  if (extension === ".pptx" && /(?:删除.+页|删除.+幻灯片|删.+页|delete.+slide)/i.test(text)) {
    return {
      name: "pptx_delete_slides",
      reason: "PPT 删除幻灯片需要按 presentation.xml 中的真实顺序处理。",
      risk: "high",
      requiredArgs: ["path", "slides"],
    };
  }

  if (extension === ".pptx" && /(?:复制.+页|复制.+幻灯片|duplicate.+slide|copy.+slide)/i.test(text)) {
    return {
      name: "pptx_duplicate_slide",
      reason: "PPT 复制幻灯片需要复制 slide 部件并更新关系表。",
      risk: "high",
      requiredArgs: ["path", "slideNumber"],
    };
  }

  if (extension === ".pptx" && /(?:重排|排序|调整.+顺序|reorder.+slide)/i.test(text)) {
    return {
      name: "pptx_reorder_slides",
      reason: "PPT 重排幻灯片需要更新 presentation.xml 中的 sldId 顺序。",
      risk: "high",
      requiredArgs: ["path", "order"],
    };
  }

  if (extension === ".pptx" && /(?:指定页|第\\s*\\d+\\s*页|slide\\s*\\d+)/i.test(text) && /(?:替换|改成|把.+?变成|replace)/i.test(text)) {
    return {
      name: "pptx_edit_slide_text",
      reason: "PPT 指定页文字替换需要限制在目标幻灯片部件内。",
      risk: "high",
      requiredArgs: ["path", "slides", "searchText", "replacement"],
    };
  }

  if (extension === ".pptx" && /(?:替换|改成|把.+?变成|replace)/i.test(text)) {
    return {
      name: "pptx_replace_text",
      reason: "PPT 文字替换需要在幻灯片 XML 中处理。",
      risk: "high",
      requiredArgs: ["path", "searchText", "replacement"],
    };
  }

  if (extension === ".pptx" && /(?:主题|字体|字号|颜色|统一|美化|theme|font)/i.test(text)) {
    return {
      name: "pptx_apply_theme",
      reason: "PPT 主题统一适合批量设置文字字体、字号和颜色。",
      risk: "high",
      requiredArgs: ["path", "fontFace/fontSize/color"],
    };
  }

  if (extension === ".pptx" && /(?:校验|验证|损坏|validate|check)/i.test(text)) {
    return {
      name: "pptx_validate_deck",
      reason: "PPT 校验需要检查 presentation.xml 和幻灯片关系。",
      risk: "low",
      requiredArgs: ["path"],
    };
  }

  if (extension === ".pdf" && /(?:批注|标注|注释|annotate|comment)/i.test(text)) {
    return {
      name: "pdf_annotate",
      reason: "PDF 批注适合生成可见批注提案。",
      risk: "high",
      requiredArgs: ["path", "page", "text"],
    };
  }

  if (extension === ".pdf" && /(?:抽取|提取.+页|导出.+页|extract.+page)/i.test(text)) {
    return {
      name: "pdf_extract_pages",
      reason: "PDF 抽取页面会复制指定页生成新 PDF。",
      risk: "high",
      requiredArgs: ["path", "pages", "outputPath 可选"],
    };
  }

  if (extension === ".pdf" && /(?:删除.+页|删.+页|delete.+page)/i.test(text)) {
    return {
      name: "pdf_delete_pages",
      reason: "PDF 删除页面需要保留其余页面并重建文件。",
      risk: "high",
      requiredArgs: ["path", "pages"],
    };
  }

  if (extension === ".pdf" && /(?:旋转|rotate)/i.test(text)) {
    return {
      name: "pdf_rotate_pages",
      reason: "PDF 旋转页面需要按页码修改页面 rotation。",
      risk: "high",
      requiredArgs: ["path", "angle", "pages 可选"],
    };
  }

  if (extension === ".pdf" && /(?:重排|排序|调整.+顺序|reorder.+page)/i.test(text)) {
    return {
      name: "pdf_reorder_pages",
      reason: "PDF 重排页面需要按新顺序重建文件。",
      risk: "high",
      requiredArgs: ["path", "order"],
    };
  }

  if (extension === ".pdf" && /(?:遮挡|打码|涂黑|隐藏|redact)/i.test(text)) {
    return {
      name: "pdf_redact_area",
      reason: "PDF 敏感区域遮挡需要明确页码和矩形区域。",
      risk: "high",
      requiredArgs: ["path", "page", "x", "y", "width", "height"],
    };
  }

  if (extension === ".pdf" && /(?:校验|验证|损坏|validate|check)/i.test(text)) {
    return {
      name: "pdf_validate_document",
      reason: "PDF 校验需要解析页数和页面尺寸。",
      risk: "low",
      requiredArgs: ["path"],
    };
  }

  if (isImageExtension(extension)) {
    if (/(?:信息|尺寸|元数据|exif|metadata|info|读取|查看)/i.test(text)) {
      return {
        name: "image_read_info",
        reason: "读取图片信息不需要修改文件。",
        risk: "low",
        requiredArgs: ["path"],
      };
    }

    if (/(?:缩放|调整尺寸|resize)/i.test(text)) {
      return {
        name: "image_resize",
        reason: "图片尺寸调整适合使用本地图片处理工具。",
        risk: "high",
        requiredArgs: ["path", "width 或 height"],
      };
    }

    if (/(?:裁剪|crop)/i.test(text)) {
      return {
        name: "image_crop",
        reason: "图片裁剪需要明确矩形区域。",
        risk: "high",
        requiredArgs: ["path", "left", "top", "width", "height"],
      };
    }

    if (/(?:旋转|rotate)/i.test(text)) {
      return {
        name: "image_rotate",
        reason: "图片旋转适合使用本地图片处理工具。",
        risk: "high",
        requiredArgs: ["path", "angle"],
      };
    }

    if (/(?:翻转|镜像|flip|mirror)/i.test(text)) {
      return {
        name: "image_flip",
        reason: "图片翻转需要明确水平或垂直方向。",
        risk: "high",
        requiredArgs: ["path", "direction"],
      };
    }

    if (/(?:格式|转换|convert|webp|png|jpg|jpeg)/i.test(text)) {
      return {
        name: "image_convert_format",
        reason: "图片格式转换会生成目标格式图片。",
        risk: "high",
        requiredArgs: ["path", "format"],
      };
    }

    if (/(?:压缩|减小体积|compress|quality)/i.test(text)) {
      return {
        name: "image_compress",
        reason: "图片压缩会按质量参数重新编码。",
        risk: "high",
        requiredArgs: ["path", "quality"],
      };
    }

    if (/(?:模糊|blur)/i.test(text)) {
      return {
        name: "image_blur_area",
        reason: "图片局部模糊需要明确矩形区域。",
        risk: "high",
        requiredArgs: ["path", "left", "top", "width", "height"],
      };
    }

    if (/(?:水印|watermark)/i.test(text)) {
      return {
        name: "image_watermark_text",
        reason: "图片文字水印需要水印文字和位置。",
        risk: "high",
        requiredArgs: ["path", "text"],
      };
    }

    if (/(?:移除.+元数据|删除.+元数据|去掉.+exif|remove.+metadata|strip.+metadata)/i.test(text)) {
      return {
        name: "image_remove_metadata",
        reason: "移除图片元数据会重新编码图片。",
        risk: "high",
        requiredArgs: ["path"],
      };
    }

    if (/(?:校验|验证|损坏|validate|check)/i.test(text)) {
      return {
        name: "image_validate_file",
        reason: "图片校验需要解析图片尺寸和格式。",
        risk: "low",
        requiredArgs: ["path"],
      };
    }

    if (/(?:遮挡|打码|隐藏|redact)/i.test(text)) {
      return {
        name: "image_redact_area",
        reason: "图片敏感区域遮挡需要明确矩形区域。",
        risk: "high",
        requiredArgs: ["path", "left", "top", "width", "height"],
      };
    }
  }

  if (extension === ".json") {
    return {
      name: "json_set_value",
      reason: "JSON 字段修改应先解析再写回。",
      risk: "high",
      requiredArgs: ["path", "keyPath", "value"],
    };
  }

  if (extension === ".md" && /(?:章节|标题|section|heading|重写|改写)/i.test(text)) {
    return {
      name: "rewrite_section",
      reason: "Markdown 章节修改应按标题边界替换。",
      risk: "high",
      requiredArgs: ["path", "heading", "content 或 instruction"],
    };
  }

  if (isScannableTextPath(file.path) && /(?:正则|regex|批量替换|所有|全部)/i.test(text)) {
    return {
      name: "regex_replace",
      reason: "文本批量规则替换适合正则提案。",
      risk: "high",
      requiredArgs: ["path", "pattern", "replacement"],
    };
  }

  if (isScannableTextPath(file.path) && /(?:代码|函数|组件|报错|bug|实现|重构|import|变量)/i.test(text)) {
    return {
      name: "propose_code_patch",
      reason: "代码修改需要模型生成完整文件 diff。",
      risk: "high",
      requiredArgs: ["path", "instruction"],
    };
  }

  if (isScannableTextPath(file.path)) {
    return {
      name: "replace_text",
      reason: "普通文本修改可先使用精确替换提案。",
      risk: "high",
      requiredArgs: ["path", "searchText", "replacement"],
    };
  }

  return {
    name: "manual_review",
    reason: "该文件类型暂未支持自动修改，需要人工确认处理方式。",
    risk: "medium",
    requiredArgs: [],
  };
}

function createBatchEditWarnings(steps) {
  const warnings = [];
  const unsupported = steps.filter((step) => step.suggestedTool === "manual_review");
  const spreadsheets = steps.filter((step) => String(step.suggestedTool ?? "").startsWith("xlsx_"));

  if (unsupported.length > 0) {
    warnings.push(`${unsupported.length} 个文件暂未支持自动修改，需要人工处理。`);
  }

  if (spreadsheets.length > 0) {
    warnings.push("表格修改必须明确工作表、区域/行/列和值，计划阶段不会猜测关键坐标。");
  }

  warnings.push("批量计划不会直接写入文件；每个修改仍需生成提案并确认。");

  return warnings;
}

function formatBatchEditPlanMessage(plan) {
  const lines = plan.steps.slice(0, 12).map((step) => {
    return `${step.index}. ${step.file.name} -> ${step.suggestedTool}：${step.reason}`;
  });
  const omitted = plan.steps.length > lines.length ? `\n... 还有 ${plan.steps.length - lines.length} 个文件未展开` : "";
  const warnings = plan.warnings.length ? `\n注意：${plan.warnings.join("；")}` : "";

  return `已生成批量修改计划，共 ${plan.totalFiles} 个文件：\n${lines.join("\n")}${omitted}${warnings}`;
}

function buildEditGenerationPrompt(file, instruction) {
  return [
    "你正在辅助用户修改一个本地文件。",
    "请根据用户要求返回修改后的完整文件内容。",
    "非常重要：只输出一个 fenced code block，不要解释，不要省略未修改的内容。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `用户修改要求：${instruction}`,
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].join("\n");
}

function buildCodePatchPrompt(file, instruction) {
  return [
    "你正在辅助用户修改一个本地代码或配置文件。",
    "请根据用户要求返回修改后的完整文件内容。",
    "必须遵守：",
    "1. 只输出一个 fenced code block。",
    "2. 不要省略未修改的代码。",
    "3. 保持现有代码风格、导入顺序和缩进。",
    "4. 不要添加解释文字。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `用户修改要求：${instruction}`,
    "原文件内容：",
    "```",
    file.content,
    "```",
  ].join("\n");
}

function buildSectionRewritePrompt(file, section, instruction) {
  return [
    "你正在辅助用户重写 Markdown/文本文件里的一个章节。",
    "请只输出新章节正文，不要输出标题行，不要解释。",
    "如果需要多段内容，直接输出正文即可。",
    `文件名：${file.file.name}`,
    `路径：${file.file.path}`,
    `章节标题：${section.heading}`,
    `用户重写要求：${instruction}`,
    "原章节正文：",
    "```",
    section.content,
    "```",
  ].join("\n");
}

function buildCreateFilePrompt(filePath, instruction) {
  return [
    "你正在辅助用户创建一个本地文本文件。",
    "请根据用户要求生成完整文件内容。",
    "非常重要：只输出一个 fenced code block，不要解释。",
    `目标路径：${filePath}`,
    `用户要求：${instruction}`,
  ].join("\n");
}

function extractGeneratedFileContent(content) {
  const text = String(content ?? "").trim();
  const fenced = text.match(/```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)\n?```/);

  if (fenced) return fenced[1].replace(/\r\n/g, "\n");

  return text.replace(/\r\n/g, "\n");
}

function createEditProposal(store, proposal) {
  cleanupExpiredProposals(store);

  const id = crypto.randomUUID();
  const now = Date.now();
  const fullProposal = {
    id,
    status: "pending",
    createdAt: now,
    expiresAt: now + PROPOSAL_TTL_MS,
    ...proposal,
  };

  fullProposal.diff =
    typeof proposal.diff === "string"
      ? proposal.diff
      : proposal.action === "rename"
      ? createRenameDiff(proposal.path, proposal.targetPath)
      : createUnifiedDiff(proposal.originalContent ?? "", proposal.newContent ?? "", proposal.path, proposal.path);

  store.set(id, fullProposal);

  return fullProposal;
}

async function applyEditProposal(store, proposalId, { editHistory = [], backupRecords = [] } = {}) {
  cleanupExpiredProposals(store);

  const proposal = store.get(proposalId);

  if (!proposal) {
    return {
      ok: false,
      message: "没有找到这个修改提案，可能已经过期或已经执行。",
    };
  }

  if (proposal.status !== "pending") {
    return {
      ok: false,
      message: "这个修改提案已经处理过了。",
      data: { proposal: toPublicProposal(proposal) },
    };
  }

  if (Date.now() > proposal.expiresAt) {
    store.delete(proposalId);
    return {
      ok: false,
      message: "这个修改提案已经过期，请重新生成。",
    };
  }

  if (proposal.action === "edit") {
    const currentStats = await fs.stat(proposal.path).catch(() => null);

    if (!currentStats) {
      return {
        ok: false,
        message: `原文件不存在了：${proposal.path}`,
      };
    }

    if (
      proposal.originalStat &&
      (currentStats.size !== proposal.originalStat.size ||
        Math.abs(currentStats.mtimeMs - proposal.originalStat.mtimeMs) > 5)
    ) {
      return {
        ok: false,
        message: "文件在提案生成后发生了变化。为了避免覆盖你的新改动，请重新生成提案。",
      };
    }

    const backup = await createBackupRecord(backupRecords, proposal.path, {
      proposalId: proposal.id,
      action: proposal.action,
      reason: proposal.instruction,
    });

    await fs.writeFile(proposal.path, proposal.newContent, "utf8");
    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    proposal.backupPath = backup.backupPath;
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已写入修改：${proposal.path}。原文件备份在：${backup.backupPath}`,
      proposal,
    };
  }

  if (proposal.action === "binary_edit") {
    const currentStats = await fs.stat(proposal.path).catch(() => null);

    if (!currentStats) {
      return {
        ok: false,
        message: `原文件不存在了：${proposal.path}`,
      };
    }

    if (
      proposal.originalStat &&
      (currentStats.size !== proposal.originalStat.size ||
        Math.abs(currentStats.mtimeMs - proposal.originalStat.mtimeMs) > 5)
    ) {
      return {
        ok: false,
        message: "文件在提案生成后发生了变化。为了避免覆盖你的新改动，请重新生成提案。",
      };
    }

    if (!Buffer.isBuffer(proposal.newBuffer)) {
      return {
        ok: false,
        message: "修改提案缺少可写入的二进制内容，请重新生成。",
      };
    }

    const backup = await createBackupRecord(backupRecords, proposal.path, {
      proposalId: proposal.id,
      action: proposal.action,
      reason: proposal.instruction,
    });

    await fs.writeFile(proposal.path, proposal.newBuffer);
    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    proposal.backupPath = backup.backupPath;
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已写入修改：${proposal.path}。原文件备份在：${backup.backupPath}`,
      proposal,
    };
  }

  if (proposal.action === "binary_create") {
    if (await pathExists(proposal.path)) {
      return {
        ok: false,
        message: `目标文件已经存在，已取消创建：${proposal.path}`,
      };
    }

    if (!Buffer.isBuffer(proposal.newBuffer)) {
      return {
        ok: false,
        message: "创建提案缺少可写入的二进制内容，请重新生成。",
      };
    }

    await ensureParentDirectory(proposal.path);
    await fs.writeFile(proposal.path, proposal.newBuffer);
    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已创建文件：${proposal.path}`,
      proposal,
    };
  }

  if (proposal.action === "multi_edit") {
    const fileEdits = Array.isArray(proposal.fileEdits) ? proposal.fileEdits : [];

    if (fileEdits.length === 0) {
      return {
        ok: false,
        message: "多文件修改提案没有包含任何文件修改。",
      };
    }

    for (const edit of fileEdits) {
      const currentStats = await fs.stat(edit.path).catch(() => null);

      if (!currentStats) {
        return {
          ok: false,
          message: `原文件不存在了：${edit.path}`,
        };
      }

      if (
        edit.originalStat &&
        (currentStats.size !== edit.originalStat.size || Math.abs(currentStats.mtimeMs - edit.originalStat.mtimeMs) > 5)
      ) {
        return {
          ok: false,
          message: `文件在提案生成后发生了变化，请重新生成提案：${edit.path}`,
        };
      }
    }

    const backupPaths = [];

    for (const edit of fileEdits) {
      const backup = await createBackupRecord(backupRecords, edit.path, {
        proposalId: proposal.id,
        action: proposal.action,
        reason: proposal.instruction,
      });

      backupPaths.push({
        path: edit.path,
        backupPath: backup.backupPath,
      });
    }

    for (const edit of fileEdits) {
      await fs.writeFile(edit.path, edit.newContent, "utf8");
    }

    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    proposal.backupPaths = backupPaths;
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已写入多文件修改：${fileEdits.length} 个文件。`,
      proposal,
    };
  }

  if (proposal.action === "create") {
    if (await pathExists(proposal.path)) {
      return {
        ok: false,
        message: `目标文件已经存在，已取消创建：${proposal.path}`,
      };
    }

    await ensureParentDirectory(proposal.path);
    await fs.writeFile(proposal.path, proposal.newContent, "utf8");
    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已创建文件：${proposal.path}`,
      proposal,
    };
  }

  if (proposal.action === "rename") {
    if (!(await pathExists(proposal.path))) {
      return {
        ok: false,
        message: `原文件不存在了：${proposal.path}`,
      };
    }

    if (await pathExists(proposal.targetPath)) {
      return {
        ok: false,
        message: `目标文件已经存在，已取消重命名：${proposal.targetPath}`,
      };
    }

    await ensureParentDirectory(proposal.targetPath);
    await fs.rename(proposal.path, proposal.targetPath);
    proposal.status = "applied";
    proposal.appliedAt = Date.now();
    rememberAppliedEdit(editHistory, proposal);
    store.delete(proposalId);

    return {
      ok: true,
      message: `已重命名：${proposal.path} -> ${proposal.targetPath}`,
      proposal,
    };
  }

  return {
    ok: false,
    message: `未知的文件修改类型：${proposal.action}`,
  };
}

function toPublicProposal(proposal) {
  return {
    id: proposal.id,
    action: proposal.action,
    status: proposal.status,
    path: proposal.path,
    targetPath: proposal.targetPath ?? "",
    fileName: proposal.fileName,
    newFileName: proposal.newFileName ?? "",
    instruction: proposal.instruction ?? "",
    diff: proposal.diff ?? "",
    backupPath: proposal.backupPath ?? "",
    backupPaths: proposal.backupPaths ?? [],
    metadata: proposal.metadata ?? {},
    createdAt: proposal.createdAt,
    expiresAt: proposal.expiresAt,
  };
}

function cleanupExpiredProposals(store) {
  const now = Date.now();

  for (const [id, proposal] of store.entries()) {
    if (!proposal || proposal.expiresAt < now || proposal.status !== "pending") {
      store.delete(id);
    }
  }
}

function createUnifiedDiff(oldContent, newContent, oldLabel, newLabel) {
  const oldLines = splitLines(oldContent);
  const newLines = splitLines(newContent);

  if (oldLines.length * newLines.length > 260000) {
    return createFallbackDiff(oldLines, newLines, oldLabel, newLabel);
  }

  const operations = diffLines(oldLines, newLines);
  const lines = [`--- ${oldLabel}`, `+++ ${newLabel}`, "@@"];
  let shown = 0;
  let skipped = 0;

  for (const operation of operations) {
    if (operation.type === "same") {
      if (hasNearbyChange(operations, operation.index, 3)) {
        lines.push(` ${operation.value}`);
        shown += 1;
      } else {
        skipped += 1;
      }
    } else {
      if (skipped > 0) {
        lines.push(` ... ${skipped} unchanged line${skipped > 1 ? "s" : ""} ...`);
        skipped = 0;
      }

      lines.push(`${operation.type === "add" ? "+" : "-"}${operation.value}`);
      shown += 1;
    }

    if (shown > 700) {
      lines.push(" ... diff too large, preview truncated ...");
      break;
    }
  }

  if (skipped > 0) {
    lines.push(` ... ${skipped} unchanged line${skipped > 1 ? "s" : ""} ...`);
  }

  return lines.join("\n");
}

function createFallbackDiff(oldLines, newLines, oldLabel, newLabel) {
  return [
    `--- ${oldLabel}`,
    `+++ ${newLabel}`,
    "@@",
    `- 原文件 ${oldLines.length} 行，内容较大，未展开完整 diff。`,
    `+ 新文件 ${newLines.length} 行，内容较大，确认前请谨慎查看 AI 生成结果。`,
    ...newLines.slice(0, 120).map((line) => `+${line}`),
    newLines.length > 120 ? "+ ... 新内容预览已截断 ..." : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function createRenameDiff(sourcePath, targetPath) {
  return [`rename from ${sourcePath}`, `rename to ${targetPath}`].join("\n");
}

function splitLines(content) {
  const normalized = String(content ?? "").replace(/\r\n/g, "\n");

  if (!normalized) return [];

  return normalized.split("\n");
}

function diffLines(oldLines, newLines) {
  const rows = oldLines.length;
  const columns = newLines.length;
  const table = Array.from({ length: rows + 1 }, () => Array(columns + 1).fill(0));

  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      table[row][column] =
        oldLines[row] === newLines[column]
          ? table[row + 1][column + 1] + 1
          : Math.max(table[row + 1][column], table[row][column + 1]);
    }
  }

  const operations = [];
  let row = 0;
  let column = 0;

  while (row < rows && column < columns) {
    if (oldLines[row] === newLines[column]) {
      operations.push({ type: "same", value: oldLines[row], index: operations.length });
      row += 1;
      column += 1;
    } else if (table[row + 1][column] >= table[row][column + 1]) {
      operations.push({ type: "remove", value: oldLines[row], index: operations.length });
      row += 1;
    } else {
      operations.push({ type: "add", value: newLines[column], index: operations.length });
      column += 1;
    }
  }

  while (row < rows) {
    operations.push({ type: "remove", value: oldLines[row], index: operations.length });
    row += 1;
  }

  while (column < columns) {
    operations.push({ type: "add", value: newLines[column], index: operations.length });
    column += 1;
  }

  return operations;
}

function hasNearbyChange(operations, index, distance) {
  const start = Math.max(0, index - distance);
  const end = Math.min(operations.length - 1, index + distance);

  for (let current = start; current <= end; current += 1) {
    if (operations[current]?.type !== "same") return true;
  }

  return false;
}

async function resolveCreateFilePath(target, defaultRoots = []) {
  const absolutePath = resolveOutputPath(target, defaultRoots);

  if (!absolutePath) {
    return {
      ok: false,
      message: `无法解析目标路径：${target}`,
    };
  }

  if (await pathExists(absolutePath)) {
    return {
      ok: false,
      message: `目标文件已经存在：${absolutePath}`,
    };
  }

  const parent = path.dirname(absolutePath);

  if (!(await isDirectory(parent))) {
    return {
      ok: false,
      message: `目标文件夹不存在：${parent}`,
    };
  }

  return {
    ok: true,
    path: absolutePath,
  };
}

async function resolveRenameTargetPath(sourcePath, target, defaultRoots = []) {
  const targetText = stripWrappingQuotes(String(target ?? "").trim());
  const hasPathSeparator = /[\\/]/.test(targetText);
  let targetPath = hasPathSeparator || path.isAbsolute(targetText) || targetText.startsWith("~") || targetText.startsWith(".")
    ? resolveOutputPath(targetText, defaultRoots)
    : path.join(path.dirname(sourcePath), targetText);

  if (!path.extname(targetPath) && path.extname(sourcePath)) {
    targetPath += path.extname(sourcePath);
  }

  targetPath = path.normalize(targetPath);

  if (targetPath === sourcePath) {
    return {
      ok: false,
      message: "新文件名和原文件名相同。",
    };
  }

  if (await pathExists(targetPath)) {
    return {
      ok: false,
      message: `目标文件已经存在：${targetPath}`,
    };
  }

  const parent = path.dirname(targetPath);

  if (!(await isDirectory(parent))) {
    return {
      ok: false,
      message: `目标文件夹不存在：${parent}`,
    };
  }

  return {
    ok: true,
    path: targetPath,
  };
}

function resolveOutputPath(value, defaultRoots = []) {
  const text = stripWrappingQuotes(String(value ?? "").trim());

  if (!text) return "";
  if (text.startsWith("~")) return path.join(os.homedir(), text.slice(1));
  if (path.isAbsolute(text)) return path.normalize(text);
  if (text.startsWith(".")) return path.resolve(process.cwd(), text);

  const normalized = text.replace(/\\/g, "/");
  const [firstSegment, ...rest] = normalized.split("/");
  const aliasRoot = resolveRootAlias(firstSegment, defaultRoots);

  if (aliasRoot && rest.length > 0) {
    return path.normalize(path.join(aliasRoot, ...rest));
  }

  return path.resolve(process.cwd(), text);
}

async function ensureParentDirectory(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

async function createBackupFile(filePath) {
  const extension = path.extname(filePath);
  const base = filePath.slice(0, filePath.length - extension.length);
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "");
  let backupPath = `${base}.backup-${timestamp}${extension}`;
  let index = 1;

  while (await pathExists(backupPath)) {
    backupPath = `${base}.backup-${timestamp}-${index}${extension}`;
    index += 1;
  }

  await fs.copyFile(filePath, backupPath);

  return backupPath;
}

async function createBackupRecord(store, filePath, metadata = {}) {
  const absolutePath = resolveInputPath(filePath) || path.resolve(filePath);
  const sourceStats = await fs.stat(absolutePath);
  const backupPath = await createBackupFile(absolutePath);
  const backupStats = await fs.stat(backupPath);
  const record = {
    id: crypto.randomUUID(),
    path: absolutePath,
    backupPath,
    createdAt: Date.now(),
    reason: metadata.reason ?? "",
    proposalId: metadata.proposalId ?? "",
    action: metadata.action ?? "",
    size: sourceStats.size,
    backupSize: backupStats.size,
  };

  store.unshift(record);
  trimArray(store, MAX_EDIT_HISTORY);

  return record;
}

function rememberAppliedEdit(history, proposal) {
  history.unshift({
    id: crypto.randomUUID(),
    proposalId: proposal.id,
    action: proposal.action,
    path: proposal.path,
    targetPath: proposal.targetPath ?? "",
    fileName: proposal.fileName ?? path.basename(proposal.path ?? ""),
    newFileName: proposal.newFileName ?? "",
    instruction: proposal.instruction ?? "",
    backupPath: proposal.backupPath ?? "",
    backupPaths: proposal.backupPaths ?? [],
    appliedAt: proposal.appliedAt ?? Date.now(),
  });
  trimArray(history, MAX_EDIT_HISTORY);
}

function trimArray(values, limit) {
  if (values.length > limit) {
    values.splice(limit);
  }
}

async function resolveRevertBackupSource({ target, backupPath, historyId, editHistory, backupRecords, defaultRoots }) {
  if (historyId) {
    const historyItem = editHistory.find((item) => item.id === historyId || item.proposalId === historyId);

    if (!historyItem) {
      return {
        ok: false,
        message: `没有找到这个修改历史：${historyId}`,
      };
    }

    const backup = resolveBackupFromHistoryItem(historyItem, target);

    if (!backup.ok) return backup;

    return {
      ok: true,
      path: backup.path,
      backupPath: backup.backupPath,
      source: {
        type: "history",
        historyId: historyItem.id,
        proposalId: historyItem.proposalId,
      },
    };
  }

  if (backupPath) {
    const resolvedBackupPath = resolveInputPath(backupPath) || resolveOutputPath(backupPath, defaultRoots);

    if (!resolvedBackupPath || !(await isFile(resolvedBackupPath))) {
      return {
        ok: false,
        message: `没有找到备份文件：${backupPath}`,
      };
    }

    const record = backupRecords.find((item) => samePath(item.backupPath, resolvedBackupPath));
    let targetPath = target ? "" : record?.path ?? "";

    if (target) {
      const resolvedTarget = await resolveExistingFile(target, defaultRoots);
      targetPath = resolvedTarget.ok ? resolvedTarget.path : resolveOutputPath(target, defaultRoots);
    }

    if (!targetPath) {
      targetPath = inferOriginalPathFromBackupPath(resolvedBackupPath);
    }

    if (!targetPath) {
      return {
        ok: false,
        message: "使用指定备份回滚时，需要同时提供原文件 path。",
      };
    }

    return {
      ok: true,
      path: targetPath,
      backupPath: resolvedBackupPath,
      source: {
        type: "backupPath",
        recordId: record?.id ?? "",
      },
    };
  }

  if (target) {
    const resolvedTarget = await resolveExistingFile(target, defaultRoots);
    const targetPath = resolvedTarget.ok ? resolvedTarget.path : resolveOutputPath(target, defaultRoots);
    const record = findLatestBackupRecord(backupRecords, targetPath);

    if (!record) {
      return {
        ok: false,
        message: `没有找到 ${target} 的可用备份。可以先用 backup_file 创建备份，或提供 backupPath。`,
      };
    }

    return {
      ok: true,
      path: record.path,
      backupPath: record.backupPath,
      source: {
        type: "latestForFile",
        recordId: record.id,
      },
    };
  }

  const latest = backupRecords.find((record) => record?.path && record?.backupPath);

  if (!latest) {
    return {
      ok: false,
      message: "还没有可回滚的备份记录。",
    };
  }

  return {
    ok: true,
    path: latest.path,
    backupPath: latest.backupPath,
    source: {
      type: "latest",
      recordId: latest.id,
    },
  };
}

function resolveBackupFromHistoryItem(historyItem, target) {
  if (historyItem.backupPath) {
    return {
      ok: true,
      path: historyItem.path,
      backupPath: historyItem.backupPath,
    };
  }

  if (Array.isArray(historyItem.backupPaths) && historyItem.backupPaths.length > 0) {
    const normalizedTarget = normalizeName(target);
    const selected =
      normalizedTarget
        ? historyItem.backupPaths.find(
            (item) => samePath(item.path, target) || normalizeName(path.basename(item.path)) === normalizedTarget,
          )
        : historyItem.backupPaths[0];

    if (selected) {
      return {
        ok: true,
        path: selected.path,
        backupPath: selected.backupPath,
      };
    }

    return {
      ok: false,
      message: "这是一个多文件修改历史，请提供要回滚的具体文件 path。",
    };
  }

  return {
    ok: false,
    message: "这个修改历史没有备份文件，无法自动回滚。",
  };
}

function findLatestBackupRecord(records, filePath) {
  return records.find((record) => samePath(record.path, filePath) && fsSync.existsSync(record.backupPath));
}

function samePath(first, second) {
  if (!first || !second) return false;

  return path.normalize(first).toLowerCase() === path.normalize(second).toLowerCase();
}

function inferOriginalPathFromBackupPath(backupPath) {
  const directory = path.dirname(backupPath);
  const name = path.basename(backupPath);
  const inferredName = name.replace(/\.backup-\d{8}T\d{6}(?:-\d+)?(?=\.|$)/, "");

  if (!inferredName || inferredName === name) return "";

  return path.join(directory, inferredName);
}

async function proposeRevertFromBackup(store, targetPath, backupPath, { instruction, source } = {}) {
  const absolutePath = path.normalize(targetPath);
  const absoluteBackupPath = path.normalize(backupPath);
  const backupStats = await fs.stat(absoluteBackupPath).catch(() => null);

  if (!backupStats?.isFile()) {
    return {
      ok: false,
      message: `备份文件不存在：${absoluteBackupPath}`,
    };
  }

  const targetStats = await fs.stat(absolutePath).catch(() => null);
  const targetExists = Boolean(targetStats?.isFile());
  const restoreAsText = isScannableTextPath(absolutePath);

  if (restoreAsText) {
    const newContent = await fs.readFile(absoluteBackupPath, "utf8");
    const originalContent = targetExists ? await fs.readFile(absolutePath, "utf8") : "";

    if (targetExists && originalContent === newContent) {
      return {
        ok: false,
        message: "当前文件内容和备份完全一致，不需要回滚。",
      };
    }

    const proposal = createEditProposal(store, {
      action: targetExists ? "edit" : "create",
      path: absolutePath,
      fileName: path.basename(absolutePath),
      originalContent,
      newContent,
      originalStat: targetExists
        ? {
            size: targetStats.size,
            mtimeMs: targetStats.mtimeMs,
          }
        : undefined,
      instruction,
      metadata: {
        tool: "revert_edit",
        backupPath: absoluteBackupPath,
        source,
      },
    });

    return {
      ok: true,
      message: `已生成 ${path.basename(absolutePath)} 的回滚提案。确认后会用备份内容覆盖当前文件。`,
      data: {
        proposal: toPublicProposal(proposal),
      },
    };
  }

  const newBuffer = await fs.readFile(absoluteBackupPath);
  const currentBuffer = targetExists ? await fs.readFile(absolutePath) : null;

  if (targetExists && currentBuffer && Buffer.compare(currentBuffer, newBuffer) === 0) {
    return {
      ok: false,
      message: "当前文件内容和备份完全一致，不需要回滚。",
    };
  }

  const proposal = createEditProposal(store, {
    action: targetExists ? "binary_edit" : "binary_create",
    path: absolutePath,
    fileName: path.basename(absolutePath),
    newBuffer,
    originalStat: targetExists
      ? {
          size: targetStats.size,
          mtimeMs: targetStats.mtimeMs,
        }
      : undefined,
    instruction,
    diff: createBinaryRestoreDiff(absolutePath, absoluteBackupPath, targetStats, backupStats),
    metadata: {
      tool: "revert_edit",
      backupPath: absoluteBackupPath,
      source,
    },
  });

  return {
    ok: true,
    message: `已生成 ${path.basename(absolutePath)} 的二进制回滚提案。确认后会用备份文件覆盖当前文件。`,
    data: {
      proposal: toPublicProposal(proposal),
    },
  };
}

function createBinaryRestoreDiff(targetPath, backupPath, targetStats, backupStats) {
  return [
    `--- ${targetPath}`,
    `+++ ${targetPath}`,
    "@@ 从备份回滚二进制文件 @@",
    `备份文件：${backupPath}`,
    `- 当前大小：${targetStats?.size ?? 0} bytes`,
    `+ 回滚大小：${backupStats?.size ?? 0} bytes`,
  ].join("\n");
}

async function validateFile(filePath, { includeHash = false } = {}) {
  const absolutePath = resolveInputPath(filePath) || path.resolve(filePath);
  const stats = await fs.stat(absolutePath).catch(() => null);
  const validation = {
    valid: false,
    file: null,
    checks: [],
    warnings: [],
    hash: "",
  };

  if (!stats?.isFile()) {
    validation.checks.push({
      name: "exists",
      ok: false,
      message: `文件不存在：${filePath}`,
    });
    return validation;
  }

  validation.file = createFileInfo(absolutePath, stats, "file");
  addValidationCheck(validation, "exists", true, "文件存在。");
  addValidationCheck(validation, "readable", await canReadFile(absolutePath), "文件可读取。");

  if (includeHash) {
    validation.hash = await hashFileSha256(absolutePath);
  }

  const extension = path.extname(absolutePath).toLowerCase();

  try {
    if (extension === ".json") {
      JSON.parse(await fs.readFile(absolutePath, "utf8"));
      addValidationCheck(validation, "json", true, "JSON 解析通过。");
    } else if (isScannableTextPath(absolutePath) || isPlainTextExtension(extension)) {
      await fs.readFile(absolutePath, "utf8");
      addValidationCheck(validation, "text", true, "文本读取通过。");
    } else if (extension === ".docx") {
      await validateZipDocument(absolutePath, ["[Content_Types].xml", "word/document.xml"]);
      addValidationCheck(validation, "docx", true, "Word 文档结构通过。");
    } else if (extension === ".pptx") {
      await validateZipDocument(absolutePath, ["[Content_Types].xml", "ppt/presentation.xml"]);
      addValidationCheck(validation, "pptx", true, "PPT 文档结构通过。");
    } else if (extension === ".xlsx" || extension === ".xls") {
      const workbook = XLSX.readFile(absolutePath, {
        cellFormula: true,
        cellStyles: true,
      });
      addValidationCheck(
        validation,
        "spreadsheet",
        workbook.SheetNames.length > 0,
        `表格解析通过，工作表 ${workbook.SheetNames.length} 个。`,
      );
    } else if (extension === ".pdf") {
      const pdfDoc = await PDFDocument.load(await fs.readFile(absolutePath), {
        ignoreEncryption: true,
      });
      addValidationCheck(validation, "pdf", pdfDoc.getPageCount() > 0, `PDF 解析通过，共 ${pdfDoc.getPageCount()} 页。`);
    } else if (isImageExtension(extension)) {
      const metadata = await sharp(absolutePath).metadata();
      addValidationCheck(
        validation,
        "image",
        Boolean(metadata.width && metadata.height),
        `图片解析通过，尺寸 ${metadata.width || "?"}x${metadata.height || "?"}。`,
      );
    } else {
      validation.warnings.push("这个文件类型没有专用校验器，只做了存在性和可读性检查。");
    }
  } catch (error) {
    addValidationCheck(
      validation,
      "parse",
      false,
      `解析失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  validation.valid = validation.checks.every((check) => check.ok);

  return validation;
}

function addValidationCheck(validation, name, ok, message) {
  validation.checks.push({
    name,
    ok: Boolean(ok),
    message,
  });
}

async function canReadFile(filePath) {
  try {
    await fs.access(filePath, fsSync.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function validateZipDocument(filePath, requiredEntries) {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));

  for (const entry of requiredEntries) {
    if (!zip.file(entry)) {
      throw new Error(`缺少必要结构：${entry}`);
    }
  }

  return true;
}

async function hashFileSha256(filePath) {
  const data = await fs.readFile(filePath);

  return crypto.createHash("sha256").update(data).digest("hex");
}

function formatFileValidationMessage(validation) {
  const fileName = validation.file?.name ?? "文件";
  const status = validation.valid ? "通过" : "未通过";
  const checks = validation.checks.map((check) => `${check.ok ? "OK" : "FAIL"} ${check.message}`).join("\n");
  const warnings = validation.warnings.length ? `\n警告：${validation.warnings.join("；")}` : "";

  return `${fileName} 校验${status}。\n${checks}${warnings}`;
}

async function resolveValidationRoot(target, defaultRoots) {
  const explicitPath = resolveRootAlias(target, defaultRoots) || resolveInputPath(target);
  let startPath = explicitPath || process.cwd();

  if (explicitPath && !(await pathExists(explicitPath))) {
    return {
      ok: false,
      message: `没有找到要验证的路径：${target}`,
    };
  }

  if (await isFile(startPath)) {
    startPath = path.dirname(startPath);
  }

  if (!(await isDirectory(startPath))) {
    const directory = await resolveDirectory(target, defaultRoots);

    if (!directory.ok) return directory;

    startPath = directory.path;
  }

  const packageRoot = await findNearestPackageRoot(startPath);

  if (!packageRoot) {
    return {
      ok: false,
      message: `没有在 ${startPath} 或上级目录找到 package.json，无法运行项目验证脚本。`,
    };
  }

  return {
    ok: true,
    path: packageRoot,
  };
}

async function findNearestPackageRoot(startPath) {
  let current = path.resolve(startPath);

  while (current && current !== path.dirname(current)) {
    if (await isFile(path.join(current, "package.json"))) {
      return current;
    }

    current = path.dirname(current);
  }

  return "";
}

async function runPackageValidation(packageRoot, requestedScript, { timeoutMs = VALIDATION_TIMEOUT_MS } = {}) {
  const packageJsonPath = path.join(packageRoot, "package.json");
  const packageJson = JSON.parse(await fs.readFile(packageJsonPath, "utf8"));
  const scripts = packageJson.scripts && typeof packageJson.scripts === "object" ? packageJson.scripts : {};
  const selected = selectValidationScript(scripts, requestedScript);

  if (!selected.ok) return selected;

  const packageManager = detectPackageManager(packageRoot);
  const args = getPackageRunArgs(packageManager, selected.script);
  const startedAt = Date.now();

  try {
    const output = await execFileAsync(packageManager, args, {
      cwd: packageRoot,
      timeout: timeoutMs,
      maxBuffer: 12 * 1024 * 1024,
      env: {
        ...process.env,
        CI: process.env.CI ?? "1",
      },
    });

    return {
      ok: true,
      packageRoot,
      packageManager,
      script: selected.script,
      command: `${packageManager} ${args.join(" ")}`,
      durationMs: Date.now() - startedAt,
      stdout: compactCommandOutput(output.stdout),
      stderr: compactCommandOutput(output.stderr),
      exitCode: 0,
    };
  } catch (error) {
    return {
      ok: false,
      packageRoot,
      packageManager,
      script: selected.script,
      command: `${packageManager} ${args.join(" ")}`,
      durationMs: Date.now() - startedAt,
      stdout: compactCommandOutput(error?.stdout),
      stderr: compactCommandOutput(error?.stderr || error?.message),
      exitCode: error?.code ?? 1,
      timedOut: error?.killed === true || error?.signal === "SIGTERM",
    };
  }
}

function selectValidationScript(scripts, requestedScript) {
  const names = Object.keys(scripts);

  if (names.length === 0) {
    return {
      ok: false,
      message: "package.json 里没有 scripts，无法运行验证。",
    };
  }

  const parsedRequest = parseRequestedScriptName(requestedScript);

  if (parsedRequest) {
    if (Object.prototype.hasOwnProperty.call(scripts, parsedRequest)) {
      return {
        ok: true,
        script: parsedRequest,
      };
    }

    return {
      ok: false,
      message: `没有找到验证脚本：${parsedRequest}。可用脚本：${names.join(", ")}`,
    };
  }

  const preferred = ["test", "lint", "typecheck", "check", "build"];
  const script = preferred.find((name) => Object.prototype.hasOwnProperty.call(scripts, name));

  if (!script) {
    return {
      ok: false,
      message: `没有找到常见验证脚本 test/lint/typecheck/check/build。可用脚本：${names.join(", ")}`,
    };
  }

  return {
    ok: true,
    script,
  };
}

function parseRequestedScriptName(value) {
  const text = String(value ?? "").trim();

  if (!text) return "";

  const npmRunMatch = text.match(/^(?:npm|pnpm|yarn)\s+(?:run\s+)?([\w:-]+)$/i);

  if (npmRunMatch) return npmRunMatch[1];

  return text.replace(/^run\s+/i, "").replace(/[^\w:-]/g, "");
}

function detectPackageManager(packageRoot) {
  if (fsSync.existsSync(path.join(packageRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (fsSync.existsSync(path.join(packageRoot, "yarn.lock"))) return "yarn";

  return "npm";
}

function getPackageRunArgs(packageManager, script) {
  if (packageManager === "yarn") return [script];

  return ["run", script];
}

function compactCommandOutput(value) {
  const text = String(value ?? "").trim();

  if (text.length <= MAX_VALIDATION_OUTPUT_CHARS) return text;

  return `[输出过长，保留末尾 ${MAX_VALIDATION_OUTPUT_CHARS} 字符]\n${text.slice(-MAX_VALIDATION_OUTPUT_CHARS)}`;
}

function formatRunValidationMessage(result) {
  if (!result.ok && !result.command) {
    return result.message ?? "项目验证无法运行。";
  }

  const status = result.ok ? "通过" : "失败";
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  const outputText = output ? `\n${output}` : "";

  return `项目验证${status}：${result.command}，耗时 ${Math.round((result.durationMs ?? 0) / 1000)} 秒。${outputText}`;
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function extractExplicitContent(value) {
  const text = String(value ?? "");
  const match = text.match(/(?:内容|写入|文本)[:：]\s*([\s\S]+)$/);

  return match?.[1]?.trim() ?? "";
}

async function findContentSnippet(filePath, query) {
  try {
    const stats = await fs.stat(filePath);

    if (stats.size > 96 * 1024) return "";

    const content = await fs.readFile(filePath, "utf8");
    const index = content.toLowerCase().indexOf(String(query).toLowerCase());

    if (index < 0) return "";

    return content
      .slice(Math.max(0, index - 60), Math.min(content.length, index + String(query).length + 80))
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return "";
  }
}

function resolveSearchRoots(root, defaultRoots = []) {
  const explicitRoot = resolveRootAlias(root, defaultRoots) || resolveInputPath(root);
  const candidates = explicitRoot ? [explicitRoot] : defaultRoots;
  const roots = uniquePathList(candidates.length ? candidates : getFallbackSearchRoots());

  return roots.filter((candidate) => fsSync.existsSync(candidate));
}

function resolveRootAlias(value, defaultRoots = []) {
  const text = sanitizeText(value, 200);
  if (!text) return "";

  const normalized = normalizeName(text);
  const roots = uniquePathList(defaultRoots.length ? defaultRoots : getFallbackSearchRoots());
  const aliasMap = new Map([
    ["桌面", "desktop"],
    ["desktop", "desktop"],
    ["文档", "documents"],
    ["documents", "documents"],
    ["下载", "downloads"],
    ["downloads", "downloads"],
    ["项目", "project"],
    ["当前项目", "project"],
    ["project", "project"],
  ]);
  const target = aliasMap.get(normalized);

  if (!target) return "";

  return (
    roots.find((root) => normalizeName(path.basename(root)).includes(target)) ||
    roots.find((root) => {
      const lowered = root.toLowerCase();

      if (target === "desktop") return lowered.includes("/desktop");
      if (target === "documents") return lowered.includes("/documents");
      if (target === "downloads") return lowered.includes("/downloads");
      if (target === "project") return lowered.includes("电子桌宠开发");

      return false;
    }) ||
    ""
  );
}

function getFallbackSearchRoots() {
  const home = os.homedir();

  return [
    path.join(home, "Desktop"),
    path.join(home, "Documents"),
    path.join(home, "Downloads"),
    process.cwd(),
  ];
}

function resolveInputPath(value) {
  const text = stripWrappingQuotes(String(value ?? "").trim());

  if (!text) return "";
  if (text.startsWith("~")) return path.join(os.homedir(), text.slice(1));
  if (path.isAbsolute(text)) return path.normalize(text);
  if (text.startsWith(".")) return path.resolve(process.cwd(), text);

  return "";
}

function stripWrappingQuotes(value) {
  return value.replace(/^[“"'「『]/, "").replace(/[”"'」』]$/, "");
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSupportedTextPath(filePath, extensions = SUPPORTED_FILE_EXTENSIONS) {
  const extension = path.extname(filePath).toLowerCase();
  const baseName = path.basename(filePath).toLowerCase();

  return extensions.includes(extension) || extensions.includes(baseName);
}

function isScannableTextPath(filePath) {
  const baseName = path.basename(filePath).toLowerCase();

  return SCANNABLE_TEXT_FILENAMES.has(baseName) || SCANNABLE_TEXT_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

function normalizeExtensions(extensions, allowedExtensions = SUPPORTED_FILE_EXTENSIONS) {
  const values = Array.isArray(extensions)
    ? extensions
    : typeof extensions === "string"
      ? extensions.split(/[\s,，、|]+/)
      : [];

  if (values.length === 0) {
    return allowedExtensions;
  }

  const normalized = values
    .map((extension) => String(extension ?? "").trim().toLowerCase())
    .map((extension) => (extension.startsWith(".") ? extension : `.${extension}`))
    .filter((extension) => allowedExtensions.includes(extension));

  return normalized.length ? normalized : allowedExtensions;
}

function getModifiedAfterMs(modifiedWithinDays) {
  const days = Number(modifiedWithinDays);

  if (!Number.isFinite(days) || days <= 0) return 0;

  return Date.now() - days * 24 * 60 * 60 * 1000;
}

function uniqueStringList(values) {
  const result = [];
  const seen = new Set();

  for (const value of values) {
    const text = String(value ?? "").trim();
    const key = text.toLowerCase();

    if (!text || seen.has(key)) continue;

    seen.add(key);
    result.push(text);
  }

  return result;
}

function uniquePathList(values) {
  const result = [];
  const seen = new Set();

  for (const value of values) {
    const text = String(value ?? "").trim();
    if (!text) continue;

    const normalized = path.normalize(text);
    const key = normalized.toLowerCase();

    if (seen.has(key)) continue;

    seen.add(key);
    result.push(normalized);
  }

  return result;
}

async function safeReadDir(directory) {
  try {
    return await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function safeStat(filePath) {
  try {
    return await fs.stat(filePath);
  } catch {
    return null;
  }
}

async function isFile(filePath) {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function isDirectory(directory) {
  try {
    return (await fs.stat(directory)).isDirectory();
  } catch {
    return false;
  }
}

function formatSearchResultMessage(query, files) {
  const lines = files.slice(0, 8).map((file, index) => {
    const modified = file.modifiedAt ? `\n   修改时间：${new Date(file.modifiedAt).toLocaleString("zh-CN")}` : "";
    const snippet = file.snippet ? `\n   ${file.snippet}` : "";

    return `${index + 1}. ${file.name}\n   ${file.path}${modified}${snippet}`;
  });

  return `找到 ${files.length} 个和「${query}」相关的文件：\n${lines.join("\n")}`;
}

function formatSearchFilters({ root, extensions, modifiedWithinDays }) {
  const parts = [];

  if (root) parts.push(root);
  if (Array.isArray(extensions) && extensions.length > 0) parts.push(extensions.join(", "));
  if (modifiedWithinDays) parts.push(`最近 ${modifiedWithinDays} 天`);

  return parts.join(" / ") || "搜索条件";
}

function formatReadFileMessage(readResult) {
  const kindText = getReadableKindText(readResult.file.kind);
  const lineText = readResult.lineCount ? `，约 ${readResult.lineCount} 行` : "";
  const truncatedText = readResult.truncated ? "，内容较长，已截取前半部分放入上下文" : "";

  return `已读取 ${readResult.file.name}（${kindText}${lineText}${truncatedText}），内容已放入对话上下文。`;
}

function getReadableKindText(kind) {
  const map = {
    docx: "Word 文档",
    pdf: "PDF",
    spreadsheet: "表格",
    presentation: "演示文稿",
    image: "图片",
    text: "文本",
  };

  return map[kind] ?? "文件";
}

async function buildFileSummaryInput(readResult, instruction) {
  if (isImageExtension(readResult.file.extension)) {
    const imagePayload = await createImageDataUrl(readResult.file.path).catch((error) => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }));

    if (imagePayload.ok) {
      return [
        {
          type: "text",
          text: [
            "请识别并总结这张图片。",
            "要求：用中文，先描述画面主体，再列出可见文字、关键信息、可能用途和需要注意的细节。",
            instruction ? `用户额外要求：${instruction}` : "",
            `文件名：${readResult.file.name}`,
            `路径：${readResult.file.path}`,
            "已知图片元信息：",
            readResult.content,
          ]
            .filter(Boolean)
            .join("\n"),
        },
        {
          type: "image_url",
          image_url: {
            url: imagePayload.dataUrl,
          },
        },
      ];
    }

    return [
      "请总结下面这个图片文件。",
      "注意：这次没有把图片内容发送给视觉模型，只能根据元信息总结。",
      `原因：${imagePayload.message}`,
      instruction ? `用户额外要求：${instruction}` : "",
      `文件名：${readResult.file.name}`,
      `路径：${readResult.file.path}`,
      "图片元信息：",
      "```",
      readResult.content,
      "```",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return buildFileSummaryPrompt(readResult, instruction);
}

function buildFileSummaryPrompt(readResult, instruction) {
  return [
    "请总结下面这个文件。",
    "要求：用中文，先给 3-6 条要点，再补充你认为重要的风险、结构或后续建议。",
    instruction ? `用户额外要求：${instruction}` : "",
    `文件名：${readResult.file.name}`,
    `路径：${readResult.file.path}`,
    readResult.truncated ? "注意：文件内容因为长度限制被截断了。" : "",
    "文件内容：",
    "```",
    readResult.content,
    "```",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildFilesSummaryPrompt(snapshots, instruction) {
  const fileBlocks = snapshots
    .map((snapshot, index) =>
      [
        `文件 ${index + 1}：${snapshot.file.name}`,
        `路径：${snapshot.file.path}`,
        `类型：${getReadableKindText(snapshot.file.kind)}`,
        snapshot.truncated ? "注意：该文件内容被截断。" : "",
        "内容：",
        "```",
        snapshot.content,
        "```",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");

  return [
    "请汇总下面多个文件。",
    "要求：用中文，先给整体结论，再按文件提炼要点，最后给出可执行的下一步建议。",
    instruction ? `用户额外要求：${instruction}` : "",
    `已读取文件数：${snapshots.length}`,
    fileBlocks,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildFolderSummaryPrompt(folderPath, snapshots, instruction) {
  const fileBlocks = snapshots
    .map((snapshot, index) =>
      [
        `文件 ${index + 1}：${snapshot.file.name}`,
        `路径：${snapshot.file.path}`,
        snapshot.truncated ? "注意：该文件内容被截断。" : "",
        "内容：",
        "```",
        snapshot.content,
        "```",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");

  return [
    "请总结下面这个文件夹里的文件。",
    "要求：用中文，概括这个文件夹的用途、主要内容、关键文件、潜在问题和建议。",
    instruction ? `用户额外要求：${instruction}` : "",
    `文件夹：${folderPath}`,
    `已读取文件数：${snapshots.length}`,
    fileBlocks,
  ]
    .filter(Boolean)
    .join("\n");
}

function getUnsupportedFileMessage(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  if (UNSUPPORTED_DOCUMENT_EXTENSIONS.includes(extension)) {
    if (extension === ".doc") return "暂时不支持旧版 .doc 文件，请先另存为 .docx 后再读取。";
    if (extension === ".ppt") return "暂时不支持旧版 .ppt 文件，请先另存为 .pptx 后再读取。";
  }

  return `暂时只支持读取这些文件：${SUPPORTED_FILE_EXTENSIONS.join(", ")}`;
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) return fallback;

  return Math.min(max, Math.max(min, Math.round(number)));
}

async function openApplication(appName) {
  if (process.platform === "darwin") {
    await execFileAsync("open", ["-a", appName]);
    return;
  }

  if (process.platform === "win32") {
    await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Start-Process -FilePath ${quotePowerShellString(appName)}`,
    ]);
    return;
  }

  await execFileAsync("xdg-open", [appName]);
}

async function openFilePath(filePath) {
  if (process.platform === "darwin") {
    await execFileAsync("open", [filePath]);
    return;
  }

  if (process.platform === "win32") {
    await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Start-Process -FilePath ${quotePowerShellString(filePath)}`,
    ]);
    return;
  }

  await execFileAsync("xdg-open", [filePath]);
}

function quotePowerShellString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

module.exports = {
  DEFAULT_APP_ALIASES,
  SUPPORTED_FILE_EXTENSIONS,
  SUPPORTED_TEXT_EXTENSIONS,
  createAgentTools,
  resolveAppCandidates,
};
