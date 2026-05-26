import { createAiChat, type AiChatMessage } from "./components/AiChat";
import "./chat.css";

type AiChatResponse = {
  ok: boolean;
  content?: string;
  error?: string;
  model?: string;
};

type ChatDesktopPetApi = {
  app?: {
    closeWindow(): Promise<boolean>;
  };
  ai?: {
    chat(messages: AiChatMessage[]): Promise<AiChatResponse>;
  };
};

const desktopPet = (window as Window & { desktopPet?: ChatDesktopPetApi }).desktopPet;

const chat = createAiChat({
  api: desktopPet?.ai,
  onClose: () => {
    void desktopPet?.app?.closeWindow();
  },
});

chat.open();
