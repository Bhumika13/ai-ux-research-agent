import type { HypothesisTask, TaskScore } from "@/lib/types";

interface SeqMatrixProps {
  tasks: HypothesisTask[];
  taskScores: TaskScore[];
}

const key = (s: string) => s.trim().toLowerCase();

// Rows follow the hypothesis doc's task order; any scored task that isn't in
// the doc is appended in the order it first appears.
function taskRows(tasks: HypothesisTask[], scores: TaskScore[]): string[] {
  const rows = [...tasks].sort((a, b) => a.order - b.order).map((t) => t.label);
  const seen = new Set(rows.map(key));
  for (const s of scores) {
    if (!seen.has(key(s.task))) {
      seen.add(key(s.task));
      rows.push(s.task);
    }
  }
  return rows;
}

export function SeqMatrix({ tasks, taskScores }: SeqMatrixProps) {
  const rows = taskRows(tasks, taskScores);
  const participants = Array.from(new Set(taskScores.map((s) => s.participant))).sort(
    (a, b) => a.localeCompare(b, undefined, { numeric: true }),
  );

  const cellFor = (task: string, participant: string) =>
    taskScores.find((s) => s.participant === participant && key(s.task) === key(task));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-navy-950/10 text-xs text-navy-600">
            <th className="py-2 pr-4 text-left font-medium">Task</th>
            {participants.map((p) => (
              <th key={p} className="px-2 py-2 text-center font-medium">
                {p}
              </th>
            ))}
            <th className="py-2 pl-4 text-right font-semibold text-navy-950">Avg SEQ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => {
            const seqs = taskScores
              .filter((s) => key(s.task) === key(task) && s.seq !== null)
              .map((s) => s.seq as number);
            const avg =
              seqs.length > 0
                ? Math.round((seqs.reduce((a, b) => a + b, 0) / seqs.length) * 10) / 10
                : null;
            return (
              <tr key={task} className="border-b border-navy-950/5">
                <td className="py-2 pr-4 text-navy-950">{task}</td>
                {participants.map((p) => {
                  const cell = cellFor(task, p);
                  const completion =
                    cell?.success === null || cell?.success === undefined
                      ? ""
                      : cell.success
                        ? " — completed"
                        : " — not completed";
                  return (
                    <td key={p} className="px-2 py-2 text-center text-navy-950">
                      {cell ? (
                        <span
                          className="inline-flex items-center gap-1"
                          title={`${p}: ${cell.seqLabel ?? cell.seq ?? "no rating"}${completion}`}
                        >
                          {cell.seqLabel ?? cell.seq ?? "–"}
                          {cell.success !== null && cell.success !== undefined && (
                            <span
                              className={cell.success ? "text-green-600" : "text-red-500"}
                              aria-label={cell.success ? "completed" : "not completed"}
                            >
                              {cell.success ? "✓" : "✗"}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-navy-300">–</span>
                      )}
                    </td>
                  );
                })}
                <td className="py-2 pl-4 text-right font-semibold text-navy-950">
                  {avg ?? "–"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-navy-600">
        SEQ: 1 = very difficult, 7 = very easy.
        {taskScores.some((score) => score.seqLabel) &&
          " Ranges are shown as recorded; averages use their midpoint."}
        {taskScores.some((score) => score.success !== null) && (
          <>
            {" "}<span className="text-green-600">&#10003;</span> completed,{" "}
            <span className="text-red-500">&#10007;</span> not completed.
          </>
        )}
      </p>
    </div>
  );
}
