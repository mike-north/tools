# @mike-north-tools/cli

`defineCommand` and `createCli`: the command conventions behind [`mike-north-tools`](https://github.com/mike-north/tools). Commander parses, Zod validates, output is human text, JSON or TOON.

```ts
import { createCli, defineCommand } from "@mike-north-tools/cli";
import { z } from "zod";

const greet = defineCommand({
  name: "greet",
  summary: "Greet people",
  description: "Prints a greeting for each name.",
  input: z.object({
    names: z.array(z.string()).min(1).describe("People to greet"),
    shout: z.boolean().optional().describe("Upper-case the greeting"),
  }),
  positionals: ["names"],
  examples: [
    { args: ["Ada"], description: "Greets Ada." },
    {
      args: ["Ada", "Grace", "--shout"],
      description: "Shouts at Ada and Grace.",
    },
  ],
  run: ({ names, shout }) => ({
    greetings: names.map((n) => (shout ? `HELLO, ${n}` : `Hello, ${n}`)),
  }),
  render: ({ greetings }) => greetings.join("\n"),
});

const cli = createCli({
  name: "my-cli",
  version: "1.0.0",
  description: "Example",
  commands: [greet],
});
```

`cli.run(argv, context)` returns the exit code. `cli.checkExamples()` lists examples that fail to parse or validate. `cli.reference()` renders Markdown docs for a README.
