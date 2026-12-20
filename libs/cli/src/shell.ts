const SAFE = /^[\w@%+=:,./-]+$/;

/** Quotes an argument for display in a POSIX shell command line. */
function shellQuote(arg: string): string {
  if (arg !== "" && SAFE.test(arg)) return arg;
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

export function commandLine(parts: readonly string[]): string {
  return parts.map(shellQuote).join(" ");
}
