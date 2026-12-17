import { AskAgent } from "@/components/AskAgent";

export default function AskPage() {
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-2xl font-semibold text-navy-950">Ask the Agent</h1>
      <p className="mt-1 text-sm text-navy-600">
        Ask follow-up questions about the research and watch the agent work.
      </p>
      <AskAgent />
    </main>
  );
}
