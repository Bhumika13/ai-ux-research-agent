function errorDetails(error: unknown): { codes: string[]; messages: string[] } {
  const codes: string[] = [];
  const messages: string[] = [];
  const seen = new Set<object>();
  let current: unknown = error;

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if ("code" in current && typeof current.code === "string") codes.push(current.code);
    if (current instanceof Error) {
      messages.push(current.message.toLowerCase());
      current = current.cause;
    } else {
      current = "cause" in current ? current.cause : null;
    }
  }

  return { codes, messages };
}

export function analysisErrorMessage(error: unknown): string {
  const { codes, messages } = errorDetails(error);
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "azure";
  const localModelName = provider === "lmstudio" ? "LM Studio" : "Ollama";
  if (
    codes.includes("invalid_api_key") ||
    messages.some((message) => /invalid api key|incorrect api key/i.test(message))
  ) {
    return provider === "openai"
      ? "OpenAI rejected the API key. Replace OPENAI_API_KEY in .env.local with a valid key, then restart the dev server."
      : "The AI provider rejected its API key. Check your provider's key setting in .env.local, then restart the dev server.";
  }
  if (
    codes.some((code) => /CERT|TLS|SSL/.test(code)) ||
    messages.some((message) => /self-signed certificate|certificate.*(chain|verify)|unable to verify/i.test(message))
  ) {
    const service = provider === "ollama" || provider === "lmstudio"
      ? localModelName
      : provider === "openai" ? "OpenAI" : "Azure OpenAI";
    return `Could not securely connect to ${service} because the TLS certificate could not be verified. If you are on a managed network, ask IT for its trusted proxy certificate and configure Node.js with NODE_EXTRA_CA_CERTS. Do not disable TLS certificate checks.`;
  }
  if ((provider === "ollama" || provider === "lmstudio") && codes.includes("ECONNREFUSED")) {
    return `Cannot connect to ${localModelName}. Start its local server, make sure a model is loaded, and try again.`;
  }
  if (provider === "ollama" || provider === "lmstudio") {
    return `${localModelName} could not complete the request. Check that its server is running, the configured model is loaded, and your computer has enough memory, then try again.`;
  }
  if (provider === "openai") {
    return "OpenAI could not complete the request. Check OPENAI_API_KEY, OPENAI_CHAT_MODEL, and your network connection, then try again.";
  }
  return "Analysis failed. Check the Azure OpenAI endpoint, deployment, and network connection, then try again.";
}
