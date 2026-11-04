// Small semantic probes, not a random sample of TypeScript programs.
export const fixtures = [
	{
		name: 'enum',
		source: 'enum E { A = 3, B }; globalThis.audit = [E.A, E.B, E[4]];',
		expected: [3, 4, 'B'],
	},
	{
		name: 'const-enum',
		source: 'const enum E { A = 3 }; globalThis.audit = E.A;',
		expected: 3,
	},
	{
		name: 'parameter-property',
		source: 'class C { constructor(public x: number) {} }; globalThis.audit = new C(7).x;',
		expected: 7,
	},
	{
		name: 'namespace',
		source: 'namespace N { export let x = 1; export function inc() { x += 1; } }; N.inc(); globalThis.audit = N.x;',
		expected: 2,
	},
	{
		name: 'class-define',
		options: { useDefineForClassFields: true },
		source: 'let calls = 0; class Base { set x(v: number) { calls += 1; } }; class C extends Base { x = 2; }; const c = new C(); globalThis.audit = [calls, Object.hasOwn(c, "x")];',
		expected: [0, true],
	},
	{
		name: 'class-assign',
		options: { useDefineForClassFields: false },
		source: 'let calls = 0; class Base { set x(v: number) { calls += 1; } }; class C extends Base { x = 2; }; const c = new C(); globalThis.audit = [calls, Object.hasOwn(c, "x")];',
		expected: [1, false],
	},
	{
		name: 'private-field',
		source: 'class C { #x = 3; get() { return this.#x; } }; globalThis.audit = new C().get();',
		expected: 3,
	},
	{
		name: 'jsx-classic',
		extension: 'tsx',
		options: {
			jsx: 'react',
			jsxFactory: 'h',
		},
		source: 'const h = (tag, props, ...children) => [tag, props, children]; globalThis.audit = <div id="a">hello</div>;',
		expected: ['div', { id: 'a' }, ['hello']],
	},
	{
		name: 'legacy-decorator',
		options: { experimentalDecorators: true },
		source: 'const mark = (C) => { C.tag = "marked"; }; @mark class C {}; globalThis.audit = C.tag;',
		expected: 'marked',
	},
	{
		name: 'standard-decorator',
		source: 'const mark = (C, context) => { C.tag = context.kind; }; @mark class C {}; globalThis.audit = C.tag;',
		expected: 'class',
	},
	{
		name: 'metadata',
		options: {
			experimentalDecorators: true,
			emitDecoratorMetadata: true,
		},
		source: 'let seen = "none"; Reflect.metadata = (key, value) => () => { if (key === "design:type") seen = value.name; }; const mark = () => {}; class C { @mark x: number = 1; }; globalThis.audit = seen;',
		expected: 'Number',
	},
	{
		name: 'type-import',
		source: 'import type { T } from "dep"; const x: T = 1; globalThis.audit = [x, globalThis.loads];',
		expected: [1, 0],
	},
	{
		name: 'unused-import',
		source: 'import { T } from "dep"; const x: T = 1; globalThis.audit = [x, globalThis.loads];',
		expected: [1, 0],
	},
	{
		name: 'verbatim-import',
		options: { verbatimModuleSyntax: true },
		source: 'import { T } from "dep"; const x: T = 1; globalThis.audit = [x, globalThis.loads];',
		expected: [1, 1],
	},
	{
		name: 'qualified-alias',
		source: 'import { N } from "dep"; import T = N.T; const x: T = 1; globalThis.audit = [x, globalThis.loads];',
		expected: [1, 0],
	},
	{
		name: 'optional-chain',
		source: 'const value: { x?: number } = {}; globalThis.audit = value?.x ?? 9;',
		expected: 9,
	},
];

export const benchmarkSource = Array.from({ length: 80 }, (_, index) => `export class Item${index} { constructor(public value: number) {} read(): number { return this.value ?? ${index}; } }`).join('\n');
