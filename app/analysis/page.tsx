import { AnalysisRunner } from "@/components/AnalysisRunner";
import { ManualSusPending, ManualSusSummary } from "@/components/ManualSusSummary";
import { loadParticipantsAndFiles } from "@/lib/participants";

export default async function AnalysisPage() {
  const { files } = await loadParticipantsAndFiles();
  const hasManualWorkbook = files.some(
    (file) => file.filename.toLowerCase() === "sdis nsg_ ut1 notetaking scrab.xlsx",
  );
  const hasSusQuestionnaire = files.some(
    (file) => file.kind === "table" && /SUS\s*\(SDIS\)/i.test(file.tableText ?? ""),
  );

  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-2xl font-semibold text-navy-950">AI Analysis</h1>
      <p className="mt-1 text-sm text-navy-600">
        Your research agent is analyzing the uploaded documents.
      </p>
      {hasManualWorkbook && <ManualSusSummary />}
      {!hasManualWorkbook && hasSusQuestionnaire && <ManualSusPending />}
      <AnalysisRunner />
    </main>
  );
}
