// Generated from the command definitions by `pnpm generate`. Do not edit.

/**
 * Input for `mike-north-tools doctor`: Show which copy of the CLI is running and how it was chosen
 *
 * @remarks
 * Reports the running version and install location, whether a global install handed off to a project's pinned copy, and whether an agent was detected (which makes TOON the default output format).
 *
 * @example
 * Prints the report as text, or as TOON when an agent runs it.
 * ```sh
 * mike-north-tools doctor
 * ```
 *
 * @example
 * Prints the report as JSON.
 * ```sh
 * mike-north-tools doctor --format json
 * ```
 *
 * @public
 */
export type DoctorInput = Record<string, never>;
