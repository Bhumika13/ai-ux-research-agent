import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAIResponseText,
  getAIProvider,
  getLMStudioConfig,
  getOllamaConfig,
  getOpenAIConfig,
} from "./aiProvider";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("AI provider configuration", () => {
  it("uses Azure by default to preserve existing setups", () => {
    vi.stubEnv("AI_PROVIDER", "");
    expect(getAIProvider()).toBe("azure");
  });

  it("selects OpenAI and supplies its chat-model default", () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("OPENAI_CHAT_MODEL", "");
    vi.stubEnv("OPENAI_BASE_URL", "");
    expect(getAIProvider()).toBe("openai");
    expect(getOpenAIConfig()).toEqual({
      apiKey: "test-key",
      model: "gpt-4o-mini",
      transcriptionModel: "gpt-4o-mini-transcribe",
      baseURL: undefined,
    });
  });

  it("selects Ollama and supplies its local defaults", () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "");
    vi.stubEnv("OLLAMA_MODEL", "");
    expect(getAIProvider()).toBe("ollama");
    expect(getOllamaConfig()).toEqual({
      baseURL: "http://127.0.0.1:11434/v1",
      model: "qwen3:8b",
    });
  });

  it("selects LM Studio and supplies its local defaults", () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("LMSTUDIO_BASE_URL", "");
    vi.stubEnv("LMSTUDIO_MODEL", "");
    vi.stubEnv("LMSTUDIO_API_KEY", "");
    expect(getAIProvider()).toBe("lmstudio");
    expect(getLMStudioConfig()).toEqual({
      baseURL: "http://127.0.0.1:1234/v1",
      model: "local-model",
      apiKey: "lm-studio",
    });
  });

  it("rejects unknown provider names and malformed local server URLs", () => {
    vi.stubEnv("AI_PROVIDER", "unknown");
    expect(() => getAIProvider()).toThrow("AI_PROVIDER must be azure, openai, ollama, or lmstudio");
    vi.stubEnv("OLLAMA_BASE_URL", "not a URL");
    expect(() => getOllamaConfig()).toThrow("OLLAMA_BASE_URL must be a valid URL");
    vi.stubEnv("LMSTUDIO_BASE_URL", "not a URL");
    expect(() => getLMStudioConfig()).toThrow("LMSTUDIO_BASE_URL must be a valid URL");
  });
});

describe("createAIResponseText with OpenAI", () => {
  it("uses OpenAI chat completions and requests JSON", async () => {
    vi.stubEnv("AI_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("OPENAI_CHAT_MODEL", "gpt-4o-mini");
    vi.stubEnv("OPENAI_BASE_URL", "");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.openai.com/v1/chat/completions");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: "Return JSON" }],
      });
      return new Response(
        JSON.stringify({ choices: [{ message: { role: "assistant", content: '{"ok":true}' } }] }),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createAIResponseText([{ role: "user", content: "Return JSON" }], true),
    ).resolves.toBe('{"ok":true}');
  });
});

describe("createAIResponseText with LM Studio", () => {
  it("uses the LM Studio OpenAI-compatible endpoint for JSON analysis", async () => {
    vi.stubEnv("AI_PROVIDER", "lmstudio");
    vi.stubEnv("LMSTUDIO_BASE_URL", "http://127.0.0.1:1234/v1");
    vi.stubEnv("LMSTUDIO_MODEL", "qwen/qwen3-8b");
    vi.stubEnv("LMSTUDIO_API_KEY", "");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("http://127.0.0.1:1234/v1/chat/completions");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: "qwen/qwen3-8b",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: "Return JSON" }],
      });
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: "{\"ok\":true}" }, finish_reason: "stop", index: 0 }],
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createAIResponseText([{ role: "user", content: "Return JSON" }], true),
    ).resolves.toBe("{\"ok\":true}");

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("createAIResponseText with Ollama", () => {
  it("uses Ollama chat completions and requests JSON without Azure credentials", async () => {
    vi.stubEnv("AI_PROVIDER", "ollama");
    vi.stubEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("OLLAMA_MODEL", "qwen3:8b");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("http://127.0.0.1:11434/v1/chat/completions");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: "qwen3:8b",
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: "Return JSON" }],
      });
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: "{\"ok\":true}" }, finish_reason: "stop", index: 0 }],
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createAIResponseText([{ role: "user", content: "Return JSON" }], true),
    ).resolves.toBe("{\"ok\":true}");

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
