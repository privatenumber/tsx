import fs from 'node:fs/promises';
import path from 'node:path';

export const createFixtures = async (root, tinyOnly) => {
	const fixtures = [];
	for (const [name, modules, declarations] of tinyOnly ? [['tiny', 1, 1]] : [['tiny', 1, 1], ['many-small-modules', 100, 4], ['larger-modules', 8, 1000]]) {
		const directory = path.join(root, name);
		await fs.mkdir(directory);
		let expected = 0;
		let sourceBytes = 0;
		for (const extension of ['mjs', 'mts']) {
			const typed = extension === 'mts';
			const imports = [];
			for (let moduleIndex = 0; moduleIndex < modules; moduleIndex += 1) {
				const lines = typed ? ['type Value = number;'] : [];
				let total = 0;
				for (let index = 0; index < declarations; index += 1) {
					const value = moduleIndex + index + 1;
					total += value;
					lines.push(`const value${index}${typed ? ': Value' : ''} = ${value};`);
				}
				lines.push(`export const result${typed ? ': Value' : ''} = ${Array.from({ length: declarations }, (_, index) => `value${index}`).join(' + ')};`);
				const source = `${lines.join('\n')}\n`;
				await fs.writeFile(path.join(directory, `module-${moduleIndex}.${extension}`), source);
				if (typed) {
					expected += total;
					sourceBytes += Buffer.byteLength(source);
				}
				imports.push(`import { result as result${moduleIndex} } from './module-${moduleIndex}.${extension}';`);
			}
			const entry = `${imports.join('\n')}\nconsole.log(JSON.stringify({ result: ${Array.from({ length: modules }, (_, index) => `result${index}`).join(' + ')} }));\n`;
			await fs.writeFile(path.join(directory, `app.${extension}`), entry);
			if (typed) { sourceBytes += Buffer.byteLength(entry); }
		}
		fixtures.push({
			name,
			directory,
			modules: modules + 1,
			declarations: modules * declarations,
			sourceBytes,
			stdout: `${JSON.stringify({ result: expected })}\n`,
		});
	}
	return fixtures;
};
