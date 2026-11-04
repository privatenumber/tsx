export const backends = ['node-strip', 'typescript', 'tsrs', 'tsc-rs', 'esbuild', 'oxc-transform'];

export const compilerOptions = {
	module: 'esnext',
	target: 'es2022',
	useDefineForClassFields: true,
	verbatimModuleSyntax: true,
};

const functions = Array.from({ length: 80 }, (_, index) => `function add${index}<T extends number>(value: T): number { return value + ${index}; }`).join('\n');
const declarations = Array.from({ length: 600 }, (_, index) => `export interface Record${index} { readonly id: number; label?: string; values: ReadonlyArray<number>; }\nexport type Selected${index} = Pick<Record${index}, 'id'> & { active: boolean };`).join('\n');

export const corpora = [
	{
		name: 'small-expressions',
		source: `type Pair = readonly [number, number];
interface Item { value: number }
const pair = [3, 7] as const satisfies Pair;
const item: Item = { value: pair[0] + pair[1] };
export const result: number = item!.value;
export const marker: string = 'small';`,
		expected: {
			result: 10,
			marker: 'small',
		},
	},
	{
		name: 'medium-functions',
		source: `${functions}\nconst callbacks: Array<(value: number) => number> = [${Array.from({ length: 80 }, (_, index) => `add${index}`).join(',')}];\nexport const result = callbacks.reduce((sum: number, callback) => sum + callback(2), 0);\nexport const marker = 'functions';`,
		expected: {
			result: 3320,
			marker: 'functions',
		},
	},
	{
		name: 'large-type-heavy',
		source: `${declarations}\nclass Counter<T extends number> { value: T; constructor(value: T) { this.value = value; } read(): number { return this.value; } }\nconst counter = new Counter(42);\nexport const result: number = counter.read();\nexport const marker = 'types';`,
		expected: {
			result: 42,
			marker: 'types',
		},
	},
];
