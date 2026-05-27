const crypto = require("node:crypto");
const { createAgentHistory } = require("./agent-history.cjs");
const {
  DISALLOWED_PLANNER_TOOLS,
  isHighRiskTool,
  isPlannerToolAllowed,
} = require("./agent-permissions.cjs");

const MAX_HISTORY = 12;
const MAX_CONTENT_LENGTH = 2400;
const MAX_PLANNER_CONTEXT_LENGTH = 16000;
const MAX_PLAN_STEPS = 8;
const MAX_RESULT_TEXT = 2200;

const TOOL_ARGUMENT_HINTS = {
  pet_say: {
    text: "要让桌宠气泡显示的话",
  },
  open_app: {
    appName: "要打开的软件名称，例如 微信、VS Code、Safari",
  },
  search_files: {
    query: "文件名或关键词；只按条件筛选时可留空",
    root: "可选，搜索根目录，例如 桌面、下载、文档、当前项目",
    extensions: "可选，扩展名数组，例如 [\".md\"]",
    modifiedWithinDays: "可选，只找最近 N 天修改过的文件",
    limit: "可选，最多返回多少个",
  },
  open_file: {
    path: "文件名或文件路径。用系统默认应用打开，不读取内容",
  },
  read_file: {
    path: "文件名或文件路径。读取内容并放入后续对话上下文",
  },
  summarize_file: {
    path: "文件名或文件路径",
    instruction: "用户对总结方式的额外要求",
  },
  summarize_files: {
    paths: "文件路径数组；可用 \"$stepId.files\" 引用 search_files 的结果",
    instruction: "总结要求，例如生成日报、提炼要点",
  },
  summarize_folder: {
    path: "文件夹名称或路径，例如 桌面、下载、当前项目",
    instruction: "用户对总结方式的额外要求",
  },
  locate_code: {
    path: "代码文件名或路径",
    query: "要定位的关键词，例如 播放、play、Howl、audio",
  },
  scan_for_secrets: {
    path: "要扫描的文件夹或文件路径",
    modifiedWithinDays: "可选，只扫描最近 N 天修改过的文件",
  },
  propose_file_edit: {
    path: "要修改的纯文本文件名或路径",
    instruction: "完整修改要求。只生成提案和 diff，不直接写入",
  },
  replace_text: {
    path: "要修改的文本/代码/配置文件名或路径",
    searchText: "要精确匹配替换的原文本",
    replacement: "替换后的文本",
    occurrence: "可选：all、first 或第 N 处",
  },
  regex_replace: {
    path: "要修改的文本/代码/配置文件名或路径",
    pattern: "正则表达式字符串，不要包含两侧斜杠",
    replacement: "替换文本，可使用 $1 等捕获组",
    flags: "可选，例如 gi",
  },
  rewrite_section: {
    path: "Markdown/文本文件名或路径",
    heading: "要重写的标题名",
    content: "明确的新章节正文；没有时用 instruction 让 AI 生成",
    instruction: "重写要求",
  },
  json_set_value: {
    path: "JSON 文件名或路径",
    keyPath: "字段路径，例如 scripts.dev 或 ai.enabled",
    value: "要设置的新值",
    valueType: "可选：string、number、boolean、null、json",
  },
  propose_code_patch: {
    path: "代码或配置文件名/路径",
    instruction: "完整代码修改要求。只生成提案和 diff，不直接写入",
  },
  remove_docx_red_text: {
    path: "要处理的 .docx 文件名或路径",
    instruction: "删除红字/标红答案的要求",
  },
  docx_remove_red_text: {
    path: "要处理的 .docx 文件名或路径",
    instruction: "删除红字/标红答案的要求",
  },
  docx_replace_text: {
    path: "要处理的 .docx 文件名或路径",
    searchText: "要替换的原文",
    replacement: "替换后的文字",
    occurrence: "可选：all、first 或第 N 处",
  },
  xlsx_set_cell: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    cell: "单元格地址，例如 B2",
    value: "新值",
    formula: "可选，公式，例如 =SUM(A1:A5)",
  },
  xlsx_read_workbook: {
    path: "xlsx/xls 文件名或路径",
    maxRows: "可选，每个工作表最多返回多少行预览",
  },
  xlsx_set_range: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    startCell: "起始单元格，例如 B2；也可用 range",
    values: "二维数组，例如 [[\"姓名\",\"分数\"],[\"张三\",95]]",
  },
  xlsx_add_row: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    rowData: "数组或对象；对象会按表头映射，例如 {\"姓名\":\"张三\",\"分数\":95}",
    afterRow: "可选，插入到第 N 行后；不填则追加到末尾",
  },
  xlsx_filter_rows: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    whereColumn: "列名/列号/列字母，例如 状态 或 C",
    equals: "可选，等于该值",
    contains: "可选，包含该值",
    pattern: "可选，正则匹配",
  },
  xlsx_update_formula: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    cell: "单元格地址或区域，例如 D2 或 D2:D10",
    formula: "公式，例如 =SUM(A1:A5)",
  },
  xlsx_create_sheet: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "要创建的工作表名称",
    values: "可选，二维数组作为初始内容",
  },
  xlsx_rename_sheet: {
    path: "xlsx/xls 文件名或路径",
    oldSheetName: "原工作表名称",
    newSheetName: "新工作表名称",
  },
  xlsx_style_cells: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    range: "单元格或区域，例如 A1:C1",
    bold: "可选，是否粗体",
    fontColor: "可选，字体颜色，例如 red 或 #FF0000",
    fillColor: "可选，填充颜色，例如 yellow 或 #FFFF00",
  },
  xlsx_validate_workbook: {
    path: "xlsx/xls 文件名或路径",
  },
  xlsx_delete_rows: {
    path: "xlsx/xls 文件名或路径",
    sheetName: "工作表名；不填默认第一个工作表",
    rows: "可选，行号数组，例如 [2,3]",
    startRow: "可选，起始行号",
    endRow: "可选，结束行号",
    whereColumn: "可选，列名/列号/列字母，例如 状态 或 C",
    equals: "可选，等于该值时删除",
    contains: "可选，包含该值时删除",
    pattern: "可选，正则匹配时删除",
  },
  xlsx_generate_summary_sheet: {
    path: "xlsx/xls 文件名或路径",
    summarySheetName: "可选，汇总工作表名称，默认 汇总",
    replaceExisting: "可选，是否替换已有同名汇总表",
  },
  csv_edit_rows: {
    path: "CSV 文件名或路径",
    whereColumn: "可选，列名/列号/列字母",
    equals: "可选，等于该值时更新/删除",
    contains: "可选，包含该值时更新/删除",
    updates: "可选，更新对象，例如 {\"状态\":\"完成\"}",
    deleteRows: "可选，是否删除匹配行",
    addRows: "可选，要追加的行对象或数组",
  },
  pptx_replace_text: {
    path: "pptx 文件名或路径",
    searchText: "要替换的幻灯片原文",
    replacement: "替换后的文字",
    occurrence: "可选：all、first 或第 N 处",
  },
  pptx_read_deck: {
    path: "pptx 文件名或路径",
    maxSlides: "可选，最多返回多少页预览",
  },
  pptx_edit_slide_text: {
    path: "pptx 文件名或路径",
    slides: "页码或页码数组，例如 [1,3]",
    searchText: "要替换的原文",
    replacement: "替换后的文字",
  },
  pptx_delete_slides: {
    path: "pptx 文件名或路径",
    slides: "要删除的页码数组，例如 [2,3]",
  },
  pptx_duplicate_slide: {
    path: "pptx 文件名或路径",
    slideNumber: "要复制的页码",
    afterSlide: "可选，复制后插入到第 N 页后",
  },
  pptx_reorder_slides: {
    path: "pptx 文件名或路径",
    order: "完整页码顺序，例如 [3,1,2]",
  },
  pptx_validate_deck: {
    path: "pptx 文件名或路径",
  },
  pdf_read_document: {
    path: "pdf 文件名或路径",
    maxChars: "可选，文本预览最大字符数",
  },
  pdf_annotate: {
    path: "pdf 文件名或路径",
    page: "页码，从 1 开始",
    text: "批注文字",
    x: "可选，距离页面左侧的点数",
    y: "可选，距离页面顶部的点数",
    fontSize: "可选，字号",
  },
  pdf_delete_pages: {
    path: "pdf 文件名或路径",
    pages: "要删除的页码数组，例如 [2,3]",
  },
  pdf_redact_area: {
    path: "pdf 文件名或路径",
    page: "页码，从 1 开始",
    x: "距离页面左侧的点数",
    y: "距离页面顶部的点数",
    width: "遮挡区域宽度",
    height: "遮挡区域高度",
    replacementText: "可选，遮挡后写入的替换文字",
  },
  pdf_extract_pages: {
    path: "pdf 文件名或路径",
    pages: "要抽取的页码，例如 [1,3] 或 \"1-3\"",
    outputPath: "可选，新 PDF 输出路径",
  },
  pdf_merge_files: {
    paths: "PDF 文件路径数组，至少两个",
    outputPath: "可选，合并后的 PDF 输出路径",
  },
  pdf_rotate_pages: {
    path: "pdf 文件名或路径",
    pages: "可选，要旋转的页码；不填默认全部",
    angle: "旋转角度，90/180/270",
  },
  pdf_reorder_pages: {
    path: "pdf 文件名或路径",
    order: "完整页码顺序，例如 [3,1,2]",
  },
  pdf_validate_document: {
    path: "pdf 文件名或路径",
  },
  image_resize: {
    path: "图片文件名或路径",
    width: "目标宽度，可选",
    height: "目标高度，可选",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_read_info: {
    path: "图片文件名或路径",
  },
  image_crop: {
    path: "图片文件名或路径",
    left: "裁剪区域左上角 x",
    top: "裁剪区域左上角 y",
    width: "裁剪宽度",
    height: "裁剪高度",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_rotate: {
    path: "图片文件名或路径",
    angle: "旋转角度，例如 90、180、270",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_flip: {
    path: "图片文件名或路径",
    direction: "horizontal 或 vertical",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_convert_format: {
    path: "图片文件名或路径",
    format: "目标格式：png、jpg、jpeg、webp、avif、tiff",
    outputPath: "可选，输出到新文件；默认按格式生成新文件",
    quality: "可选，1-100",
  },
  image_compress: {
    path: "图片文件名或路径",
    quality: "压缩质量，1-100",
    format: "可选，目标格式",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_redact_area: {
    path: "图片文件名或路径",
    left: "遮挡区域左上角 x",
    top: "遮挡区域左上角 y",
    width: "遮挡宽度",
    height: "遮挡高度",
    color: "可选，遮挡颜色，例如 #000000",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_blur_area: {
    path: "图片文件名或路径",
    left: "模糊区域左上角 x",
    top: "模糊区域左上角 y",
    width: "模糊宽度",
    height: "模糊高度",
    sigma: "可选，模糊强度",
  },
  image_watermark_text: {
    path: "图片文件名或路径",
    text: "水印文字",
    position: "可选，例如 bottom-right、center、左下角",
    fontSize: "可选，字号",
    opacity: "可选，透明度 0-1",
  },
  image_remove_metadata: {
    path: "图片文件名或路径",
    outputPath: "可选，输出到新文件；不填覆盖原图",
  },
  image_validate_file: {
    path: "图片文件名或路径",
  },
  pptx_apply_theme: {
    path: "pptx 文件名或路径",
    fontFace: "字体名称，例如 Arial 或 PingFang SC",
    fontSize: "字号",
    color: "文字颜色，例如 #1F2937",
    bold: "是否加粗",
  },
  multi_file_code_patch: {
    paths: "代码/配置文件路径数组",
    instruction: "多文件修改要求。只生成多文件 diff，不直接写入",
  },
  batch_edit_plan: {
    root: "要规划的文件夹，例如 当前项目、桌面",
    query: "可选文件名关键词",
    extensions: "可选扩展名数组",
    instruction: "批量修改目标",
    limit: "可选，最多纳入多少个文件",
  },
  create_file: {
    path: "要创建的纯文本文件路径",
    instruction: "创建要求",
    content: "如果用户明确给出完整内容，放这里；否则留空让工具调用 AI 生成",
  },
  rename_file: {
    path: "原文件名或路径",
    newName: "新文件名或新路径",
  },
};

function createAgentCore({ tools, fallbackChat, planToolUse, history = createAgentHistory() } = {}) {
  if (!tools) {
    throw new Error("Agent tools are required.");
  }

  const fileContexts = [];

  return {
    async chat(messages) {
      const sanitizedMessages = sanitizeMessages(messages);
      const latestUserMessage = findLatestUserMessage(sanitizedMessages);

      if (!latestUserMessage) {
        return {
          ok: false,
          error: "没有收到用户消息。",
        };
      }

      const decisionResult = await requestAgentDecision({
        fileContexts,
        messages: sanitizedMessages,
        planToolUse,
        tools,
      });

      if (!decisionResult.ok) {
        return {
          ok: false,
          type: "message",
          error: decisionResult.error,
          content: decisionResult.error,
        };
      }

      if (decisionResult.decision.action === "chat") {
        if (typeof fallbackChat !== "function") {
          return {
            ok: false,
            error: "普通聊天模块还没有接上。",
          };
        }

        const response = await fallbackChat(withFileContexts(sanitizedMessages, fileContexts));

        return {
          ...response,
          type: "message",
        };
      }

      const plan = normalizeExecutablePlan(decisionResult.decision);

      return executePlan({
        fallbackChat,
        fileContexts,
        history,
        originalMessages: sanitizedMessages,
        plan,
        tools,
      });
    },

    history() {
      return history.list();
    },
  };
}

async function requestAgentDecision({ fileContexts, messages, planToolUse, tools }) {
  if (typeof planToolUse !== "function") {
    return {
      ok: false,
      error: "Agent 工具决策需要先在设置里开启 AI。",
    };
  }

  const plannerMessages = [
    {
      role: "system",
      content: buildPlannerSystemPrompt(getPlannerToolSpecs(tools)),
    },
    {
      role: "user",
      content: buildPlannerUserPrompt(messages, fileContexts),
    },
  ];
  const response = await planToolUse(plannerMessages);

  if (!response?.ok) {
    return {
      ok: false,
      error: response?.error ?? "AI 工具决策失败。",
    };
  }

  const parsed = parsePlannerDecision(response.content);

  if (!parsed.ok) return parsed;

  const decision = normalizePlannerDecision(parsed.decision, tools, fileContexts);

  if (!decision.ok) return decision;

  return {
    ok: true,
    decision: decision.decision,
  };
}

async function executePlan({ fallbackChat, fileContexts, history, originalMessages, plan, tools }) {
  const run = {
    id: crypto.randomUUID(),
    title: plan.title,
    status: "running",
    startedAt: Date.now(),
    logs: [],
  };
  const state = {
    lastResult: null,
    stepResults: new Map(),
  };
  const exposedToolCalls = [];

  for (const [index, step] of plan.steps.entries()) {
    const tool = tools.get(step.tool);
    const log = {
      id: step.id,
      index: index + 1,
      title: step.title || step.description || step.tool,
      tool: step.tool,
      status: "running",
      message: "执行中",
      startedAt: Date.now(),
      risk: isHighRiskTool(step.tool) ? "high" : tool?.risk ?? "low",
    };

    run.logs.push(log);

    if (!tool || !isPlannerToolAllowed(step.tool)) {
      log.status = "error";
      log.message = `不可用工具：${step.tool}`;
      log.finishedAt = Date.now();
      run.status = "error";
      run.finishedAt = Date.now();
      history.add(run);

      return buildPlanResponse({
        ok: false,
        content: `任务在第 ${index + 1} 步停止：${log.message}`,
        error: log.message,
        plan,
        logs: run.logs,
        toolCalls: exposedToolCalls,
      });
    }

    const args = resolveStepArgs(step.args, state);
    const result = await runTool(tools, { name: step.tool, args });
    const ok = result.result?.ok !== false;
    const message = result.result?.message || (ok ? "完成" : "失败");

    log.status = ok ? "success" : "error";
    log.message = message;
    log.finishedAt = Date.now();

    if (ok && result.result?.data) {
      rememberFileContext(fileContexts, result.result.data);
      state.lastResult = result.result.data;
      state.stepResults.set(step.id, result.result.data);
    }

    if (result.toolCall) {
      exposedToolCalls.push(result.toolCall);
    }

    if (result.result?.data?.proposal) {
      log.status = "paused";
      log.message = `${message} 等待用户确认。`;
      run.status = "paused";
      run.finishedAt = Date.now();
      history.add(run);

      return buildPlanResponse({
        ok: true,
        content: `${message}\n\n我已经暂停在需要确认的步骤。请检查 diff，确认无误后点击“确认执行”。`,
        plan,
        logs: run.logs,
        toolCalls: exposedToolCalls,
      });
    }

    if (!ok) {
      run.status = "error";
      run.finishedAt = Date.now();
      history.add(run);

      return buildPlanResponse({
        ok: false,
        content: `任务在第 ${index + 1} 步失败：${message}`,
        error: message,
        plan,
        logs: run.logs,
        toolCalls: exposedToolCalls,
      });
    }
  }

  run.status = "success";
  run.finishedAt = Date.now();
  history.add(run);

  const finalSummary = await summarizeExecution({
    fallbackChat,
    originalMessages,
    plan,
    logs: run.logs,
    state,
  });

  return buildPlanResponse({
    ok: true,
    content: finalSummary,
    plan,
    logs: run.logs,
    toolCalls: exposedToolCalls,
  });
}

async function runTool(tools, toolIntent) {
  const tool = tools.get(toolIntent.name);
  const toolCall = {
    id: `${Date.now()}-${toolIntent.name}`,
    name: toolIntent.name,
    label: tool?.label ?? toolIntent.name,
    args: toolIntent.args,
    status: "running",
  };

  if (!tool) {
    return {
      result: {
        ok: false,
        message: `未知工具：${toolIntent.name}`,
      },
      toolCall: {
        ...toolCall,
        status: "error",
        message: `未知工具：${toolIntent.name}`,
      },
    };
  }

  try {
    const result = await tool.run(toolIntent.args);
    const ok = result?.ok !== false;
    const message = result?.message || (ok ? "工具执行完成。" : "工具执行失败。");
    const shouldExposeToolCall = Boolean(result?.data?.proposal);

    return {
      result: {
        ...result,
        ok,
        message,
      },
      toolCall: shouldExposeToolCall
        ? {
            ...toolCall,
            status: ok ? "success" : "error",
            message,
            result: result?.data ?? null,
          }
        : null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return {
      result: {
        ok: false,
        message: `工具执行失败：${message}`,
      },
      toolCall: {
        ...toolCall,
        status: "error",
        message,
      },
    };
  }
}

async function summarizeExecution({ fallbackChat, originalMessages, plan, logs, state }) {
  if (typeof fallbackChat !== "function") {
    return compileExecutionSummary(plan, logs, state);
  }

  const response = await fallbackChat([
    {
      role: "system",
      content: "你是桌宠 Agent 的任务总结器。请基于工具执行结果给用户一个简洁、准确的中文总结，不要声称未执行的操作已经完成。",
    },
    {
      role: "user",
      content: buildExecutionSummaryPrompt(originalMessages, plan, logs, state),
    },
  ]);

  if (!response?.ok || !response.content) {
    return compileExecutionSummary(plan, logs, state);
  }

  return response.content;
}

function buildExecutionSummaryPrompt(originalMessages, plan, logs, state) {
  return [
    `用户原始需求：${findLatestUserMessage(originalMessages)?.content ?? ""}`,
    `任务标题：${plan.title}`,
    "执行日志：",
    ...logs.map((log) => `${log.index}. ${log.title} [${log.status}] ${log.message}`),
    "",
    "关键结果：",
    JSON.stringify(compactStateForSummary(state), null, 2),
    "",
    "请总结完成了什么、发现了什么、下一步是否需要用户确认。不要输出过长原文。",
  ]
    .join("\n")
    .slice(0, MAX_PLANNER_CONTEXT_LENGTH);
}

function compileExecutionSummary(plan, logs, state) {
  const lines = logs.map((log) => `${log.index}. ${log.title}：${log.message}`);
  const foundFiles = extractFilesFromData(state.lastResult);
  const fileLine = foundFiles.length ? `\n\n涉及文件：\n${foundFiles.slice(0, 8).map((file) => `- ${file.path}`).join("\n")}` : "";

  return [`已完成任务：${plan.title}`, "", ...lines, fileLine].filter(Boolean).join("\n");
}

function buildPlannerSystemPrompt(toolSpecs) {
  return [
    "你是本地桌宠 Agent 的多步任务规划器。",
    "你的任务不是直接回答用户，而是判断是否需要调用本地工具，并为复杂任务生成步骤。",
    "必须只返回一个 JSON 对象，不要 Markdown，不要解释。",
    "",
    "返回格式三选一：",
    '{"action":"chat"}',
    '{"action":"tool","tool":"工具名","args":{}}',
    '{"action":"plan","title":"任务标题","steps":[{"id":"step1","title":"步骤说明","tool":"工具名","args":{}}]}',
    "",
    "多步计划要求：",
    "1. 一个用户请求需要多个动作时返回 action=plan，最多 8 步。",
    "2. 每步只能调用一个工具。",
    "3. 后续步骤可以引用前一步结果：\"$last.files\"、\"$last.paths\"、\"$step1.files\"、\"$step1.paths\"。",
    "4. search_files 的结果可被 summarize_files 通过 paths:\"$step1.files\" 使用。",
    "5. 用户说“这个文件 / 这份文档 / 刚才那个文件”时，优先使用最近文件列表里的 path。",
    "6. 如果用户要求修改、删除、替换、清理、重命名、创建、打开本地文件，必须选择工具，不能返回 chat。",
    "7. 不允许选择 apply_file_edit；文件写入确认只能由用户点击按钮触发。",
    "8. 高风险工具只生成提案，执行器会暂停等待确认。",
    "",
    "工具选择规则：",
    "1. 打开软件：open_app。",
    "2. 用电脑默认软件打开本地文件：open_file。",
    "3. 读取文件进入上下文：read_file。",
    "4. 总结/分析单个文件：summarize_file。",
    "5. 总结多个文件：summarize_files。",
    "6. 搜索或查找文件：search_files。",
    "7. 总结文件夹、目录、项目：summarize_folder。",
    "8. 定位代码片段：locate_code。",
    "9. 检查 API key、token、密钥泄露：scan_for_secrets。",
    "10. 精确替换文本：replace_text。",
    "11. 正则批量替换：regex_replace。",
    "12. 重写 Markdown/文本章节：rewrite_section。",
    "13. 插入文本到文件开头/末尾/指定行/指定文本前后：insert_text。",
    "14. 删除文本、删除正则命中的内容、删除行号范围：delete_text。",
    "15. 格式化文本文件或 JSON：format_text_file。",
    "16. Markdown/TXT 总结后重写：summarize_then_rewrite。",
    "17. Markdown/TXT 生成或更新目录：generate_toc。",
    "18. Markdown/TXT 规范标题层级：normalize_headings。",
    "19. 从 Markdown/TXT 提取行动项、TODO、待办：extract_action_items。",
    "20. 向 Markdown/TXT 追加日报：append_daily_report。",
    "21. 删除 Markdown/TXT 里的答案、解析、参考答案区块：remove_answer_blocks。",
    "22. 把 Markdown/TXT 转换为可执行计划：convert_to_plan。",
    "23. 修改 JSON 字段：json_set_value。",
    "24. 删除 JSON 字段或数组元素：json_delete_key。",
    "25. 设置 .env/.npmrc 等键值配置文件变量：env_set_value。",
    "26. 单文件符号重命名：rename_symbol_in_file；适合变量/函数名精确边界替换。",
    "27. 更新 JS/TS import/export/require 路径：update_imports。",
    "28. 修改单个函数/方法：edit_function；有明确函数名时优先用它。",
    "29. 新增前端组件文件：add_component。",
    "30. 更新组件 props/interface/default props：update_component_props。",
    "31. 根据运行报错或堆栈修复代码：fix_runtime_error。",
    "32. 给函数或指定行添加调试日志：add_logging。",
    "33. 清理 debugger、console.log/debug/trace 等调试语句：remove_debug_code。",
    "34. 更新 JSON/.env/yaml/toml/ini 配置：update_config。",
    "35. 修改代码/配置文件：propose_code_patch；一般自由代码修改优先用它。",
    "36. 修改已有纯文本文件且无法归类时：propose_file_edit。",
    "37. 删除 Word/.docx 中的红字、红色答案、标红答案：docx_remove_red_text。",
    "38. 删除 Word/.docx 中的高亮文字：docx_remove_highlighted_text。",
    "39. 替换 Word/.docx 正文文字：docx_replace_text。",
    "40. 删除 Word/.docx 中匹配文本或正则的整段：docx_delete_paragraphs_matching。",
    "41. 重写 Word/.docx 指定段落：docx_rewrite_paragraph；需要 searchText 或 paragraphIndex。",
    "42. 修改 Word/.docx 标题文字或层级：docx_edit_headings。",
    "43. 修改 Word/.docx 表格单元格：docx_edit_table_cell；需要 tableIndex、row、column、text。",
    "44. 删除 Word/.docx 批注：docx_remove_comments。",
    "45. 接受 Word/.docx 修订：docx_accept_revisions。",
    "46. 生成 Word/.docx 清洁副本：docx_generate_clean_copy。",
    "47. 预览 Word/.docx 文本 diff：docx_preview_text_diff。",
    "48. 校验 Word/.docx 是否可打开：docx_validate_openable。",
    "49. 读取 Excel 工作簿结构和预览：xlsx_read_workbook。",
    "50. 修改 Excel 单元格：xlsx_set_cell；必须有 sheetName/cell/value，缺少时先用 chat 询问。",
    "51. 批量修改 Excel 区域：xlsx_set_range；必须有 startCell/range 和二维 values。",
    "52. 新增 Excel 行：xlsx_add_row；rowData 可为数组或按表头映射的对象。",
    "53. 筛选 Excel 行：xlsx_filter_rows；需要 whereColumn 和 equals/contains/pattern。",
    "54. 删除 Excel 行：xlsx_delete_rows；必须有 rows/startRow/endRow 或 whereColumn 条件，缺少时先用 chat 询问。",
    "55. 修改 Excel 公式：xlsx_update_formula；需要 cell/range 和 formula。",
    "56. 创建 Excel 工作表：xlsx_create_sheet。",
    "57. 重命名 Excel 工作表：xlsx_rename_sheet。",
    "58. 设置 Excel 单元格样式：xlsx_style_cells；适合粗体、颜色、填充、数字格式。",
    "59. 生成 Excel 汇总工作表：xlsx_generate_summary_sheet。",
    "60. 校验 Excel 工作簿：xlsx_validate_workbook。",
    "61. 编辑 CSV 行：csv_edit_rows；支持按条件更新、删除、追加行。",
    "62. 读取 PPT/.pptx 结构和文字预览：pptx_read_deck。",
    "63. 替换 PPT/.pptx 全文幻灯片文字：pptx_replace_text。",
    "64. 替换 PPT/.pptx 指定页文字：pptx_edit_slide_text；需要 slides/searchText/replacement。",
    "65. 删除 PPT/.pptx 幻灯片：pptx_delete_slides。",
    "66. 复制 PPT/.pptx 幻灯片：pptx_duplicate_slide。",
    "67. 重排 PPT/.pptx 幻灯片：pptx_reorder_slides；需要完整页码顺序。",
    "68. 统一 PPT/.pptx 主题、字体、字号、颜色：pptx_apply_theme。",
    "69. 校验 PPT/.pptx 文件：pptx_validate_deck。",
    "70. 读取 PDF 页数、尺寸和文本预览：pdf_read_document。",
    "71. 给 PDF 添加可见批注：pdf_annotate；缺少批注文字时先询问。",
    "72. 删除 PDF 页面：pdf_delete_pages。",
    "73. 遮挡 PDF 指定区域：pdf_redact_area；需要明确 page/x/y/width/height。",
    "74. 抽取 PDF 页面生成新文件：pdf_extract_pages。",
    "75. 合并多个 PDF：pdf_merge_files；需要 paths 至少两个。",
    "76. 旋转 PDF 页面：pdf_rotate_pages。",
    "77. 重排 PDF 页面：pdf_reorder_pages；需要完整页码顺序。",
    "78. 校验 PDF 文件：pdf_validate_document。",
    "79. 读取图片尺寸、格式和元数据概况：image_read_info。",
    "80. 图片缩放：image_resize。",
    "81. 图片裁剪：image_crop。",
    "82. 图片旋转：image_rotate。",
    "83. 图片水平/垂直翻转：image_flip。",
    "84. 图片格式转换：image_convert_format。",
    "85. 图片压缩：image_compress。",
    "86. 图片遮挡敏感区域：image_redact_area；需要明确 left/top/width/height。",
    "87. 图片局部模糊：image_blur_area；需要明确 left/top/width/height。",
    "88. 图片添加文字水印：image_watermark_text。",
    "89. 移除图片 EXIF/ICC 等元数据：image_remove_metadata。",
    "90. 校验图片文件：image_validate_file。",
    "91. 多文件代码/配置重构：multi_file_code_patch；需要明确文件列表 paths。",
    "92. 批量修改前评估范围：batch_edit_plan。",
    "93. 备份文件：backup_file。",
    "94. 回滚刚才或指定文件修改：revert_edit；如果用户说“回滚刚才的修改”，可以不传 path。",
    "95. 校验单个文件是否可打开、可解析或是否损坏：validate_file。",
    "96. 运行项目验证、测试、构建、类型检查：run_validation；只传 script 名，例如 build/test/lint/typecheck。",
    "97. 创建新文本文件：create_file。",
    "68. 重命名文件：rename_file。",
    "69. 普通聊天、解释概念、讨论方案：chat。",
    "",
    "可用工具：",
    JSON.stringify(toolSpecs, null, 2),
  ].join("\n");
}

function buildPlannerUserPrompt(messages, fileContexts) {
  const latestFiles = fileContexts.map((file, index) => ({
    index: index + 1,
    name: file.name,
    path: file.path,
    kind: file.kind,
    hasContent: Boolean(file.content),
  }));
  const conversation = messages
    .slice(-MAX_HISTORY)
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");

  return [
    "最近文件列表：",
    JSON.stringify(latestFiles, null, 2),
    "",
    "最近对话：",
    conversation || "(空)",
    "",
    "请根据以上信息选择 chat、tool 或 plan。只返回 JSON。",
  ]
    .join("\n")
    .slice(0, MAX_PLANNER_CONTEXT_LENGTH);
}

function getPlannerToolSpecs(tools) {
  const list = typeof tools.list === "function" ? tools.list() : [];

  return list
    .filter((tool) => tool?.name && !DISALLOWED_PLANNER_TOOLS.has(tool.name))
    .map((tool) => ({
      name: tool.name,
      label: tool.label ?? tool.name,
      description: tool.description ?? "",
      risk: isHighRiskTool(tool.name) ? "high" : tool.risk ?? "low",
      args: TOOL_ARGUMENT_HINTS[tool.name] ?? {},
    }));
}

function parsePlannerDecision(content) {
  const jsonText = extractJsonObject(content);

  if (!jsonText) {
    return {
      ok: false,
      error: "AI 工具决策没有返回 JSON，请重试。",
    };
  }

  try {
    return {
      ok: true,
      decision: JSON.parse(jsonText),
    };
  } catch {
    return {
      ok: false,
      error: "AI 工具决策 JSON 解析失败，请重试。",
    };
  }
}

function normalizePlannerDecision(decision, tools, fileContexts) {
  const action = normalizeAction(decision?.action);

  if (action === "chat") {
    return {
      ok: true,
      decision: { action: "chat" },
    };
  }

  if (action === "tool") {
    const normalizedStep = normalizePlanStep(
      {
        id: "step1",
        title: decision?.title || decision?.description || decision?.tool || "执行工具",
        tool: decision?.tool ?? decision?.name ?? decision?.toolName,
        args: decision?.args ?? decision?.arguments,
      },
      tools,
      fileContexts,
      0,
    );

    if (!normalizedStep.ok) return normalizedStep;

    return {
      ok: true,
      decision: {
        action: "tool",
        title: normalizedStep.step.title,
        steps: [normalizedStep.step],
      },
    };
  }

  if (action === "plan") {
    const rawSteps = Array.isArray(decision?.steps) ? decision.steps.slice(0, MAX_PLAN_STEPS) : [];

    if (rawSteps.length === 0) {
      return {
        ok: false,
        error: "AI 生成了空计划。",
      };
    }

    const steps = [];

    for (const [index, rawStep] of rawSteps.entries()) {
      const normalizedStep = normalizePlanStep(rawStep, tools, fileContexts, index);

      if (!normalizedStep.ok) return normalizedStep;

      steps.push(normalizedStep.step);
    }

    return {
      ok: true,
      decision: {
        action: "plan",
        title: sanitizeTitle(decision?.title, "多步任务"),
        steps,
      },
    };
  }

  return {
    ok: false,
    error: "AI 工具决策缺少 action。",
  };
}

function normalizePlanStep(rawStep, tools, fileContexts, index) {
  const toolName = String(rawStep?.tool ?? rawStep?.name ?? rawStep?.toolName ?? "").trim();

  if (!toolName || !isPlannerToolAllowed(toolName) || !tools.get(toolName)) {
    return {
      ok: false,
      error: toolName ? `AI 选择了不可用工具：${toolName}` : "AI 没有给出工具名。",
    };
  }

  return {
    ok: true,
    step: {
      id: sanitizeStepId(rawStep?.id, index),
      title: sanitizeTitle(rawStep?.title ?? rawStep?.description, toolName),
      tool: toolName,
      args: hydrateContextualArgs(normalizeArgs(rawStep?.args ?? rawStep?.arguments), fileContexts),
    },
  };
}

function normalizeExecutablePlan(decision) {
  return {
    title: sanitizeTitle(decision.title, decision.action === "tool" ? "执行工具" : "多步任务"),
    steps: decision.steps.slice(0, MAX_PLAN_STEPS),
  };
}

function normalizeAction(action) {
  const value = String(action ?? "").trim().toLowerCase();

  if (["chat", "message", "none", "reply"].includes(value)) return "chat";
  if (["tool", "call_tool", "tool_call", "use_tool"].includes(value)) return "tool";
  if (["plan", "steps", "multi_step", "task"].includes(value)) return "plan";

  return value;
}

function normalizeArgs(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return {};

  const result = {};

  for (const [key, value] of Object.entries(args)) {
    if (["string", "number", "boolean"].includes(typeof value) || value === null) {
      result[key] = value;
    } else if (Array.isArray(value)) {
      result[key] = value.filter((item) => ["string", "number", "boolean"].includes(typeof item));
    }
  }

  return result;
}

function hydrateContextualArgs(args, fileContexts = []) {
  const latestFile = fileContexts.find((file) => file?.path);

  if (!latestFile) return args;

  const result = { ...args };

  for (const key of ["path", "file", "query", "source", "from"]) {
    if (isContextualFileReference(result[key])) {
      result[key] = latestFile.path;
    }
  }

  return result;
}

function resolveStepArgs(args, state) {
  if (Array.isArray(args)) return args.map((item) => resolveStepArgs(item, state));
  if (!args || typeof args !== "object") return resolveStepReference(args, state);

  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [key, resolveStepArgs(value, state)]),
  );
}

function resolveStepReference(value, state) {
  if (typeof value !== "string") return value;

  const match = value.match(/^\$([a-zA-Z0-9_-]+|last)\.(files|paths)$/);

  if (!match) return value;

  const data = match[1] === "last" ? state.lastResult : state.stepResults.get(match[1]);
  const files = extractFilesFromData(data);

  return files.map((file) => file.path).filter(Boolean);
}

function extractFilesFromData(data) {
  if (!data || typeof data !== "object") return [];

  if (Array.isArray(data.files)) return data.files.filter((file) => file?.path);
  if (data.file?.path) return [data.file];

  return [];
}

function compactStateForSummary(state) {
  const result = {};

  for (const [stepId, data] of state.stepResults.entries()) {
    result[stepId] = compactToolData(data);
  }

  return result;
}

function compactToolData(data) {
  if (!data || typeof data !== "object") return data;

  const files = extractFilesFromData(data);

  return {
    file: data.file,
    files: files.slice(0, 12).map((file) => ({
      name: file.name,
      path: file.path,
      extension: file.extension,
      modifiedAt: file.modifiedAt,
    })),
    summary: typeof data.summary === "string" ? data.summary.slice(0, MAX_RESULT_TEXT) : undefined,
    result: typeof data.result === "string" ? data.result.slice(0, MAX_RESULT_TEXT) : undefined,
    findings: Array.isArray(data.findings) ? data.findings.slice(0, 12) : undefined,
    totalMatches: data.totalMatches,
  };
}

function buildPlanResponse({ ok, content, error, plan, logs, toolCalls }) {
  return {
    ok,
    type: "tool_result",
    content,
    error,
    toolCalls,
    agentPlan: {
      title: plan.title,
      steps: plan.steps.map((step) => ({
        id: step.id,
        title: step.title,
        tool: step.tool,
      })),
    },
    agentLogs: logs.map((log) => ({
      id: log.id,
      index: log.index,
      title: log.title,
      tool: log.tool,
      status: log.status,
      message: log.message,
      risk: log.risk,
    })),
  };
}

function extractJsonObject(content) {
  const text = String(content ?? "").trim();

  if (!text) return "";

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;

  if (candidate.startsWith("{") && candidate.endsWith("}")) return candidate;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  if (start >= 0 && end > start) {
    return candidate.slice(start, end + 1);
  }

  return "";
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];

  return messages
    .slice(-MAX_HISTORY)
    .map((message) => {
      const role = message?.role === "assistant" ? "assistant" : message?.role === "user" ? "user" : null;
      const content = sanitizeContent(message?.content);

      return role && content ? { role, content } : null;
    })
    .filter(Boolean);
}

function findLatestUserMessage(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "user") {
      return messages[index];
    }
  }

  return null;
}

function sanitizeContent(content) {
  if (typeof content !== "string") return "";

  return content.trim().slice(0, MAX_CONTENT_LENGTH);
}

function sanitizeTitle(value, fallback) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();

  return text ? text.slice(0, 80) : fallback;
}

function sanitizeStepId(value, index) {
  const text = String(value ?? "")
    .replace(/[^\w-]/g, "")
    .slice(0, 40);

  return text || `step${index + 1}`;
}

function rememberFileContext(fileContexts, data) {
  if (!Array.isArray(fileContexts)) return;

  const files = extractFilesFromData(data);
  const content = typeof data.content === "string" ? data.content.trim() : "";

  for (const file of files) {
    if (!file?.path) continue;

    const context = {
      path: file.path,
      name: file.name ?? file.path,
      kind: file.kind ?? file.extension ?? "file",
      content: files.length === 1 ? content : "",
      updatedAt: Date.now(),
    };
    const existingIndex = fileContexts.findIndex((item) => item.path === context.path);

    if (existingIndex >= 0) {
      fileContexts.splice(existingIndex, 1);
    }

    fileContexts.unshift(context);
  }

  fileContexts.splice(6);
}

function withFileContexts(messages, fileContexts = []) {
  const readableContexts = Array.isArray(fileContexts)
    ? fileContexts.filter((file) => typeof file.content === "string" && file.content.trim())
    : [];

  if (readableContexts.length === 0) return messages;

  return [
    {
      role: "system",
      content: buildFileContextPrompt(readableContexts),
    },
    ...messages,
  ];
}

function buildFileContextPrompt(fileContexts) {
  const blocks = fileContexts.map((file, index) =>
    [
      `文件 ${index + 1}：${file.name}`,
      `路径：${file.path}`,
      `类型：${file.kind}`,
      "内容：",
      "```",
      file.content,
      "```",
    ].join("\n"),
  );

  return [
    "下面是用户最近通过桌宠读取过的文件内容。",
    "回答用户后续问题时可以使用这些内容；除非用户明确要求，不要原样复述大段文件内容。",
    ...blocks,
  ].join("\n\n");
}

function isContextualFileReference(value) {
  return /(?:这个|那个|刚才|刚刚|上面|这份|该)(?:文件|文档|表格|幻灯片|图片|照片|截图)/.test(
    String(value ?? ""),
  );
}

module.exports = {
  createAgentCore,
};
