declare module "@microsoft/eslint-formatter-sarif" {
  /** Formats ESLint results as a SARIF JSON string. */
  export default function formatSarif(
    results: readonly object[],
    data: { rulesMeta: object },
  ): string;
}
