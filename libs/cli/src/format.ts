import { encode } from "@toon-format/toon";
import {
  OUTPUT_FORMATS,
  type CustomFormat,
  type OutputFormat,
} from "./types.ts";

type Env = Readonly<Record<string, string | undefined>>;
type Formats = Readonly<Record<string, CustomFormat<unknown>>>;

function defaultFormat(isAgent: boolean): OutputFormat {
  return isAgent ? "toon" : "human";
}

/** Every format name a command accepts: the built-in ones, then its own. */
export function formatNames(formats: Formats | undefined): string[] {
  return [...OUTPUT_FORMATS, ...Object.keys(formats ?? {})];
}

/**
 * Picks the output format: `--format` if given, else a custom format that
 * claims the environment, else TOON for agents and human text otherwise.
 */
export function chooseFormat(
  explicit: string | undefined,
  formats: Formats | undefined,
  env: Env,
  isAgent: boolean,
): string {
  if (explicit !== undefined) return explicit;
  for (const [name, format] of Object.entries(formats ?? {})) {
    if (format.isDefault?.(env) === true) return name;
  }
  return defaultFormat(isAgent);
}

function withNewline(text: string): string {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

export function formatData(
  data: unknown,
  format: string,
  render: (data: unknown) => string,
  formats?: Formats,
): string {
  const custom = formats?.[format];
  const text =
    custom !== undefined
      ? custom.render(data)
      : format === "json"
        ? JSON.stringify(data, null, 2)
        : format === "toon"
          ? encode(data)
          : render(data);
  return withNewline(text);
}
