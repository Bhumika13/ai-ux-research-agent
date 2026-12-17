import { describe, expect, it } from "vitest";
import { getAzureOpenAIConfig } from "./azureOpenAI";

describe("getAzureOpenAIConfig", () => {
  it("extracts the Azure resource endpoint and API version from a Responses URL", () => {
    expect(
      getAzureOpenAIConfig({
        AZURE_OPENAI_ENDPOINT:
          "https://resource.cognitiveservices.azure.com/openai/responses?api-version=2025-04-01-preview",
        AZURE_OPENAI_API_KEY: "test-key",
        AZURE_OPENAI_CHAT_DEPLOYMENT: "chat-deployment",
      }),
    ).toEqual({
      endpoint: "https://resource.cognitiveservices.azure.com",
      apiKey: "test-key",
      apiVersion: "2025-04-01-preview",
      deployment: "chat-deployment",
    });
  });

  it("accepts an explicit API version with a root resource endpoint", () => {
    expect(
      getAzureOpenAIConfig({
        AZURE_OPENAI_ENDPOINT: "https://resource.openai.azure.com",
        AZURE_OPENAI_API_KEY: "test-key",
        AZURE_OPENAI_API_VERSION: "2025-04-01-preview",
        AZURE_OPENAI_CHAT_DEPLOYMENT: "chat-deployment",
      }).apiVersion,
    ).toBe("2025-04-01-preview");
  });

  it("reports missing connection settings without exposing secrets", () => {
    expect(() => getAzureOpenAIConfig({})).toThrow(
      "Set AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_OPENAI_CHAT_DEPLOYMENT",
    );
  });

  it("rejects non-HTTPS endpoints", () => {
    expect(() =>
      getAzureOpenAIConfig({
        AZURE_OPENAI_ENDPOINT: "http://resource.openai.azure.com",
        AZURE_OPENAI_API_KEY: "test-key",
        AZURE_OPENAI_API_VERSION: "2025-04-01-preview",
        AZURE_OPENAI_CHAT_DEPLOYMENT: "chat-deployment",
      }),
    ).toThrow("must use HTTPS");
  });
});
