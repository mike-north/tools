import { encode } from "@toon-format/toon";
import type { OutputFormat } from "./types.ts";

export function defaultFormat(isAgent: boolean): OutputFormat {
  return isAgent ? "toon" : "human";
}

export function formatData(
  data: unknown,
  format: OutputFormat,
  render: (data: unknown) => string,
): string {
  const text =
    format === "json"
      ? JSON.stringify(data, null, 2)
      : format === "toon"
        ? encode(data)
        : render(data);
  return text.endsWith("\n") ? text : `${text}\n`;
}
