import { TranscriptReview } from "@/components/TranscriptReview";

export default async function ReviewPage({ params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <TranscriptReview fileId={fileId} />
    </main>
  );
}
