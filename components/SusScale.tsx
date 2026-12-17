import { SUS_BANDS, susBand, type SusBandLabel } from "@/lib/sus";
import type { SusScore } from "@/lib/types";

interface SusScaleProps {
  scores: SusScore[];
  caption?: string;
}

const INDUSTRY_BENCHMARK = 68;
const SMALL_SAMPLE = 10;
const TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

// Adjective ratings, placed in the gaps between the number circles so their
// dots never sit on a number. "Best imaginable" sits just past the 100 circle.
const ADJECTIVES = [
  { label: "Worst imaginable", at: 25, color: "bg-red-500" },
  { label: "Poor", at: 35, color: "bg-orange" },
  { label: "OK", at: 55, color: "bg-yellow-400" },
  { label: "Good", at: 75, color: "bg-blue" },
  { label: "Excellent", at: 85, color: "bg-green-600" },
  { label: "Best imaginable", at: 100, color: "bg-purple-500", nudge: "1.9rem" },
];

// Positions an adjective marker, nudged right past a circle when needed.
const adjectiveAt = (a: (typeof ADJECTIVES)[number]) =>
  "nudge" in a ? { left: `calc(100% + ${a.nudge})` } : at(a.at);

// Acceptability ranges share their boundaries with SUS_BANDS so the arrows,
// the callout and the participant table always agree.
const ACCEPTABILITY: Record<SusBandLabel, { label: string; bg: string; text: string }> = {
  Poor: { label: "Needs serious improvement", bg: "bg-red-500", text: "text-red-500" },
  OK: { label: "Needs improvement", bg: "bg-orange", text: "text-orange" },
  Good: { label: "Good", bg: "bg-blue", text: "text-blue" },
  Excellent: { label: "Excellent", bg: "bg-green-600", text: "text-green-600" },
};

const at = (n: number) => ({ left: `${Math.min(100, Math.max(0, n))}%` });
const formatScore = (score: number) => Number.isInteger(score) ? String(score) : score.toFixed(1);

function Arrowhead({ side, textColor }: { side: "left" | "right"; textColor: string }) {
  return (
    <span
      className={`absolute top-1/2 h-0 w-0 -translate-y-1/2 border-y-[5px] border-y-transparent ${textColor} ${
        side === "left" ? "left-0 border-r-[8px] border-r-current" : "right-0 border-l-[8px] border-l-current"
      }`}
      aria-hidden
    />
  );
}

// The average SUS score on a 0-100 scale, with adjective ratings and
// acceptability ranges underneath.
export function SusScale({ scores, caption }: SusScaleProps) {
  if (scores.length === 0) return null;
  const average = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
  const displayedAverage = formatScore(average);
  const band = susBand(average);
  const comparison =
    average > INDUSTRY_BENCHMARK ? "above" : average < INDUSTRY_BENCHMARK ? "below" : "at";
  const ranges = SUS_BANDS.map((b, i) => ({
    band: b.label,
    min: i === 0 ? 0 : SUS_BANDS[i - 1].max,
    max: b.max,
  }));

  return (
    <figure>
      <p className="text-sm text-navy-950">
        The average SUS score of <span className="font-bold">{displayedAverage}</span> is {comparison} the
        industry benchmark of {INDUSTRY_BENCHMARK}, rated{" "}
        <span className={`font-bold ${ACCEPTABILITY[band].text}`}>{band}</span>.
      </p>

      <div className="overflow-x-auto">
        <div className="mx-auto mt-4 min-w-[40rem] pl-12 pr-20">
          <div className="relative">
            {/* Callout: band label above a bubble pointing at the average. */}
            <div className="relative h-28">
              <div
                className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center"
                style={at(average)}
              >
                <span className="rounded border border-navy-950/15 bg-white px-3 py-1 text-xs font-semibold text-navy-950 shadow-sm">
                  {band}
                </span>
                <span
                  className={`mt-2 flex h-14 w-14 items-center justify-center rounded-full text-base font-bold text-white ${ACCEPTABILITY[band].bg}`}
                >
                  {displayedAverage}
                </span>
                <span
                  className={`h-0 w-0 border-x-[7px] border-t-[9px] border-x-transparent border-t-current ${ACCEPTABILITY[band].text}`}
                  aria-hidden
                />
              </div>
            </div>

            {/* Number row, with a small dot wherever an adjective sits. */}
            <div className="relative mt-1 h-12">
              {TICKS.map((tick) => (
                <span
                  key={tick}
                  className="absolute top-0 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-full border border-navy-950/15 bg-white text-sm font-semibold text-navy-950"
                  style={at(tick)}
                >
                  {tick}
                </span>
              ))}
              {ADJECTIVES.map((a) => (
                <span
                  key={a.label}
                  className={`absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white ${a.color}`}
                  style={adjectiveAt(a)}
                  aria-hidden
                />
              ))}
            </div>

            {/* Adjective markers: dotted stem down to a labelled dot. */}
            <div className="relative h-20">
              {ADJECTIVES.map((a) => (
                <div
                  key={a.label}
                  className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                  style={adjectiveAt(a)}
                >
                  <span className="h-8 border-l border-dotted border-navy-300" aria-hidden />
                  <span className={`h-4 w-4 rounded-full ${a.color}`} aria-hidden />
                  <span className="mt-1 whitespace-nowrap text-[10px] font-semibold text-navy-950">
                    {a.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Acceptability ranges as double-headed arrows. */}
            <div className="relative mt-2 h-10">
              {ranges.map((r) => (
                <div
                  key={r.band}
                  className="absolute top-0 px-0.5"
                  style={{ left: `${r.min}%`, width: `${r.max - r.min}%` }}
                >
                  <div className="relative h-2.5">
                    <div
                      className={`absolute inset-x-1 top-1/2 h-0.5 -translate-y-1/2 ${ACCEPTABILITY[r.band].bg}`}
                    />
                    <Arrowhead side="left" textColor={ACCEPTABILITY[r.band].text} />
                    <Arrowhead side="right" textColor={ACCEPTABILITY[r.band].text} />
                  </div>
                  <p className="mt-1 text-center text-[10px] font-semibold leading-tight text-navy-950">
                    {ACCEPTABILITY[r.band].label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <figcaption className="mt-3 text-[11px] italic text-navy-600">
        {caption ?? (
          <>
            {scores.length === 1
              ? "SUS score of 1 participant"
              : `Average of ${scores.length} participants' SUS scores`}{" "}
            (10-item questionnaire, 0-100).
            {scores.length < SMALL_SAMPLE &&
              " With a small sample, these scores are indicative only and should be interpreted with caution."}
          </>
        )}
      </figcaption>
    </figure>
  );
}
