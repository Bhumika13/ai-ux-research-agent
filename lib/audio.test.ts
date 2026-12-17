import { describe, expect, it } from "vitest";
import {
  assertSupportedDuration,
  MAX_AUDIO_SECONDS,
  parseDurationSec,
} from "./audio";
import { getAzureOpenAITranscriptionConfig } from "./azureOpenAI";
import { ProcessingError } from "./processingError";

describe("parseDurationSec", () => {
  it("reads ffmpeg's Duration line", () => {
    expect(parseDurationSec("  Duration: 00:42:10.52, start: 0.000000, bitrate: 128 kb/s")).toBeCloseTo(2530.52);
    expect(parseDurationSec("no duration here")).toBeNull();
  });
});

describe("assertSupportedDuration", () => {
  it("accepts recordings up to 90 minutes and refuses longer ones with a plain message", () => {
    expect(MAX_AUDIO_SECONDS).toBe(90 * 60);
    expect(() => assertSupportedDuration(90 * 60)).not.toThrow();
    expect(() => assertSupportedDuration(90 * 60 + 1)).toThrow(ProcessingError);
    expect(() => assertSupportedDuration(90 * 60 + 1)).toThrow(
      "Recordings longer than 90 minutes aren't supported yet — split the file and upload the parts",
    );
  });
});

describe("Azure audio transcription configuration", () => {
  it("requires a dedicated Azure transcription deployment", () => {
    expect(() => getAzureOpenAITranscriptionConfig({})).toThrow(ProcessingError);
    expect(() => getAzureOpenAITranscriptionConfig({})).toThrow(
      "set AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT in .env.local",
    );
  });

  it("reports missing Azure connection settings as a transcription configuration error", () => {
    expect(() =>
      getAzureOpenAITranscriptionConfig({
        AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT: "audio-deployment",
      }),
    ).toThrow("Azure audio transcription cannot connect");
  });

  it("uses the configured transcription deployment and its optional API version", () => {
    expect(
      getAzureOpenAITranscriptionConfig({
        AZURE_OPENAI_ENDPOINT: "https://resource.openai.azure.com",
        AZURE_OPENAI_API_KEY: "test-key",
        AZURE_OPENAI_API_VERSION: "2025-04-01-preview",
        AZURE_OPENAI_TRANSCRIPTION_API_VERSION: "2025-03-01-preview",
        AZURE_OPENAI_TRANSCRIPTION_DEPLOYMENT: "audio-deployment",
      }),
    ).toEqual({
      endpoint: "https://resource.openai.azure.com",
      apiKey: "test-key",
      apiVersion: "2025-03-01-preview",
      deployment: "audio-deployment",
    });
  });
});
