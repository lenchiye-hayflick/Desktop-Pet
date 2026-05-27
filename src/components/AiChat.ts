export type AiChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AiChatToolCall = {
  id: string;
  name: string;
  label?: string;
  status: "running" | "success" | "error";
  args?: unknown;
  message?: string;
  result?: unknown;
};

export type AiChatAgentPlan = {
  title: string;
  steps: Array<{
    id: string;
    title: string;
    tool: string;
  }>;
};

export type AiChatAgentLog = {
  id: string;
  index: number;
  title: string;
  tool: string;
  status: "running" | "success" | "error" | "paused";
  message: string;
  risk?: "low" | "medium" | "high";
};

type AiChatFileEditProposal = {
  id: string;
  action: "edit" | "create" | "rename" | "binary_edit" | "binary_create" | "multi_edit";
  status: "pending" | "applied" | "expired";
  path: string;
  targetPath?: string;
  fileName?: string;
  newFileName?: string;
  instruction?: string;
  diff: string;
  expiresAt?: number;
};

type AiChatResponse = {
  ok: boolean;
  type?: "message" | "tool_result";
  content?: string;
  error?: string;
  model?: string;
  toolCalls?: AiChatToolCall[];
  agentPlan?: AiChatAgentPlan;
  agentLogs?: AiChatAgentLog[];
};

type AiChatApi = {
  chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
  applyFileEdit?(proposalId: string): Promise<AiChatResponse>;
};

type AiChatNodes = {
  root: HTMLElement;
  close: HTMLButtonElement;
  messages: HTMLElement;
  form: HTMLFormElement;
  input: HTMLInputElement;
  send: HTMLButtonElement;
};

type AiChatOptions = {
  api?: AiChatApi;
  onSay?: (text: string) => void;
  onReact?: () => void;
  onClose?: () => void;
};

const MAX_HISTORY = 12;

export class AiChat {
  private readonly nodes: AiChatNodes;
  private readonly messages: AiChatMessage[] = [];
  private pending = false;

  constructor(nodes: AiChatNodes, private readonly options: AiChatOptions = {}) {
    this.nodes = nodes;
    this.setup();
  }

  open() {
    this.nodes.root.hidden = false;
    this.nodes.input.focus();
  }

  close() {
    if (this.options.onClose) {
      this.options.onClose();
      return;
    }

    this.nodes.root.hidden = true;
  }

  toggle() {
    if (this.nodes.root.hidden) {
      this.open();
      return;
    }

    this.close();
  }

  private setup() {
    this.nodes.close.addEventListener("click", () => {
      this.close();
    });

    this.nodes.form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.sendCurrentMessage();
    });

    this.renderEmptyState();
  }

  private async sendCurrentMessage() {
    if (this.pending) return;

    const content = this.nodes.input.value.trim();
    if (!content) return;

    if (!this.options.api) {
      this.appendLocalMessage("assistant", "AI 模块没有接上。");
      return;
    }

    this.nodes.input.value = "";
    this.appendMessage({ role: "user", content });
    this.setPending(true);

    const thinkingNode = this.appendLocalMessage("assistant", "思考中...");

    try {
      const response = await this.options.api.chat(this.messages.slice(-MAX_HISTORY));

      thinkingNode.remove();

      if (response.toolCalls?.length) {
        response.toolCalls.forEach((toolCall) => {
          this.appendToolCall(toolCall);
        });
      }

      if (response.agentLogs?.length) {
        this.appendAgentLogs(response.agentLogs, response.agentPlan);
      }

      if (!response.ok || !response.content) {
        const error = response.error ?? "AI 暂时没有回话。";
        this.appendLocalMessage("assistant", error);
        this.options.onSay?.(error);
        return;
      }

      this.appendMessage({ role: "assistant", content: response.content });
      this.options.onSay?.(response.content);
      this.options.onReact?.();
    } finally {
      this.setPending(false);
    }
  }

  private appendMessage(message: AiChatMessage) {
    this.messages.push(message);

    if (this.messages.length > MAX_HISTORY) {
      this.messages.splice(0, this.messages.length - MAX_HISTORY);
    }

    return this.appendLocalMessage(message.role, message.content);
  }

  private appendLocalMessage(role: AiChatMessage["role"], content: string) {
    this.removeEmptyState();

    const item = document.createElement("div");
    item.className = `ai-chat-message ai-chat-message-${role}`;
    item.textContent = content;
    this.nodes.messages.append(item);
    this.nodes.messages.scrollTop = this.nodes.messages.scrollHeight;

    return item;
  }

  private appendToolCall(toolCall: AiChatToolCall) {
    const proposal = getFileEditProposal(toolCall.result);

    if (!proposal || proposal.status !== "pending") {
      return null;
    }

    this.removeEmptyState();

    const item = document.createElement("div");
    const title = document.createElement("strong");

    item.className = `ai-chat-tool-call ai-chat-tool-call-${toolCall.status}`;
    title.textContent = "文件修改提案";
    item.append(title, this.renderFileEditProposal(proposal));

    this.nodes.messages.append(item);
    this.nodes.messages.scrollTop = this.nodes.messages.scrollHeight;

    return item;
  }

  private appendAgentLogs(logs: AiChatAgentLog[], plan?: AiChatAgentPlan) {
    this.removeEmptyState();

    const item = document.createElement("div");
    const title = document.createElement("div");
    const list = document.createElement("ol");

    item.className = "ai-chat-agent-log";
    title.className = "ai-chat-agent-log-title";
    title.textContent = plan?.title ? `任务：${plan.title}` : "任务执行";
    list.className = "ai-chat-agent-log-list";

    logs.forEach((log) => {
      const row = document.createElement("li");
      const badge = document.createElement("span");
      const text = document.createElement("span");

      row.className = `ai-chat-agent-log-row ai-chat-agent-log-row-${log.status}`;
      badge.className = "ai-chat-agent-log-badge";
      badge.textContent = formatAgentLogStatus(log.status);
      text.textContent = `${log.title}：${trimAgentLogMessage(log.message)}`;
      row.append(badge, text);
      list.append(row);
    });

    item.append(title, list);
    this.nodes.messages.append(item);
    this.nodes.messages.scrollTop = this.nodes.messages.scrollHeight;

    return item;
  }

  private renderFileEditProposal(proposal: AiChatFileEditProposal) {
    const wrapper = document.createElement("div");
    const meta = document.createElement("div");
    const diff = document.createElement("pre");

    wrapper.className = "ai-chat-file-edit";
    meta.className = "ai-chat-file-edit-meta";
    meta.textContent = formatFileEditProposalMeta(proposal);
    diff.className = "ai-chat-file-edit-diff";
    diff.textContent = proposal.diff || "没有可展示的 diff。";
    wrapper.append(meta, diff);

    if (proposal.status === "pending") {
      const actions = document.createElement("div");
      const apply = document.createElement("button");
      const cancel = document.createElement("button");

      actions.className = "ai-chat-file-edit-actions";
      apply.type = "button";
      apply.textContent = "确认执行";
      apply.disabled = !this.options.api?.applyFileEdit;
      cancel.type = "button";
      cancel.textContent = "暂不执行";

      apply.addEventListener("click", () => {
        void this.confirmFileEditProposal(proposal.id, apply, cancel);
      });

      cancel.addEventListener("click", () => {
        apply.disabled = true;
        cancel.disabled = true;
        cancel.textContent = "已取消";
      });

      actions.append(apply, cancel);
      wrapper.append(actions);
    }

    return wrapper;
  }

  private async confirmFileEditProposal(proposalId: string, applyButton: HTMLButtonElement, cancelButton: HTMLButtonElement) {
    if (!this.options.api?.applyFileEdit) return;

    applyButton.disabled = true;
    cancelButton.disabled = true;
    applyButton.textContent = "执行中...";

    try {
      const response = await this.options.api.applyFileEdit(proposalId);

      if (response.content) {
        this.appendMessage({ role: "assistant", content: response.content });
        this.options.onSay?.(response.content);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      this.appendLocalMessage("assistant", `确认执行失败：${message}`);
    } finally {
      applyButton.textContent = "已提交";
    }
  }

  private renderEmptyState() {
    const item = document.createElement("div");
    item.className = "ai-chat-empty";
    item.textContent = "想聊什么？";
    this.nodes.messages.append(item);
  }

  private removeEmptyState() {
    this.nodes.messages.querySelector(".ai-chat-empty")?.remove();
  }

  private setPending(pending: boolean) {
    this.pending = pending;
    this.nodes.send.disabled = pending;
    this.nodes.input.disabled = pending;
  }
}

function getFileEditProposal(result: unknown): AiChatFileEditProposal | null {
  if (!result || typeof result !== "object") return null;

  const proposal = (result as { proposal?: unknown }).proposal;

  if (!proposal || typeof proposal !== "object") return null;

  const candidate = proposal as Partial<AiChatFileEditProposal>;

  if (!candidate.id || !candidate.action || !candidate.path || typeof candidate.diff !== "string") {
    return null;
  }

  return {
    id: String(candidate.id),
    action: candidate.action,
    status: candidate.status ?? "pending",
    path: String(candidate.path),
    targetPath: candidate.targetPath ? String(candidate.targetPath) : "",
    fileName: candidate.fileName ? String(candidate.fileName) : "",
    newFileName: candidate.newFileName ? String(candidate.newFileName) : "",
    instruction: candidate.instruction ? String(candidate.instruction) : "",
    diff: candidate.diff,
    expiresAt: typeof candidate.expiresAt === "number" ? candidate.expiresAt : undefined,
  };
}

function formatFileEditProposalMeta(proposal: AiChatFileEditProposal) {
  if (proposal.action === "rename") {
    return `${proposal.path} -> ${proposal.targetPath}`;
  }

  const actionText =
    proposal.action === "create" || proposal.action === "binary_create"
      ? "创建"
      : proposal.action === "multi_edit"
        ? "多文件修改"
        : "修改";
  const expireText = proposal.expiresAt ? `，${formatExpireTime(proposal.expiresAt)} 前有效` : "";

  return `${actionText}：${proposal.path}${expireText}`;
}

function formatExpireTime(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatAgentLogStatus(status: AiChatAgentLog["status"]) {
  const map: Record<AiChatAgentLog["status"], string> = {
    running: "执行中",
    success: "完成",
    error: "失败",
    paused: "待确认",
  };

  return map[status] ?? status;
}

function trimAgentLogMessage(message: string) {
  const text = String(message ?? "").replace(/\s+/g, " ").trim();

  return text.length > 120 ? `${text.slice(0, 120)}...` : text;
}

export function createAiChat(options: AiChatOptions = {}) {
  const root = document.querySelector<HTMLElement>("#ai-chat");
  const close = document.querySelector<HTMLButtonElement>("#ai-chat-close");
  const messages = document.querySelector<HTMLElement>("#ai-chat-messages");
  const form = document.querySelector<HTMLFormElement>("#ai-chat-form");
  const input = document.querySelector<HTMLInputElement>("#ai-chat-input");
  const send = document.querySelector<HTMLButtonElement>("#ai-chat-send");

  if (!root || !close || !messages || !form || !input || !send) {
    throw new Error("AI chat nodes are missing.");
  }

  return new AiChat(
    {
      root,
      close,
      messages,
      form,
      input,
      send,
    },
    options,
  );
}
