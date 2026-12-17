import { IssueReportCard } from "./IssueReportCard";

const ISSUES = [
  {
    category: "Filtering",
    classification: "Workflow interaction" as const,
    participantCount: "4/5 sessions",
    title: "Filtering takes too many steps to narrow down to one competition.",
    observations: [
      "Participants described needing several filter selections and clicks before reaching the result they wanted.",
      "Participants 1 and 3 wanted to type into filter choices instead of scrolling through long lists.",
    ],
    quotes: [
      {
        text: "I need to go through 6 steps to get to results (referring to filters). That to me is a lot.",
        attribution: "SEQ 3 · Participant 3 (SAR parent · Canoeing)",
      },
      {
        text: "Because I need to filter. No choice la, there’s so many schools playing at the same date same time.",
        attribution: "SEQ 6 · Participant 2 (Non-SAR parent · Rugby)",
      },
      {
        text: "Reason because still got to click a lot of different one (referring to filters).",
        attribution: "SEQ 5–6 · Participant 5 (Coach)",
      },
    ],
    recommendations: [
      "Allow users to type to search within Sport, Competition, and School filters.",
      "Keep applied filters when users return to results or check another match.",
    ],
  },
  {
    category: "Finding past results",
    classification: "Information architecture" as const,
    participantCount: "2/5 sessions",
    title:
      "When searching for results from a past competition, users do not reach for the date filter intuitively.",
    observations: [
      "Participant 1 left the date filter blank while looking for a past result, even after selecting other filters.",
      "Participant 2 said they would use the date to find yesterday’s competition; the session note says this was not their intuitive first step.",
    ],
    quotes: [
      {
        text: "Sometimes the date don’t click in my head.",
        attribution: "Participant 1 (SAR parent · Canoeing)",
      },
      {
        text: "I will probably choose the date.",
        attribution: "Participant 2 (Non-SAR parent · Rugby)",
      },
    ],
    recommendations: [
      "Make the date filter more prominent when users are viewing past results.",
      "Offer clear date shortcuts such as Today, Yesterday, and Choose dates.",
    ],
  },
  {
    category: "Terminology",
    classification: "Information architecture" as const,
    participantCount: "3/5 sessions",
    title:
      "When navigating competition details, users do not consistently understand NSG grouping terms.",
    observations: [
      "Participants asked whether Competition meant a division and whether Group referred to a division or a league.",
      "Participant 3 did not understand what “10 events” represented and said first-time parents would need to make sense of insider terminology.",
    ],
    quotes: [
      {
        text: "What do you mean by group? A div, b div, c div? Oh, or is it the league.",
        attribution: "Participant 1 (SAR parent · Canoeing)",
      },
      {
        text: "I don’t know what is 10 events.",
        attribution: "Participant 3 (SAR parent · Canoeing)",
      },
    ],
    recommendations: [
      "Use explicit labels such as Division instead of ambiguous Competition or Group labels where appropriate.",
      "Explain event counts and grouping terms inline, using language familiar to parents and first-time visitors.",
    ],
  },
  {
    category: "Match details",
    classification: "Information architecture" as const,
    participantCount: "1/5 sessions",
    title:
      "When opening a specific match, users can confuse the event schedule time with the match start time.",
    observations: [
      "Participant 3 compared a 10am schedule entry with a 2pm match detail and was unsure which time applied to their child’s match.",
      "The participant wanted the action label to make clear that it opens a specific school’s schedule.",
    ],
    quotes: [
      {
        text: "The next page tells me it’s at 2pm, but this one tells me 10am.",
        attribution: "Participant 3 (SAR parent · Canoeing)",
      },
    ],
    recommendations: [
      "Distinguish event or session start time from the specific match start time in labels.",
      "Show the specific schools, match time, venue, and court together before users open the detail view.",
    ],
  },
  {
    category: "Venue information",
    classification: "Information architecture" as const,
    participantCount: "1/5 sessions",
    title:
      "When planning a visit, users need a full venue address to distinguish nearby locations.",
    observations: [
      "Participant 1 found the venue name useful but noted that similarly named venues can be close to one another.",
    ],
    quotes: [
      {
        text: "If can indicate the address that’ll be good.",
        attribution: "Participant 1 (SAR parent · Canoeing)",
      },
    ],
    recommendations: [
      "Include the full street address with the venue name and provide a map link when available.",
    ],
  },
  {
    category: "Result updates",
    classification: "Business logic issue" as const,
    participantCount: "3/5 sessions",
    title:
      "When a match is complete but its result is pending, users do not know when to expect an update.",
    observations: [
      "Participants expected completed matches to show a score and asked how quickly results are uploaded.",
      "Participant 4 said track-and-field events or results were sometimes difficult to find or not yet updated.",
    ],
    quotes: [
      {
        text: "If it’s yesterday and this is instant results then… I expect once the match ends, the results are there.",
        attribution: "Participant 3 (SAR parent · Canoeing)",
      },
      {
        text: "If they played yesterday I’d expect results to be out the following day.",
        attribution: "Participant 4 (Parent · Track and field)",
      },
    ],
    recommendations: [
      "Explain what Pending means and show the last-updated time for results.",
      "Set and communicate an expected publication timeframe for completed matches.",
    ],
  },
  {
    category: "Livestream discovery",
    classification: "Information architecture" as const,
    participantCount: "2/5 sessions",
    title:
      "When users cannot attend a competition, they do not have one reliable place to find livestreams.",
    observations: [
      "Participant 1 wanted to follow competitions remotely but did not know when a livestream was available.",
      "Participant 5 said links are shared across channels and may be difficult for parents and coaches to locate.",
    ],
    quotes: [
      {
        text: "We don’t even know whether there is a live.",
        attribution: "Participant 5 (Coach / convenor)",
      },
    ],
    recommendations: [
      "Provide a central livestream listing with the sport, competition, match time, and link.",
      "Show a clear status when a competition has no livestream available.",
    ],
  },
];

export function ParticipantSessionHighlights() {
  return (
    <section className="rounded-xl border border-navy-950/5 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-navy-600">
          Key issue reports from participant sessions
        </h2>
        <p className="mt-2 text-sm leading-6 text-navy-600">
          Manual synthesis of five uploaded session sheets. Participant counts show how many
          sessions documented each issue; they are not estimates of prevalence across all NSG users.
        </p>
      </div>
      <div className="mt-5 space-y-4">
        {ISSUES.map((issue) => (
          <IssueReportCard
            key={issue.category}
            {...issue}
          />
        ))}
      </div>
      <p className="mt-4 text-xs leading-5 text-navy-600">
        Quotations are taken from the session notes; participant roles follow the workbook context.
        Task ratings are included only where recorded in the source.
      </p>
    </section>
  );
}
