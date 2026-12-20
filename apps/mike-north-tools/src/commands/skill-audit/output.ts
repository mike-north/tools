import type { SkillAuditResult } from "./index.ts";

/** Makes control characters visible so a file or rule name cannot add lines. */
function printable(text: string): string {
  return text.replace(
    /\p{Cc}/gu,
    (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}

/** Escapes a workflow command message. */
export function escapeData(text: string): string {
  return text
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}

/** Escapes a workflow command property value (`file=`, `line=`). */
export function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

function summary(result: SkillAuditResult): string {
  if (!result.found) return `${result.path} does not exist; nothing to audit.`;
  const parts = [
    result.secrets.length === 0
      ? "No possible secrets found."
      : `${String(result.secrets.length)} possible secret(s) found. Matched text is never shown.`,
  ];
  if (result.transient.length > 0) {
    parts.push(
      `${String(result.transient.length)} transient-content warning(s).`,
    );
  }
  return parts.join(" ");
}

export function renderHuman(result: SkillAuditResult): string {
  const lines = [
    ...result.secrets.map(
      (s) => `${printable(s.file)}:${String(s.line)}  ${printable(s.rule)}`,
    ),
    ...result.transient.map(
      (t) =>
        `${printable(t.file)}:${String(t.line)}  transient: ${printable(t.text)}`,
    ),
    summary(result),
  ];
  return lines.join("\n");
}

export function renderGithub(result: SkillAuditResult): string {
  const lines = [
    ...result.secrets.map(
      (s) =>
        `::error file=${escapeProperty(s.file)},line=${String(s.line)}::${escapeData(`Possible secret (${s.rule}). The match is not shown.`)}`,
    ),
    ...result.transient.map(
      (t) =>
        `::warning file=${escapeProperty(t.file)},line=${String(t.line)}::${escapeData(`Transient content: ${t.text}`)}`,
    ),
    summary(result),
  ];
  return lines.join("\n");
}

export function renderGithubError(message: string): string {
  return `::error::${escapeData(message)}`;
}
