import ExcelJS from "exceljs";
import type { SystemSusScore, TaskScore } from "./types";

export function parseCsvToText(raw: string): string {
  return parseCsvRows(raw)
    .map((row) => row.map((cell) => cell.trim()).join(" | "))
    .filter((line) => line.replace(/\|/g, "").trim().length > 0)
    .join("\n");
}

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const content = raw.replace(/^\uFEFF/, "");
  for (let index = 0; index < content.length; index++) {
    const character = content[index];
    if (character === '"') {
      if (quoted && content[index + 1] === '"') {
        cell += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && content[index + 1] === "\n") index++;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
    } else if ((character === "\n" || character === "\r") && quoted) {
      cell += " ";
      if (character === "\r" && content[index + 1] === "\n") index++;
    } else {
      cell += character;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

export async function parseXlsxToText(data: ArrayBuffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  return workbook.worksheets
    .map((sheet) => {
      const rows: string[] = [];
      sheet.eachRow((row) => {
        const cells = (row.values as ExcelJS.CellValue[]).slice(1);
        rows.push(cells.map(cellText).join(" | "));
      });
      const body = rows.join("\n");
      return workbook.worksheets.length > 1 ? `--- Sheet: ${sheet.name} ---\n${body}` : body;
    })
    .join("\n\n");
}

export interface TableTextSource {
  filename: string;
  text: string | null;
}

function cellText(cell: ExcelJS.CellValue): string {
  if (cell == null) return "";
  if (typeof cell === "object") {
    if ("richText" in cell && Array.isArray(cell.richText)) {
      return cell.richText.map((part) => part.text).join("").replace(/\r?\n/g, " ");
    }
    if ("text" in cell && typeof cell.text === "string") return cell.text.replace(/\r?\n/g, " ");
    if ("result" in cell) return cellText(cell.result as ExcelJS.CellValue);
    return "";
  }
  return String(cell).replace(/\r?\n/g, " ");
}

function seqValue(answer: string): { score: number; label?: string } | null {
  const lines = answer.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const leadingRating =
    /^\s*(?:[-–—•]\s*)*(?:(?:i guess(?: a)?|probably|maybe|a|score(?: is)?|rating(?: is)?|would put|put)\s*)?([1-7])(?:\s*[-–]\s*([1-7]))?(?=$|[\s.,;:!?])/i;
  const mentionedRating = /\b(?:would put|put|score(?: is)?|rating(?: is)?|i guess(?: a)?|probably|maybe)\s+([1-7])\b/i;

  for (const line of lines) {
    const match = line.match(leadingRating);
    if (match) {
      const first = Number(match[1]);
      const last = match[2] ? Number(match[2]) : first;
      if (match[2]) return { score: (first + last) / 2, label: `${first}-${last}` };
      return { score: first };
    }
    const mentioned = line.match(mentionedRating);
    if (mentioned) return { score: Number(mentioned[1]) };
    const trailing = line.match(/(?:^|[.!?]\s+)([1-7])(?:\s*[-–]\s*([1-7]))?(?=$|[\s.,;:!?])/);
    if (trailing) {
      const first = Number(trailing[1]);
      const last = trailing[2] ? Number(trailing[2]) : first;
      if (trailing[2]) return { score: (first + last) / 2, label: `${first}-${last}` };
      return { score: first };
    }
  }
  return null;
}

function sessionTaskScores(text: string, participant: string): TaskScore[] {
  const lines = text.split(/\r?\n/);
  const scores = new Map<string, TaskScore>();
  let task = "";

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const taskMatch = line.match(/^\s*\|\s*(Task\s*\d+[A-Z]?:\s*[^|]+?)\s*$/i);
    if (taskMatch) {
      task = taskMatch[1].trim();
      const taskKey = task.toLowerCase();
      if (!scores.has(taskKey)) scores.set(taskKey, { participant, task, seq: null, success: null });
    }
    if (!/SEQ:/i.test(line) || !task) continue;

    let response = "";
    let answerLineIndex = -1;
    for (let answerIndex = index; answerIndex < Math.min(lines.length, index + 16); answerIndex++) {
      if (answerIndex === index && !/very easy/i.test(line)) continue;
      if (/very easy/i.test(lines[answerIndex]) && lines[answerIndex].includes("|")) {
        answerLineIndex = answerIndex;
        response = lines[answerIndex].slice(lines[answerIndex].lastIndexOf("|") + 1).trim();
        break;
      }
    }
    if (answerLineIndex < 0) continue;

    for (let continuation = answerLineIndex + 1; continuation < lines.length; continuation++) {
      if (/^\s*\|/.test(lines[continuation])) break;
      response += `\n${lines[continuation]}`;
    }

    const rating = seqValue(response);
    if (rating) {
      scores.set(task.toLowerCase(), {
        participant,
        task,
        seq: rating.score,
        ...(rating.label ? { seqLabel: rating.label } : {}),
        success: null,
      });
    }
    index = answerLineIndex;
  }
  return [...scores.values()];
}

function structuredSeqScores(text: string, defaultParticipant: string): TaskScore[] {
  const rows = text.trim().split(/\r?\n/).map((line) => line.split("|").map((cell) => cell.trim()));
  const scores: TaskScore[] = [];
  for (let index = 0; index < rows.length; index++) {
    const headers = rows[index].map((header) => header.toLowerCase());
    const taskColumn = headers.findIndex((header) => /^(?:task|task name|task label)$/.test(header));
    const seqColumn = headers.findIndex((header) => /\bseq\b|single ease question/.test(header));
    if (taskColumn < 0 || seqColumn < 0) continue;

    const participantColumn = headers.findIndex((header) => /participant|respondent|session/.test(header));
    const successColumn = headers.findIndex((header) => /success|completed|completion/.test(header));
    for (const row of rows.slice(index + 1)) {
      const task = row[taskColumn]?.trim();
      const rawScore = row[seqColumn]?.trim();
      if (!task) continue;
      const rating = rawScore ? seqValue(rawScore) : null;
      const successText = row[successColumn]?.trim().toLowerCase();
      scores.push({
        participant: row[participantColumn]?.trim() || defaultParticipant,
        task,
        seq: rating?.score ?? null,
        ...(rating?.label ? { seqLabel: rating.label } : {}),
        success: successText
          ? /^(?:yes|true|complete|completed|success|successful|1)$/.test(successText)
          : null,
      });
    }
    return scores;
  }
  return scores;
}

export function parseSeqScoresFromTables(
  sources: (string | null | TableTextSource)[],
): TaskScore[] {
  const scoreSources: { filename: string; scores: TaskScore[] }[] = [];
  for (const [sourceIndex, source] of sources.entries()) {
    const filename = typeof source === "object" && source !== null ? source.filename : `File ${sourceIndex + 1}`;
    const text = typeof source === "object" && source !== null ? source.text : source;
    if (!text) continue;
    const scores: TaskScore[] = [];
    const markers = Array.from(text.matchAll(/^--- Sheet:\s*Session\s+(\d+)\s*---\s*$/gim));
    if (markers.length === 0) {
      const defaultParticipant = "Session 1";
      const structured = structuredSeqScores(text, defaultParticipant);
      scores.push(...(structured.length > 0 ? structured : sessionTaskScores(text, defaultParticipant)));
    } else {
      markers.forEach((marker, index) => {
        const start = marker.index! + marker[0].length;
        const end = markers[index + 1]?.index ?? text.length;
        const section = text.slice(start, end);
        const defaultParticipant = `Session ${marker[1]}`;
        const structured = structuredSeqScores(section, defaultParticipant);
        scores.push(...(structured.length > 0 ? structured : sessionTaskScores(section, defaultParticipant)));
      });
    }
    if (scores.length > 0) scoreSources.push({ filename, scores });
  }
  if (scoreSources.length <= 1) return scoreSources.flatMap((source) => source.scores);
  return scoreSources.flatMap(({ filename, scores }) =>
    scores.map((score) => ({
      ...score,
      participant: `${filename.replace(/\.[^.]+$/, "")} · ${score.participant}`,
    })),
  );
}

function systemFromLabel(label: string): SystemSusScore["system"] | null {
  if (/SDIS|new system/i.test(label)) return "new";
  if (/NIS|Form\s*Sg|old system/i.test(label)) return "old";
  return null;
}

function numericValue(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function workbookSystemSusScores(text: string): SystemSusScore[] {
  const sheetPattern = /^--- Sheet:\s*(.*?)\s*---\s*$/gim;
  const markers = Array.from(text.matchAll(sheetPattern));
  const sheets = markers.length === 0
    ? [{ name: "", content: text }]
    : markers.map((marker, index) => ({
        name: marker[1],
        content: text.slice(
          marker.index! + marker[0].length,
          markers[index + 1]?.index ?? text.length,
        ),
      }));
  const found = new Map<
    SystemSusScore["system"],
    { score: number; measure: SystemSusScore["measure"] }
  >();
  const sessionValues: Record<
    SystemSusScore["system"],
    { participant: string; score: number; measure: SystemSusScore["measure"] }[]
  > = {
    old: [],
    new: [],
  };

  for (const sheet of sheets) {
    const rows = sheet.content.trim().split(/\r?\n/).map((line) => line.split("|").map((cell) => cell.trim()));
    const sessionMatch = sheet.name.match(/^Session\s+(.+)$/i);
    if (sessionMatch) {
      for (const row of rows) {
        const labelIndex = row.findIndex((cell) => cell !== "");
        const label = row[labelIndex] ?? "";
        const system = /UMUX\s*[- ]?Lite.*\bNIS\b/i.test(label)
          ? "old"
          : /UMUX\s*[- ]?Lite.*\bSDIS\b/i.test(label)
            ? "new"
            : null;
        const score = numericValue(row.slice(labelIndex + 1).find((cell) => cell !== ""));
        if (system && score !== null) {
          sessionValues[system].push({
            participant: `Session ${sessionMatch[1]}`,
            score,
            measure: "UMUX-Lite",
          });
        }
      }
      continue;
    }

    for (let headerIndex = 0; headerIndex < rows.length; headerIndex++) {
      const headers = rows[headerIndex];
      const participantColumn = headers.findIndex((header) => /participant|respondent|session/i.test(header));
      if (participantColumn < 0) continue;
      const systemColumns = headers
        .map((header, index) => ({ index, system: systemFromLabel(header), header }))
        .filter(({ system }) => system !== null);
      if (systemColumns.length === 0) continue;
      for (const [rowOffset, row] of rows.slice(headerIndex + 1).entries()) {
        for (const { index, system, header } of systemColumns) {
          const score = numericValue(row[index]);
          if (!system || score === null) continue;
          sessionValues[system].push({
            participant: row[participantColumn] || `Session ${rowOffset + 1}`,
            score,
            measure: /UMUX\s*[- ]?Lite/i.test(header) ? "UMUX-Lite" : "SUS",
          });
        }
      }
    }

    const averageRows = rows.filter((row) => /^Average\s+/i.test(row[0] ?? ""));
    for (const row of averageRows) {
      const system = systemFromLabel(row[0]);
      const score = numericValue(row.slice(1).find((cell) => cell !== ""));
      if (system && score !== null) found.set(system, { score, measure: "UMUX-Lite" });
    }

    for (let headerRow = 0; headerRow < rows.length; headerRow++) {
      const labels = rows[headerRow];
      const nextRow = rows[headerRow + 1] ?? [];
      const systems = labels.map((label) => systemFromLabel(label));
      const overallColumns = nextRow
        .map((header, index) => /overall sus score/i.test(header) ? index : -1)
        .filter((index) => index >= 0 && systems[index] !== null);
      if (overallColumns.length > 0) {
        const scoreRow = rows.slice(headerRow + 2).find((row) =>
          overallColumns.some((index) => numericValue(row[index]) !== null),
        );
        if (scoreRow) {
          for (const column of overallColumns) {
            const system = systems[column];
            const score = numericValue(scoreRow[column]);
            if (system && score !== null && !found.has(system)) {
              found.set(system, { score, measure: "SUS" });
            }
          }
        }
      }

      const systemColumns = labels
        .map((label, index) => ({ index, system: systemFromLabel(label), label }))
        .filter(({ system }) => system !== null);
      if (systemColumns.length === 0) continue;
      const scoreRows = rows.slice(headerRow + 1).filter((row) =>
        systemColumns.some(({ index }) => numericValue(row[index]) !== null),
      );
      for (const { index, system, label } of systemColumns) {
        if (!system || found.has(system)) continue;
        const values = scoreRows
          .map((row) => numericValue(row[index]))
          .filter((value): value is number => value !== null);
        if (values.length > 0) {
          found.set(system, {
            score: values.reduce((sum, value) => sum + value, 0) / values.length,
            measure: /UMUX\s*[- ]?Lite/i.test(label) ? "UMUX-Lite" : "SUS",
          });
        }
      }
    }
  }

  const hasSessionValues =
    sessionValues.old.length > 0 || sessionValues.new.length > 0;
  return (["old", "new"] as const).flatMap((system) => {
    const values = sessionValues[system];
    const measure = values.some((entry) => entry.measure === "UMUX-Lite") ? "UMUX-Lite" : "SUS";
    const sessions = values.filter((entry) => entry.measure === measure);
    if (sessions.length > 0) {
      return [{
        system,
        measure,
        score: sessions.reduce((sum, entry) => sum + entry.score, 0) / sessions.length,
        sessions: sessions.map(({ participant, score }) => ({ participant, score })),
      }];
    }
    if (hasSessionValues || !found.has(system)) return [];
    const fallback = found.get(system)!;
    return [{
      system,
      measure: fallback.measure,
      score: fallback.score,
      sessions: [],
    }];
  });
}

export function parseSystemSusScoresFromTables(tableTexts: (string | null)[]): SystemSusScore[] {
  const perWorkbook = tableTexts.flatMap((text) => text ? [workbookSystemSusScores(text)] : []);
  return (["old", "new"] as const).flatMap((system) => {
    const entries = perWorkbook.flatMap((scores) => scores.filter((entry) => entry.system === system));
    if (entries.length === 0) return [];
    const measure = entries.some((entry) => entry.measure === "UMUX-Lite") ? "UMUX-Lite" : "SUS";
    const sessions = entries.flatMap((entry) =>
      entry.measure === measure ? entry.sessions : [],
    );
    const matchingEntries = entries.filter((entry) => entry.measure === measure);
    const scores = sessions.length > 0 ? sessions.map((session) => session.score) : matchingEntries.map((entry) => entry.score);
    const participantSessions = sessions.length > 0
      ? sessions
      : [];
    const score = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    return [{
      system,
      measure,
      score: Math.round(score * 10) / 10,
      sessions: participantSessions,
    }];
  });
}

export function parseStandardSusScoresFromTables(
  tableTexts: (string | null)[],
): SystemSusScore[] {
  const scores: Record<SystemSusScore["system"], { participant: string; score: number }[]> = {
    old: [],
    new: [],
  };
  for (const [fileIndex, text] of tableTexts.entries()) {
    if (!text) continue;
    const sheetPattern = /^--- Sheet:\s*(.*?)\s*---\s*$/gim;
    const markers = Array.from(text.matchAll(sheetPattern));
    const sheets = markers.map((marker, index) => ({
      name: marker[1],
      content: text.slice(
        marker.index! + marker[0].length,
        markers[index + 1]?.index ?? text.length,
      ),
    }));
    for (const sheet of sheets) {
      if (!/^SUS\s+calculations?$/i.test(sheet.name.trim())) continue;
      const rows = sheet.content.trim().split(/\r?\n/).map((line) => line.split("|").map((cell) => cell.trim()));
      for (let headerRow = 0; headerRow < rows.length; headerRow++) {
        const systems = rows[headerRow].map((label) => systemFromLabel(label));
        const headers = rows[headerRow + 1] ?? [];
        const scoreColumns = headers
          .map((header, index) => /overall sus score/i.test(header) ? index : -1)
          .filter((index) => index >= 0 && systems[index] !== null);
        if (scoreColumns.length === 0) continue;
        const scoreRow = rows.slice(headerRow + 2).find((row) =>
          scoreColumns.some((index) => numericValue(row[index]) !== null),
        );
        if (!scoreRow) continue;
        for (const column of scoreColumns) {
          const system = systems[column];
          const score = numericValue(scoreRow[column]);
          if (system && score !== null) {
            scores[system].push({ participant: `Workbook ${fileIndex + 1}`, score });
          }
        }
      }
    }
  }

  return (["old", "new"] as const).flatMap((system) => {
    const sessions = scores[system];
    if (sessions.length === 0) return [];
    return [{
      system,
      measure: "SUS" as const,
      score: Math.round(
        (sessions.reduce((sum, entry) => sum + entry.score, 0) / sessions.length) * 10,
      ) / 10,
      sessions,
    }];
  });
}
