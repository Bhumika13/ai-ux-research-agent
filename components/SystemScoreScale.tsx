import type { SystemSusScore } from "@/lib/types";

interface SystemScoreScaleProps {
  scores: SystemSusScore[];
}

const TICKS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

const at = (score: number) => ({ left: `${score}%` });

export function SystemScoreScale({ scores }: SystemScoreScaleProps) {
  if (scores.length === 0) return null;

  return (
    <figure>
      <div
        role="img"
        aria-label={`UMUX-Lite average scores: ${scores
          .map((score) => `${score.system === "old" ? "Old system" : "New system"} ${score.score}`)
          .join(", ")}`}
        className="mt-3"
      >
        <div className="overflow-x-auto">
          <div className="mx-auto hidden min-w-[48rem] px-8 sm:block">
            <div className="relative h-32">
              {scores.map((score) => {
                const isOld = score.system === "old";
                return (
                  <div
                    key={score.system}
                    className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                    style={at(score.score)}
                  >
                    <span className="whitespace-nowrap text-xs font-semibold text-navy-950">
                      {isOld ? "Old system" : "New system"}
                    </span>
                    <span
                      className={`mt-1 flex h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full text-base font-bold tabular-nums text-white ${
                        isOld ? "bg-orange" : "bg-blue"
                      }`}
                    >
                      {score.score}
                    </span>
                    <span
                      className={`h-0 w-0 border-x-[9px] border-t-[12px] border-x-transparent ${
                        isOld ? "border-t-orange" : "border-t-blue"
                      }`}
                      aria-hidden
                    />
                  </div>
                );
              })}
            </div>

            <div className="relative h-12">
              {TICKS.map((tick) => (
                <span
                  key={tick}
                  className="absolute top-0 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-full border border-navy-950/20 bg-white text-sm font-semibold text-navy-950"
                  style={at(tick)}
                >
                  {tick}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-sm px-4 sm:hidden" aria-hidden="true">
          <div className="relative h-24">
            {scores.map((score) => {
              const isOld = score.system === "old";
              return (
                <div
                  key={score.system}
                  className={`absolute flex -translate-x-1/2 flex-col items-center ${
                    isOld ? "top-0" : "top-6"
                  }`}
                  style={at(score.score)}
                >
                  <span className="text-[10px] font-semibold text-navy-950">
                    {isOld ? "Old" : "New"}
                  </span>
                  <span
                    className={`mt-0.5 flex h-10 w-10 items-center justify-center rounded-full text-[10px] font-bold tabular-nums text-white ${
                      isOld ? "bg-orange" : "bg-blue"
                    }`}
                  >
                    {score.score}
                  </span>
                  <span
                    className={`h-0 w-0 border-x-[6px] border-t-[7px] border-x-transparent ${
                      isOld ? "border-t-orange" : "border-t-blue"
                    }`}
                  />
                </div>
              );
            })}
          </div>
          <div className="relative h-7">
            {TICKS.map((tick) => (
              <span
                key={tick}
                className="absolute top-0 flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full border border-navy-950/20 bg-white text-[8px] font-semibold text-navy-950"
                style={at(tick)}
              >
                {tick}
              </span>
            ))}
          </div>
          <div className="flex justify-center gap-4 text-[10px] font-medium text-navy-950">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-orange" aria-hidden="true" />
              Old system
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-blue" aria-hidden="true" />
              New system
            </span>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-[11px] italic text-navy-600">
        Average UMUX-Lite scores on a 0–100 scale; sessions marked NA are excluded.
      </figcaption>
    </figure>
  );
}
