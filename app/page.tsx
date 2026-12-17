import Link from "next/link";
import { PeopleIcon, MicIcon, ClipboardIcon } from "@/components/icons";
import { ClearDataButton } from "@/components/ClearDataButton";
import { loadParticipantsAndFiles } from "@/lib/participants";

export const dynamic = "force-dynamic";

const project = {
  name: "Banking Onboarding Research",
};

export default async function DashboardPage() {
  const { participants, files } = await loadParticipantsAndFiles();
  const transcripts = files.filter((f) => f.kind !== "table").length;
  const tables = files.filter((f) => f.kind === "table").length;

  const stats = [
    { label: "Participants", value: participants.length, icon: PeopleIcon },
    { label: "Recordings & transcripts", value: transcripts, icon: MicIcon },
    { label: "Surveys & spreadsheets", value: tables, icon: ClipboardIcon },
  ];

  return (
    <main className="mx-auto max-w-4xl px-8 py-10">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-navy-950">Research Dashboard</h1>
          <p className="mt-1 text-sm text-navy-600">Projects</p>
        </div>
        <ClearDataButton />
      </div>

      <div className="mt-6 grid grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-navy-950/5 bg-white p-5 shadow-sm"
          >
            <div className="flex items-start justify-between">
              <p className="text-sm text-navy-600">{stat.label}</p>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-soft text-orange">
                <stat.icon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-semibold text-navy-950">{stat.value}</p>
          </div>
        ))}

        <div className="flex flex-col justify-center rounded-xl bg-mint p-5 text-navy-950 shadow-sm">
          <p className="text-xs font-medium uppercase text-navy-950/60">Focus area</p>
          <p className="mt-1 text-sm font-semibold leading-snug">Onboarding &amp; document upload flow</p>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-medium text-navy-950">{project.name}</h2>
        <p className="mt-2 text-sm text-navy-600">
          Interviews and surveys collected from participants completing the banking
          onboarding flow. Upload the raw research to generate themes, pain points,
          and ask the research agent follow-up questions.
        </p>

        <Link
          href="/upload"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-blue px-4 py-2 text-sm font-medium text-white hover:bg-blue-dark"
        >
          Analyse Research
        </Link>
      </div>
    </main>
  );
}
