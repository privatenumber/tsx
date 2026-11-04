const esmPolicy = {
	format: 'esm',
	esmUnchanged: true,
	verbatimModuleSyntax: true,
	useDefineForClassFields: true,
	extension: 'ts',
};

const makeFamily = (family, units) => {
	const declarations = Array.from({ length: units }, (_, index) => (family === 'functions'
		? `function value${index}<T extends number>(input: T): number { return input + ${index}; }`
		: `interface Record${index} { readonly id: number; label?: string; values: ReadonlyArray<number>; }\ntype Selected${index} = Pick<Record${index}, 'id'> & { active: boolean };\nconst value${index}: Selected${index} = { id: ${index}, active: true };`)).join('\n');
	const terms = Array.from({ length: units }, (_, index) => (family === 'functions'
		? `value${index}(2)`
		: `value${index}.id`)).join(' + ');
	return {
		name: `${family}-${units}`,
		family,
		units,
		source: `${declarations}\nexport const result: number = ${terms};\nexport const marker: string = '${family}';`,
		expected: {
			result: (units * (units - 1)) / 2 + (family === 'functions' ? units * 2 : 0),
			marker: family,
		},
		policy: esmPolicy,
		branch: 'native',
		behavior: false,
	};
};

export const corpora = [
	...['functions', 'type-heavy'].flatMap(family => [1, 16, 128, 512].map(units => makeFamily(family, units))),
	{
		name: 'enum-fallback',
		source: "enum Value { Selected = 7 }\nexport const result = Value.Selected;\nexport const marker = 'enum';",
		expected: {
			result: 7,
			marker: 'enum',
		},
		policy: esmPolicy,
		branch: 'fallback',
		behavior: true,
	},
	{
		name: 'parameter-property-fallback',
		source: "class Value { constructor(public amount: number) {} }\nexport const result = new Value(7).amount;\nexport const marker = 'parameter-property';",
		expected: {
			result: 7,
			marker: 'parameter-property',
		},
		policy: esmPolicy,
		branch: 'fallback',
		behavior: true,
	},
	{
		name: 'tsx-bypass',
		source: "const React = { createElement: (_name: string, props: { amount: number }) => props.amount };\nexport const result = <value amount={7} />;\nexport const marker = 'tsx';",
		expected: {
			result: 7,
			marker: 'tsx',
		},
		policy: {
			...esmPolicy,
			extension: 'tsx',
		},
		branch: 'bypass',
		behavior: true,
	},
	{
		name: 'verbatim-false-bypass',
		source: "const value: number = 7;\nexport const result = value;\nexport const marker = 'verbatim-false';",
		expected: {
			result: 7,
			marker: 'verbatim-false',
		},
		policy: {
			...esmPolicy,
			verbatimModuleSyntax: false,
		},
		branch: 'bypass',
		behavior: true,
	},
	{
		name: 'assignment-fields-bypass',
		source: "let calls = 0;\nclass Base { set value(input: number) { calls += 1; } }\nclass Child extends Base { value = 2; uninitialized: number; }\nconst child = new Child();\nexport const result = calls + Number(Object.hasOwn(child, 'value')) * 10 + Number(Object.hasOwn(child, 'uninitialized')) * 100;\nexport const marker = 'assignment-fields';",
		expected: {
			result: 1,
			marker: 'assignment-fields',
		},
		policy: {
			...esmPolicy,
			useDefineForClassFields: false,
		},
		branch: 'bypass',
		behavior: true,
	},
	{
		name: 'cjs-conversion-bypass',
		source: "export const result: number = 7;\nexport const marker = 'cjs';",
		expected: {
			result: 7,
			marker: 'cjs',
		},
		policy: {
			...esmPolicy,
			format: 'cjs',
			esmUnchanged: false,
		},
		branch: 'bypass',
		behavior: true,
	},
];

export const cases = [
	'node-bare',
	'node-source-url',
	'esbuild-full',
	'esbuild-map-only',
	'esbuild-names-only',
	'esbuild-neither',
	'gate',
];

export const casesFor = corpus => (corpus.behavior ? ['gate', 'esbuild-full'] : cases);
