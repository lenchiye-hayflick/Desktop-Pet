export type AiChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type AiChatResponse = {
  ok: boolean;
  content?: string;
  error?: string;
  model?: string;
};

type AiChatApi = {
  chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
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
