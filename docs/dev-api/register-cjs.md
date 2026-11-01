# CommonJS Register API

The CommonJS Register API allows you to manually register the enhancement at runtime. But note, this only affects CommonJS modules (`.cjs`/`.cts`, and `.js`/`.ts` when `package.json#type` is unset or `commonjs`).

::: warning Caveats

- `import()` calls in the loaded files are not enhanced because they're handled by Node's ESM hook. Use with the [`ESM Register API`](/dev-api/register-esm).
- Because it compiles ESM syntax to run in CommonJS mode, top-level await is not supported
:::

## Usage
```js
const tsx = require('tsx/cjs/api')

// Register tsx enhancement
const unregister = tsx.register()

const loaded = require('./file.ts')

// Unregister when needed
unregister()
```

Unregistering is idempotent: repeated calls do not deactivate another registration. This also applies to scoped registrations.

Unregistering disables that registration's resolution and transformation hooks. It does not unload modules. Cached dependencies can remain namespaced; dependencies that are not cached, including entries removed from `require.cache`, resolve through the remaining loaders.

### Scoped registration

If you want to register without affecting the entire runtime environment, you can add a namespace.

When a namespace is provided, it will return a private `require()` method for you to load files with:
```js
const crypto = require('node:crypto')
const tsx = require('tsx/cjs/api')

const api = tsx.register({
    // Pass in a unique namespace
    namespace: crypto.randomUUID()
})

// Pass in the request and the current file path
const loaded = api.require('./file.ts', __filename)

api.unregister()
```

Namespaced CommonJS modules expose a `?namespace=` suffix in `module.filename` and `module.path` to isolate Node's caches. Use `__filename` and `__dirname` for filesystem paths.
