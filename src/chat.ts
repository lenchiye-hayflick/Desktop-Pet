import { createAiChat, type AiChatMessage, type AiChatToolCall } from "./components/AiChat";
import "./chat.css";

type AiChatResponse = {
  ok: boolean;
  type?: "message" | "tool_result";
  content?: string;
  error?: string;
  model?: string;
  toolCalls?: AiChatToolCall[];
};

type ChatDesktopPetApi = {
  app?: {
    closeWindow(): Promise<boolean>;
  };
  ai?: {
    chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
  };
  agent?: {
    chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
    applyFileEdit(proposalId: string): Promise<AiChatResponse>;
  };
};

const desktopPet = (window as Window & { desktopPet?: ChatDesktopPetApi }).desktopPet;

const chat = createAiChat({
  api: desktopPet?.agent
    ? {
        chat: (messages) => desktopPet.agent?.chat(messages) ?? Promise.resolve({ ok: false, error: "Agent 未接入。" }),
        applyFileEdit: (proposalId) =>
          desktopPet.agent?.applyFileEdit(proposalId) ?? Promise.resolve({ ok: false, error: "Agent 未接入。" }),
      }
    : desktopPet?.ai,
  onClose: () => {
    void desktopPet?.app?.closeWindow();
  },
});

chat.open();
