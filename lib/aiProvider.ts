import { createReadStream } from "node:fs";
import OpenAI from "openai";
import { createAzureResponseText, type AIMessage } from "./azureOpenAI";
import type { DiarizedSegmentInput } from "./chunks";

export type AIProvider = "azure" | "openai" | "ollama" | "lmstudio";

interface OllamaConfig {
  baseURL: string;
  model: string;
}

export function getAIProvider(env: Record<string, string | undefined> = process.env): AIProvider {
  const provider = env.AI_PROVIDER?.trim().toLowerCase() || "azure";
  if (provider !== "azure" && provider !== "openai" && provider !== "ollama" && provider !== "lmstudio") {
    throw new Error("AI_PROVIDER must be azure, openai, ollama, or lmstudio");
  }
  return provider;
}

interface OpenAIConfig {
  apiKey: string;
  model: string;
  transcriptionModel: string;
  baseURL?: string;
}

export function getOpenAIConfig(env: Record<string, string | undefined> = process.env): OpenAIConfig {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OpenAI is not configured. Set OPENAI_API_KEY in .env.local.");
  return {
    apiKey,
    model: env.OPENAI_CHAT_MODEL?.trim() || "gpt-4o-mini",
    transcriptionModel: env.OPENAI_TRANSCRIPTION_MODEL?.trim() || "gpt-4o-mini-transcribe",
    baseURL: env.OPENAI_BASE_URL?.trim() || undefined,
  };
}

export function getOllamaConfig(env: Record<string, string | undefined> = process.env): OllamaConfig {
  const baseURL = (env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434/v1").replace(/\/+$/, "");
  const model = env.OLLAMA_MODEL?.trim() || "qwen3:8b";
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error("OLLAMA_BASE_URL must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("OLLAMA_BASE_URL must use HTTP or HTTPS");
  }
  return { baseURL: url.toString().replace(/\/+$/, ""), model };
}

interface LMStudioConfig {
  baseURL: string;
  model: string;
  apiKey: string;
}

export function getLMStudioConfig(env: Record<string, string | undefined> = process.env): LMStudioConfig {
  const baseURL = (env.LMSTUDIO_BASE_URL?.trim() || "http://127.0.0.1:1234/v1").replace(/\/+$/, "");
  const model = env.LMSTUDIO_MODEL?.trim() || "local-model";
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error("LMSTUDIO_BASE_URL must be a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("LMSTUDIO_BASE_URL must use HTTP or HTTPS");
  }
  return {
    baseURL: url.toString().replace(/\/+$/, ""),
    model,
    apiKey: env.LMSTUDIO_API_KEY?.trim() || "lm-studio",
  };
}

let openAIClient: OpenAI | undefined;
let openAIClientKey: string | undefined;
let ollamaClient: OpenAI | undefined;
let ollamaClientKey: string | undefined;
let lmStudioClient: OpenAI | undefined;
let lmStudioClientKey: string | undefined;

function getOpenAIClient(config: OpenAIConfig): OpenAI {
  const key = `${config.baseURL || "https://api.openai.com/v1"}\n${config.apiKey}`;
  if (!openAIClient || openAIClientKey !== key) {
    openAIClient = new OpenAI({
      apiKey: config.apiKey,
      ...(config.baseURL ? { baseURL: config.baseURL } : {}),
      maxRetries: 0,
    });
    openAIClientKey = key;
  }
  return openAIClient;
}

function getOllamaClient(config: OllamaConfig): OpenAI {
  if (!ollamaClient || ollamaClientKey !== config.baseURL) {
    ollamaClient = new OpenAI({
      baseURL: `${config.baseURL}/`,
      apiKey: "ollama",
      maxRetries: 0,
    });
    ollamaClientKey = config.baseURL;
  }
  return ollamaClient;
}

function getLMStudioClient(config: LMStudioConfig): OpenAI {
  const key = `${config.baseURL}\n${config.apiKey}`;
  if (!lmStudioClient || lmStudioClientKey !== key) {
    lmStudioClient = new OpenAI({
      baseURL: `${config.baseURL}/`,
      apiKey: config.apiKey,
      maxRetries: 0,
    });
    lmStudioClientKey = key;
  }
  return lmStudioClient;
}

function ollamaMessages(messages: AIMessage[]): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  return messages.map(({ role, content }) => {
    if (typeof content === "string") return { role, content };
    if (role === "system") {
      return {
        role,
        content: content
          .map((part) => part.type === "text" ? part.text : "")
          .filter(Boolean)
          .join("\n"),
      };
    }
    return {
      role,
      content: content.map((part) =>
        part.type === "text"
          ? { type: "text" as const, text: part.text }
          : {
              type: "image_url" as const,
              image_url: { url: part.image_url.url, detail: "auto" as const },
            },
      ),
    };
  });
}

function localModelMessages(messages: AIMessage[]): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  return ollamaMessages(messages);
}

async function createLocalResponseText(
  provider: "ollama" | "lmstudio",
  messages: AIMessage[],
  jsonMode: boolean,
): Promise<string> {
  let client: OpenAI;
  let model: string;
  if (provider === "ollama") {
    const config = getOllamaConfig();
    client = getOllamaClient(config);
    model = config.model;
  } else {
    const config = getLMStudioConfig();
    client = getLMStudioClient(config);
    model = config.model;
  }
  const response = await client.chat.completions.create({
    model,
    messages: localModelMessages(messages),
    ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
  });
  const text = response.choices[0]?.message.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error(`${provider === "ollama" ? "Ollama" : "LM Studio"} returned an empty response`);
  }
  return text;
}

async function createOpenAIResponseText(messages: AIMessage[], jsonMode: boolean): Promise<string> {
  const config = getOpenAIConfig();
  const response = await getOpenAIClient(config).chat.completions.create({
    model: config.model,
    messages: localModelMessages(messages),
    ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
  });
  const text = response.choices[0]?.message.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("OpenAI returned an empty response");
  return text;
}

export async function transcribeOpenAIAudio(
  filePath: string,
  known?: { names: string[]; references: string[] },
): Promise<DiarizedSegmentInput[]> {
  const config = getOpenAIConfig();
  const result = await getOpenAIClient(config).audio.transcriptions.create({
    file: createReadStream(filePath),
    model: config.transcriptionModel,
    response_format: "diarized_json",
    chunking_strategy: "auto",
  } as never);
  if (typeof result === "string" || !("segments" in result) || !Array.isArray(result.segments)) {
    throw new Error("OpenAI transcription returned no speaker segments");
  }
  return result.segments.map(({ speaker, start, end, text }) => ({ speaker, start, end, text })) as DiarizedSegmentInput[];
}

export async function createAIResponseText(messages: AIMessage[], jsonMode = false): Promise<string> {
  const provider = getAIProvider();
  if (provider === "azure") return createAzureResponseText(messages, jsonMode);
  if (provider === "openai") return createOpenAIResponseText(messages, jsonMode);
  return createLocalResponseText(provider, messages, jsonMode);
}
