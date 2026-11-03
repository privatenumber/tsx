# Contributing to the docs

The docs help people run TypeScript with tsx, understand what it does, and decide whether it fits their project. If a guideline here gets in the way of that, do what helps the reader and explain why in the PR.

## Principles

- **Answer first.** Many readers arrive from search. Make the first sentence answer the question and show the most common case first. Use the words readers search for, including exact error messages.
- **Make examples complete.** Show the file name, the command, and what it prints, so a reader can copy it and get the same result. Run every example you change.
- **Know what kind of page you're writing.** A tutorial teaches one path. A how-to completes a task. A reference lists every option. An explanation says how and why something works. Link between them rather than mixing them.
- **Explain once, fix everywhere.** Explain each behavior fully in one place. Other pages link to it, but still give the fix where the reader hits the problem.
- **Document tsx, not Node.js or TypeScript.** Cover what tsx does differently and link to upstream docs for the rest.
- **Be accurate.** Check claims against the source and tests. If you find a bug while writing, fix it or file an issue; don't document it as intended behavior.
- **Be concrete.** State tsx's strengths and limits plainly, with the conditions that apply. Avoid "simple", "easy", marketing language, and vague hedging.

## Conventions

- Write tsx in plain text in prose. Use code formatting for commands, options, and APIs, such as `tsx watch` and `tsImport()`.
- Runtime examples use `npx tsx`. Installation commands use npm, pnpm, and Yarn tabs.
- Put the filename on its own line above a code block. Put output in a separate `text` block, not in `# Output:` comments. Don't prefix commands with `$`.
- Use relative links, such as `./watch-mode.md#including-files-to-watch`.
- Node.js version requirements live on the [compatibility page](../docs/compatibility.md). Link there instead of repeating version numbers.
- Callouts: `tip` for optional advice, `warning` when something will give a wrong result, `danger` only for data loss or security. Everything else is normal text.
- Terms: write "CommonJS", and "ECMAScript modules (ESM)" before abbreviating. "Module format" means how a file runs, not which syntax it uses. A "namespace" scopes loading and caching; it is not a sandbox.

## Where things live

| Page | Owns |
| --- | --- |
| Getting started | The first successful run |
| Installation | Project and global installation |
| Compatibility | Node.js and TypeScript version requirements |
| CLI usage | Flags, arguments, and the REPL |
| Watch mode | What triggers reruns and which files are watched |
| Testing | Running tests with tsx; Node.js docs cover the test runner itself |
| TypeScript | Type checking vs. transformation, `tsconfig.json`, compiler limits |
| Module formats | How CommonJS and ESM run and interoperate |
| Load TypeScript in your tool (developer API) | Use cases and choosing an API; each API page owns its options, caching, and cleanup |
| FAQ | Short answers that link to the full explanation |

## Before opening a PR

- Run the examples you changed.
- Run `pnpm build` in `docs/`. It fails on broken page links; check `#section` links yourself.
- Look at the rendered page if you changed layout, tabs, or callouts.
- In the PR, describe the reader problem you're fixing, and link the source file or test behind any new factual claim.
