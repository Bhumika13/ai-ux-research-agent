import { createReadStream } from "node:fs";
import { AzureOpenAI } from "openai";
import type { DiarizedSegmentInput } from "./chunks";
import { ProcessingError } from "./processingError";

type UserMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

export type AIMessage = {
  role: "system" | "user";
  content: UserMessageContent;
};

interface AzureOpenAIConfig {
  endpoint: string;
  apiKey: string;
  apiVersion: string;
  deployment: string;
}

interface AzureOpenAIConnectionConfig {
  endpoint: string;
  apiKey: string;
  apiVersion: string;
}

function getAzureOpenAIConnectionConfig(
  env: Record<string, string | undefined>,
  apiVersionOverride?: string,
): AzureOpenAIConnectionConfig {
  const rawEndpoint = env.AZURE_OPENAI_ENDPOINT?.trim();
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim();
  if (!rawEndpoint || !apiKey) {
    throw new Error(
      "Azure OpenAI is not configured. Set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY in .env.local.",
    );
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(rawEndpoint);
  } catch {
    throw new Error("AZURE_OPENAI_ENDPOINT must be a valid HTTPS URL.");
  }
  if (endpointUrl.protocol !== "https:") {
    throw new Error("AZURE_OPENAI_ENDPOINT must use HTTPS.");
  }

  const apiVersion =
    apiVersionOverride?.trim() ||
    endpointUrl.searchParams.get("api-version") ||
    "";
  if (!apiVersion) {
    throw new Error(
      "Azure OpenAI API version is missing. Set AZURE_OPENAI_API_VERSION or include api-version in AZURE_OPENAI_ENDPOINT.",
    );
  }

  return {
    endpoint: endpointUrl.origin,
    apiKey,
    apiVersion,
  };
}

export function getAzureOpenAIConfig(
  env: Record<string, string | undefined> = process.env,
): AzureOpenAIConfig {
  const deployment = env.AZURE_OPENAI_CHAT_DEPLOYMENT?.trim();
  if (!deployment) {
    throw new Error(
      "Azure OpenAI is not configured. Set AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_OPENAI_CHAT_DEPLOYMENT in .env.local.",
    );
  }
  return {
    ...getAzureOpenAIConnectionConfig(env, env.AZURE_OPENAI_API_VERSION),
    deployment,
  };
}

interface AzureTranscriptionConfig extends AzureOpenAIConnectionConfig {
  deployment: string;
}

export function getAzureOpenAITranscriptionConfig(
  env: Record<string, string | undefined> = process.env,
): AzureTranscriptionConfig {
  const deployment = env.AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT?.trim();
  if (!deployment) {
    throw new ProcessingError(
      "Azure audio transcription is not configured. Deploy a diarization-capable audio transcription model and set AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT in .env.local.",
    );
  }
  let connection: AzureOpenAIConnectionConfig;
  try {
    connection = getAzureOpenAIConnectionConfig(
      env,
      env.AZURE_OPENAI_TRANSCRIPTION_API_VERSION || env.AZURE_OPENAI_API_VERSION,
    );
  } catch (error) {
    if (error instanceof Error) {
      throw new ProcessingError(`Azure audio transcription cannot connect: ${error.message}`);
    }
    throw error;
  }
  return {
    ...connection,
    deployment,
  };
}

let client: AzureOpenAI | undefined;
let transcriptionClient: AzureOpenAI | undefined;
let transcriptionClientKey: string | undefined;

function getTranscriptionClient(config: AzureTranscriptionConfig): AzureOpenAI {
  const key = `${config.endpoint}\n${config.apiVersion}`;
  if (!transcriptionClient || transcriptionClientKey !== key) {
    transcriptionClient = new AzureOpenAI({
      endpoint: config.endpoint,
      apiKey: config.apiKey,
      apiVersion: config.apiVersion,
    });
    transcriptionClientKey = key;
  }
  return transcriptionClient;
}

export async function transcribeDiarizedAudio(
  filePath: string,
  known?: { names: string[]; references: string[] },
): Promise<DiarizedSegmentInput[]> {
  const config = getAzureOpenAITranscriptionConfig();
  const result = await getTranscriptionClient(config).audio.transcriptions.create({
    file: createReadStream(filePath),
    model: config.deployment,
    response_format: "diarized_json",
    chunking_strategy: "auto",
    ...(known
      ? {
          known_speaker_names: known.names,
          known_speaker_references: known.references,
        }
      : {}),
  });
  if (typeof result === "string" || !("segments" in result) || !Array.isArray(result.segments)) {
    throw new ProcessingError("Azure audio transcription returned no speaker segments");
  }
  return result.segments.map(({ speaker, start, end, text }) => ({ speaker, start, end, text }));
}

export async function createAzureResponseText(
  messages: AIMessage[],
  jsonMode = false,
): Promise<string> {
  const config = getAzureOpenAIConfig();
  client ??= new AzureOpenAI({
    endpoint: config.endpoint,
    apiKey: config.apiKey,
    apiVersion: config.apiVersion,
  });

  const instructions = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .filter((content): content is string => typeof content === "string")
    .join("\n\n");
  const input = messages
    .filter((message) => message.role === "user")
    .map((message) => ({
      role: "user" as const,
      content:
        typeof message.content === "string"
          ? message.content
          : message.content.map((item) =>
              item.type === "text"
                ? { type: "input_text" as const, text: item.text }
                : {
                    type: "input_image" as const,
                    image_url: item.image_url.url,
                    detail: "auto" as const,
                  },
            ),
    }));

  const response = await client.responses.create({
    model: config.deployment,
    instructions,
    input,
    ...(jsonMode ? { text: { format: { type: "json_object" as const } } } : {}),
    store: false,
  });
  return response.output_text;
}
