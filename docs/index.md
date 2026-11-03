---
outline: false
---

<div class="mb-10">
<img src="/logo-dark.svg" width="150" class="light:hidden" alt="tsx: TypeScript Execute">
<img src="/logo-light.svg" width="150" class="dark:hidden" alt="tsx: TypeScript Execute">
</div>

# TypeScript Execute <span class="font-normal">(tsx)</span>

tsx runs TypeScript and JavaScript in Node.js, with CommonJS and ECMAScript module (ESM) interoperability and watch mode in one CLI. Use it for scripts, application development, and tools that load TypeScript files.

Use `npx tsx` where you would run `node`:

<div class="tsx-before-after">

```sh
node file.js
```

<span class="hidden sm:block" aria-label="becomes">→</span>
<span class="sm:hidden" aria-label="becomes">↓</span>

```sh
npx tsx file.ts
```

</div>

Follow [Getting started](./getting-started.md) for a complete example with setup and output. You can also pass [Node.js flags and script arguments](./node-enhancement.md).

## Features

### Seamless TypeScript execution

Run a `.ts`, `.mts`, `.cts`, or `.tsx` file directly. tsx transforms files as they load, so you do not need a separate build step or the TypeScript compiler to execute them. Start with a [complete first-run example](./getting-started.md#quickstart).

Add [type checking](./typescript.md) and a [distributable build](./compilation.md) as separate steps when your project needs them.

### CommonJS and ESM interoperability {#cjs-esm-interoperability}

Load ESM dependencies from CommonJS and run TypeScript in either module system. Synchronous loading still requires synchronously executable modules; see [CommonJS and ES modules](./modules.md) for the interop rules and limits.

### Watch mode

Use [watch mode](./watch-mode.md) to rerun a script when its imported files change. The watch reference provides a complete example and expected output.

### Load TypeScript in your own tool {#tool-authors}

Let users of your library, CLI, or plugin system write config files and plugins in TypeScript. `tsImport()` loads a file through Node.js's module loader without enabling tsx for the rest of your application:

```js
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { tsImport } from 'tsx/esm/api'

const configUrl = pathToFileURL(path.resolve('my-tool.config.ts')).href
const loaded = await tsImport(configUrl, import.meta.url)
```

See [Load TypeScript in your tool](./dev-api/index.md) for a complete example, synchronous loading, and other integrations.

## Find your next step

| You want to… | Start here |
| --- | --- |
| Run your first TypeScript file | [Getting started](./getting-started.md) |
| Pass arguments or Node.js flags | [CLI usage](./node-enhancement.md) |
| Run TypeScript tests | [Testing](./testing.md) |
| Set breakpoints in your editor | [VS Code debugging](./vscode.md) |
| Let your tool load users' TypeScript configs or plugins | [Load TypeScript in your tool](./dev-api/index.md) |

---

[Who uses tsx?](./users.md)

<Marquee class="mt-6 dark:bg-zinc-800 dark-zebra-pattern py-6" :velocity="20">
<div class="flex gap-6 items-center min-w-full">
<ImageLink
	class="h-12"
	alt="Vercel"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Avercel&type=code"
	img-src="/logos/vercel.svg"
/>
<ImageLink
	class="h-12"
	alt="Google"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Agoogle&type=code"
	img-src="/logos/google.svg"
/>
<ImageLink
	class="h-12"
	alt="GitHub"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Agithub&type=code"
	img-src="/logos/github.svg"
/>
<ImageLink
	class="h-12"
	alt="Figma"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Afigma&type=code"
	img-src="/logos/figma.svg"
/>
<ImageLink
	class="h-12"
	alt="Square"
	href="https://github.com/square"
	img-src="/logos/square.svg"
/>
<ImageLink
	class="h-12"
	alt="Microsoft"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Amicrosoft&type=code"
	img-src="/logos/microsoft.svg"
/>
<ImageLink
	class="h-12"
	alt="OpenAI"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Aopenai&type=code"
	img-src="/logos/openai.svg"
/>
<ImageLink
	class="h-12"
	alt="Amazon AWS"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Aaws+OR+org%3Aawslabs&type=code"
	img-src="/logos/aws.svg"
/>
<ImageLink
	class="h-12"
	alt="Meta"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Afacebook&type=code"
	img-src="/logos/meta.svg"
/>
<ImageLink
	class="h-12"
	alt="IBM"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Aibm&type=code"
	img-src="/logos/ibm.svg"
/>
<ImageLink
	class="h-12"
	alt="Alibaba"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Aalibaba&type=code"
	img-src="/logos/alibaba.svg"
/>
<ImageLink
	class="h-12"
	alt="Mozilla"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Amozilla&type=code"
	img-src="/logos/mozilla.svg"
/>
<ImageLink
	class="h-12"
	alt="Cloudflare"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Acloudflare&type=code"
	img-src="/logos/cloudflare.svg"
/>
<ImageLink
	class="h-12"
	alt="Salesforce"
	href="https://github.com/search?q=path%3Apackage.json+%22%5C%22tsx%5C%22%3A+%5C%22%22+org%3Asalesforce&type=code"
	img-src="/logos/salesforce.svg"
/>
</div>
</Marquee>

## About the project

tsx combines TypeScript transformation, CommonJS and ESM integration, and a development CLI in one package. It uses [esbuild](https://esbuild.github.io) to transform code and runs it in your installed Node.js runtime.

tsx project development relies on user donations. Funding supports ongoing maintenance and development.

If your company uses tsx and would like to support the project, consider [sponsoring us](https://github.com/sponsors/privatenumber/sponsorships?pay_prorated=false&tier_id=388346). In return, we'll display your logo and link.

## Sponsors

<p align="center">
	<Sponsors />
	<a class="button sponsor-button mt-10 mx-auto" href="https://github.com/sponsors/privatenumber/sponsorships?tier_id=416984" target="_blank">
		Become a sponsor
	</a>
</p>

<style scoped>
.tsx-before-after {
	@apply flex flex-col sm:flex-row items-center gap-4;

	> div {
		@apply w-full;
	}
}

.sponsor-button {
	@apply
		text-white
		hover:text-white
		bg-pink-500
		hover:bg-pink-600
		;
}
</style>

<script setup lang="ts">
import ImageLink from './.vitepress/theme/components/ImageLink.vue';
import Marquee from './.vitepress/theme/components/Marquee.vue';
import Sponsors from './.vitepress/theme/components/Sponsors.vue';
</script>
