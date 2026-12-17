import { describe, expect, it } from "vitest";
import { analysisErrorMessage } from "./analysisError";

describe("analysisErrorMessage", () => {
  it("explains TLS certificate-chain failures without exposing low-level error details", () => {
    const error = new Error("Connection error", {
      cause: new TypeError("fetch failed", {
        cause: Object.assign(new Error("self-signed certificate in certificate chain"), {
          code: "SELF_SIGNED_CERT_IN_CHAIN",
        }),
      }),
    });

    expect(analysisErrorMessage(error)).toContain("TLS certificate could not be verified");
    expect(analysisErrorMessage(error)).toContain("NODE_EXTRA_CA_CERTS");
    expect(analysisErrorMessage(error)).not.toContain("SELF_SIGNED_CERT_IN_CHAIN");
  });

  it("returns a safe Azure troubleshooting message for other failures", () => {
    delete process.env.AI_PROVIDER;
    expect(analysisErrorMessage(new Error("Connection error"))).toBe(
      "Analysis failed. Check the Azure OpenAI endpoint, deployment, and network connection, then try again.",
    );
  });

  it("explains how to replace a rejected OpenAI API key", () => {
    process.env.AI_PROVIDER = "openai";
    try {
      expect(analysisErrorMessage(Object.assign(new Error("Incorrect API key provided"), {
        code: "invalid_api_key",
      }))).toBe(
        "OpenAI rejected the API key. Replace OPENAI_API_KEY in .env.local with a valid key, then restart the dev server.",
      );
    } finally {
      delete process.env.AI_PROVIDER;
    }
  });

  it("uses OpenAI-specific guidance for other failures", () => {
    process.env.AI_PROVIDER = "openai";
    try {
      expect(analysisErrorMessage(new Error("Connection error"))).toBe(
        "OpenAI could not complete the request. Check OPENAI_API_KEY, OPENAI_CHAT_MODEL, and your network connection, then try again.",
      );
    } finally {
      delete process.env.AI_PROVIDER;
    }
  });

  it("explains how to resolve a local Ollama connection refusal", () => {
    process.env.AI_PROVIDER = "ollama";
    try {
      expect(analysisErrorMessage(Object.assign(new Error("fetch failed"), { code: "ECONNREFUSED" }))).toBe(
        "Cannot connect to Ollama. Start its local server, make sure a model is loaded, and try again.",
      );
    } finally {
      delete process.env.AI_PROVIDER;
    }
  });

  it("names LM Studio when its local server is unavailable", () => {
    process.env.AI_PROVIDER = "lmstudio";
    try {
      expect(analysisErrorMessage(Object.assign(new Error("fetch failed"), { code: "ECONNREFUSED" }))).toBe(
        "Cannot connect to LM Studio. Start its local server, make sure a model is loaded, and try again.",
      );
    } finally {
      delete process.env.AI_PROVIDER;
    }
  });
});
