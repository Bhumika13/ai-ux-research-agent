import { UploadWorkspace } from "@/components/UploadWorkspace";

export default function UploadPage() {
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-2xl font-semibold text-navy-950">Upload Research</h1>
      <p className="mt-1 text-sm text-navy-600">
        Set up the study, add each participant&apos;s files, and review transcripts before analysis.
      </p>
      <UploadWorkspace />
    </main>
  );
}
