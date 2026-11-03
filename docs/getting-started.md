# Getting started

Run your first TypeScript file with tsx and see its output in the terminal.

## Prerequisites

Install [Node.js](https://nodejs.org/en/download/) with npm, and check the [supported Node.js requirements](./compatibility.md#nodejs-support). Open a terminal in the directory where you want to keep this example.

## Quickstart

Create this file in that directory:

`script.ts`

```ts
const message: string = 'Hello from tsx!'
console.log(message)
```

Run it from the same directory:

```sh
npx tsx ./script.ts
```

If npm asks to download tsx, confirm to continue. The script prints:

```text
Hello from tsx!
```

## Import another TypeScript file

tsx also loads TypeScript files imported by your script. Create this file beside it:

`greeting.ts`

```ts
export const greet = (name: string) => `Hello, ${name}!`
```

Replace your original script with:

`script.ts`

```ts
import { greet } from './greeting.ts'

console.log(greet('world'))
```

Run the same command:

```sh
npx tsx ./script.ts
```

It prints:

```text
Hello, world!
```

You have now run TypeScript without a separate build step. For repeated use, [install tsx in your project](./installation.md#project-installation).

## Next steps

Continue with [project setup and package scripts](./installation.md). The installation guide also covers global commands. Use the [TypeScript configuration guide](./typescript.md) to add type checking separately.

Building a library or CLI that loads TypeScript files written by its users? See [Load TypeScript in your tool](./dev-api/index.md).

<a id="project-installation"></a>
<a id="using-tsx"></a>
<a id="using-it-in-package-json-scripts"></a>
<a id="global-installation"></a>

### Looking for installation instructions?

Installation instructions have moved. Continue to [project installation](./installation.md#project-installation), [package scripts](./installation.md#using-it-in-package-json-scripts), or [global installation](./installation.md#global-installation).
