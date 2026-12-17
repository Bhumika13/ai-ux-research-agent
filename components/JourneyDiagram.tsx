import type { HypothesisTask, TaskScore } from "@/lib/types";

interface JourneyDiagramProps {
  tasks: HypothesisTask[];
  taskScores: TaskScore[];
}

interface Phase {
  name: string;
  tasks: HypothesisTask[];
}

const DEFAULT_PHASE = "Tasks";

function successRateFor(taskLabel: string, scores: TaskScore[]): number | null {
  const matches = scores.filter(
    (s) => s.task.trim().toLowerCase() === taskLabel.trim().toLowerCase(),
  );
  const known = matches.filter((s) => s.success !== null);
  if (known.length === 0) return null;
  const successes = known.filter((s) => s.success).length;
  return successes / known.length;
}

// Groups tasks into phases in order of first appearance. Tasks saved before
// phases existed have no phase and fall under a single default column.
function groupByPhase(tasks: HypothesisTask[]): Phase[] {
  const sorted = [...tasks].sort((a, b) => a.order - b.order);
  const phases: Phase[] = [];
  for (const task of sorted) {
    const name = task.phase?.trim() || DEFAULT_PHASE;
    const existing = phases.find((p) => p.name === name);
    if (existing) existing.tasks.push(task);
    else phases.push({ name, tasks: [task] });
  }
  return phases;
}

function cardColor(rate: number | null): string {
  if (rate === null) return "bg-navy-950/5 text-navy-600";
  if (rate >= 0.7) return "bg-mint-soft text-navy-950 ring-1 ring-mint";
  return "bg-orange-soft text-navy-950 ring-1 ring-orange";
}

const DottedConnector = () => (
  <div className="h-3 border-l border-dotted border-navy-300" aria-hidden />
);

export function JourneyDiagram({ tasks, taskScores }: JourneyDiagramProps) {
  const taskFlow =
    tasks.length > 0
      ? tasks
      : Array.from(
          new Map(
            taskScores.map((score) => [score.task.trim().toLowerCase(), score.task.trim()]),
          ).values(),
          (label, index) => ({ order: index + 1, label, phase: DEFAULT_PHASE }),
        );
  const phases = groupByPhase(taskFlow);

  if (taskFlow.length === 0) return null;
  return (
    <div>
      {tasks.length === 0 && (
        <p className="mb-3 text-xs text-navy-600">
          Task flow is ordered from the tasks found in uploaded session files.
        </p>
      )}
      <div className="overflow-x-auto pb-2">
        <ol
          className="grid min-w-full"
          style={{
            gridTemplateColumns: `repeat(${phases.length}, minmax(10rem, 1fr))`,
          }}
        >
          {phases.map((phase, phaseIndex) => (
            <li key={phase.name} className="flex flex-col items-center">
              <span className="rounded-full bg-navy-950 px-4 py-2 text-center text-xs font-semibold text-white">
                {phase.name}
              </span>
              <DottedConnector />
              <div className="relative flex w-full justify-center" aria-hidden>
                <div className="absolute inset-x-0 top-1/2 h-px bg-navy-300" />
                {phaseIndex === 0 && (
                  <div className="absolute left-0 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-navy-300" />
                )}
                <div className="relative h-3 w-3 rounded-full border-2 border-navy-300 bg-white" />
              </div>
              <ol className="flex w-full flex-col items-center px-2">
                {phase.tasks.map((task) => {
                  const rate = successRateFor(task.label, taskScores);
                  return (
                    <li key={task.order} className="flex w-full flex-col items-center">
                      <DottedConnector />
                      <div
                        className={`w-full max-w-[11rem] rounded-lg px-3 py-2 text-center text-xs font-medium ${cardColor(rate)}`}
                      >
                        {task.label}
                        {rate !== null && (
                          <span className="mt-0.5 block text-[11px] font-normal text-navy-600">
                            {Math.round(rate * 100)}% success
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-navy-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-mint-soft ring-1 ring-mint" />
          70%+ success
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-orange-soft ring-1 ring-orange" />
          Below 70% — needs attention
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-navy-950/5" />
          No score data
        </span>
      </div>
    </div>
  );
}
