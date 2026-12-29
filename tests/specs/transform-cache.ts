import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import { once } from 'node:events';
import { setImmediate as waitForImmediate } from 'node:timers/promises';
import {
	describe, test, expect, skip,
} from 'manten';
import { createFixture } from 'fs-fixture';
import { execaNode } from 'execa';
import { spyOn } from 'tinyspy';
import { FileCache } from '../../src/utils/transform/cache.js';
import { isSafeCacheParent } from '../../src/utils/temporary-directory.js';

type CacheValue = {
	value: string;
};

const getTime = () => Math.floor(Date.now() / 1e8);
const getKey = (index: number) => index.toString(16).padStart(40, '0');

export const transformCacheSpec = () => describe('transform cache', async () => {
	await test('requires a trusted parent owner and sticky writable permissions', () => {
		expect(isSafeCacheParent({
			mode: 0o1777,
			uid: 123,
		}, 456)).toBe(false);
		expect(isSafeCacheParent({
			mode: 0o755,
			uid: 123,
		}, 456)).toBe(false);
		expect(isSafeCacheParent({
			mode: 0o1777,
			uid: 0,
		}, 456)).toBe(true);
		expect(isSafeCacheParent({
			mode: 0o700,
			uid: 456,
		}, 456)).toBe(true);
		expect(isSafeCacheParent({
			mode: 0o777,
			uid: 0,
		}, 456)).toBe(false);
	});

	await test('stops using a replaced cache directory', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		await using fixture = await createFixture();
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(getKey(1))).toBeUndefined();
		await fs.promises.rename(fixture.getPath('cache'), fixture.getPath('original'));
		await fs.promises.mkdir(fixture.getPath('cache'), { mode: 0o700 });
		const entry = `${getTime()}-${getKey(2)}`;
		await fixture.writeFile(`cache/${entry}`, JSON.stringify({ value: 'planted' }));
		expect(cache.get(getKey(2))).toBeUndefined();
		using writeFile = spyOn(fs.promises, 'writeFile');
		cache.set(getKey(3), { value: 'memory' });
		expect(writeFile.callCount).toBe(0);
		expect(cache.get(getKey(3))).toStrictEqual({ value: 'memory' });
		await cache.expireDiskCache();
		await waitForImmediate();
		expect(await fixture.readdir('cache')).toStrictEqual([entry]);
	});

	await test('stops expiry when the directory changes between batches', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		await using fixture = await createFixture();
		const cacheDirectory = fixture.getPath('cache');
		const cache = new FileCache<CacheValue>(cacheDirectory);
		expect(cache.get(getKey(0))).toBeUndefined();
		const time = getTime() - 8;
		await Promise.all(Array.from({ length: 130 }, (_, index) => (
			fixture.writeFile(`cache/${time}-${getKey(index)}`, '{}')
		)));
		const replacementEntry = `${time}-${getKey(999)}`;
		const unlink = fs.promises.unlink.bind(fs.promises);
		let deleted = 0;
		using unlinkSpy = spyOn(fs.promises, 'unlink');
		unlinkSpy.willCall(async (entryPath) => {
			await unlink(entryPath);
			if (!String(entryPath).startsWith(`${cacheDirectory}/`)) {
				return;
			}
			deleted += 1;
			// The claim can occupy one of the first 64 directory entries.
			if (deleted === 63) {
				await fs.promises.rename(cacheDirectory, fixture.getPath('original'));
				await fs.promises.mkdir(cacheDirectory, { mode: 0o700 });
				await fixture.writeFile(`cache/${replacementEntry}`, 'keep');
			}
		});
		await cache.expireDiskCache();
		expect([63, 64]).toContain(deleted);
		expect(await fixture.readFile(`cache/${replacementEntry}`, 'utf8')).toBe('keep');
	});

	await test('reads an existing private cache when directory creation is denied', async () => {
		const key = getKey(1);
		await using fixture = await createFixture({
			[`cache/${getTime()}-${key}`]: JSON.stringify({ value: 'cached' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		using mkdir = spyOn(fs, 'mkdirSync');
		mkdir.willCall(() => {
			throw new Error('EACCES');
		});
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(key)).toStrictEqual({ value: 'cached' });
		expect(mkdir.callCount).toBe(0);
	});
	await test('creates private cache directories and files', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		await using fixture = await createFixture();
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		using writeFile = spyOn(fs.promises, 'writeFile');
		using rename = spyOn(fs.promises, 'rename');
		using expiry = spyOn(cache, 'expireDiskCache');
		cache.set(getKey(1), { value: 'private' });
		await Promise.all([...writeFile.returns, ...expiry.returns]);
		await Promise.all(rename.returns);
		const directory = await fs.promises.stat(fixture.getPath('cache'));
		const entries = await fixture.readdir('cache');
		expect(entries.sort()).toStrictEqual([`${getTime()}-${getKey(1)}`, `${getTime()}-expiry`]);
		expect(directory.mode % 0o1000).toBe(0o700);
		for (const entry of entries) {
			const file = await fs.promises.stat(fixture.getPath('cache', entry));
			expect(file.mode % 0o1000).toBe(0o600);
		}
	});

	await test('does not write private data through an existing hard link', async () => {
		await using fixture = await createFixture({ shared: 'keep' });
		const key = getKey(1);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(key)).toBeUndefined();
		await fs.promises.link(fixture.getPath('shared'), fixture.getPath(`cache/${getTime()}-${key}`));
		using writeFile = spyOn(fs.promises, 'writeFile');
		using rename = spyOn(fs.promises, 'rename');
		using expiry = spyOn(cache, 'expireDiskCache');
		cache.set(key, { value: 'private' });
		await Promise.allSettled(writeFile.returns);
		await Promise.allSettled(rename.returns);
		await Promise.all(expiry.returns);
		expect(await fixture.readFile('shared', 'utf8')).toBe('keep');
		expect(cache.get(key)).toStrictEqual({ value: 'private' });
	});

	await test('replaces empty or truncated cache records and cleans up expired temp files', async () => {
		const emptyKey = getKey(1);
		const truncatedKey = getKey(2);
		const time = getTime();
		const staleTemporary = `cache/${time - 8}-${emptyKey}.deadbeef1234.tmp`;
		await using fixture = await createFixture({
			[`cache/${time}-${emptyKey}`]: '',
			[`cache/${time}-${truncatedKey}`]: '{"partial":',
			[staleTemporary]: '{"partial":',
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(emptyKey)).toBeUndefined();
		expect(cache.get(truncatedKey)).toBeUndefined();

		using writeFile = spyOn(fs.promises, 'writeFile');
		using rename = spyOn(fs.promises, 'rename');
		using expiry = spyOn(cache, 'expireDiskCache');
		cache.set(emptyKey, { value: 'recovered-empty' });
		cache.set(truncatedKey, { value: 'recovered-truncated' });
		await Promise.allSettled(writeFile.returns);
		await Promise.allSettled(rename.returns);
		await Promise.all(expiry.returns);

		const reader = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(reader.get(emptyKey)).toStrictEqual({ value: 'recovered-empty' });
		expect(reader.get(truncatedKey)).toStrictEqual({ value: 'recovered-truncated' });
		expect(await fixture.exists(staleTemporary)).toBe(false);
	});

	await test('uses memory only for an open cache directory', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		const key = getKey(1);
		const entry = `${getTime()}-${key}`;
		await using fixture = await createFixture({
			[`cache/${entry}`]: JSON.stringify({ value: 'existing' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o755);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(key)).toBeUndefined();
		cache.set(getKey(2), { value: 'memory' });
		expect(cache.get(getKey(2))).toStrictEqual({ value: 'memory' });
		await cache.expireDiskCache();
		await waitForImmediate();
		const directory = await fs.promises.stat(fixture.getPath('cache'));
		expect(directory.mode % 0o1000).toBe(0o755);
		expect(await fixture.readdir('cache')).toStrictEqual([entry]);
		expect(await fixture.readFile(`cache/${entry}`, 'utf8')).toBe(JSON.stringify({ value: 'existing' }));
	});

	await test('uses memory only when the cache parent is writable without sticky bit', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		const key = getKey(1);
		const entry = `${getTime()}-${key}`;
		await using fixture = await createFixture({
			[`parent/cache/${entry}`]: JSON.stringify({ value: 'planted' }),
		});
		await fs.promises.chmod(fixture.getPath('parent'), 0o777);
		await fs.promises.chmod(fixture.getPath('parent/cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('parent/cache'));
		expect(cache.get(key)).toBeUndefined();
		cache.set(getKey(2), { value: 'memory' });
		expect(cache.get(getKey(2))).toStrictEqual({ value: 'memory' });
		await cache.expireDiskCache();
		await waitForImmediate();
		expect(await fixture.readdir('parent/cache')).toStrictEqual([entry]);
	});

	await test('does not create a cache directory in an unsafe parent', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		await using fixture = await createFixture({ 'parent/sentinel': '' });
		await fs.promises.chmod(fixture.getPath('parent'), 0o777);
		const cache = new FileCache<CacheValue>(fixture.getPath('parent/cache'));
		cache.set(getKey(1), { value: 'memory' });
		expect(await fixture.exists('parent/cache')).toBe(false);
	});

	await test('trusts a private cache under a sticky writable parent', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		const key = getKey(1);
		await using fixture = await createFixture({
			[`parent/cache/${getTime()}-${key}`]: JSON.stringify({ value: 'trusted' }),
		});
		await fs.promises.chmod(fixture.getPath('parent'), 0o1777);
		await fs.promises.chmod(fixture.getPath('parent/cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('parent/cache'));
		expect(cache.get(key)).toStrictEqual({ value: 'trusted' });
	});

	await test('uses memory only for a symlinked cache directory', async () => {
		if (process.platform === 'win32') {
			skip('POSIX symlinks');
		}
		const key = getKey(1);
		const entry = `${getTime()}-${key}`;
		const expiredEntry = `${getTime() - 8}-${getKey(3)}`;
		await using fixture = await createFixture({
			[`target/${entry}`]: JSON.stringify({ value: 'planted' }),
			[`target/${expiredEntry}`]: '{}',
		});
		await fs.promises.symlink(fixture.getPath('target'), fixture.getPath('cache'));
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		expect(cache.get(key)).toBeUndefined();
		cache.set(getKey(2), { value: 'memory' });
		expect(cache.get(getKey(2))).toStrictEqual({ value: 'memory' });
		await cache.expireDiskCache();
		const writer = new FileCache<CacheValue>(fixture.getPath('cache'));
		writer.set(getKey(4), { value: 'writer' });
		const expiration = new FileCache<CacheValue>(fixture.getPath('cache'));
		await expiration.expireDiskCache();
		await waitForImmediate();
		const entries = await fixture.readdir('target');
		expect(entries.sort()).toStrictEqual([entry, expiredEntry].sort());
		expect(await fixture.readFile(`target/${entry}`, 'utf8')).toBe(JSON.stringify({ value: 'planted' }));
	});

	await test('preserves unrelated files in the legacy temp directory', async () => {
		const userId = process.geteuid?.() ?? os.userInfo().username;
		const legacyEntry = `${getTime()}-${getKey(1)}`;
		const legacyLink = `${getTime()}-${getKey(2)}`;
		await using fixture = await createFixture({
			'tsx/unrelated.txt': 'keep',
			[`tsx-${userId}/legacy-entry`]: 'keep old cache',
			[`tsx-${userId}/${legacyEntry}`]: 'old cache',
			sentinel: 'keep target',
			'entry.ts': 'const value: number = 1; setTimeout(() => console.log(value), 200);',
		});
		if (process.platform !== 'win32') {
			await fs.promises.symlink(fixture.getPath('sentinel'), fixture.getPath(`tsx-${userId}/${legacyLink}`));
		}
		const temporaryDirectory = fixture.path;
		const run = () => execaNode(fixture.getPath('entry.ts'), {
			nodeOptions: ['--import', new URL('../../dist/loader.mjs', import.meta.url).toString()],
			env: {
				TMPDIR: temporaryDirectory,
				TMP: temporaryDirectory,
				TEMP: temporaryDirectory,
				TSX_DISABLE_CACHE: undefined,
				NODE_OPTIONS: undefined,
			},
		});

		const cold = await run();
		expect(cold.stdout).toBe('1');
		const temporaryEntries = await fixture.readdir('.');
		const cacheDirectory = temporaryEntries.find(name => name.startsWith('tsx-cache-'));
		expect(cacheDirectory).toBeDefined();
		const cacheEntries = await fixture.readdir(`${cacheDirectory}`);
		expect(cacheEntries.some(name => /^\d+-[\da-f]{40}$/.test(name))).toBe(true);
		expect(await fixture.readFile('tsx/unrelated.txt', 'utf8')).toBe('keep');
		expect(await fixture.readFile(`tsx-${userId}/legacy-entry`, 'utf8')).toBe('keep old cache');
		if (process.platform !== 'win32') {
			expect(await fixture.exists(`tsx-${userId}/${legacyEntry}`)).toBe(false);
			expect(await fixture.exists(`tsx-${userId}/${legacyLink}`)).toBe(false);
			expect(await fixture.readFile('sentinel', 'utf8')).toBe('keep target');

			// Older installations can write more entries between warm runs.
			await fixture.writeFile(`tsx-${userId}/${legacyEntry}`, 'old cache');
			const warm = await run();
			expect(warm.stdout).toBe('1');
			expect(await fixture.exists(`tsx-${userId}/${legacyEntry}`)).toBe(false);
		}
	});

	await test('preserves a live legacy IPC socket during cleanup', async () => {
		if (process.platform === 'win32') {
			skip('POSIX sockets');
		}
		const userId = process.geteuid!();
		const legacyEntry = `${getTime()}-${getKey(1)}`;
		await using fixture = await createFixture({
			[`tsx-${userId}/sentinel`]: '',
			[`tsx-${userId}/${legacyEntry}`]: 'old cache',
			'entry.ts': 'const value: number = 1; setTimeout(() => console.log(value), 200);',
		});
		const socketPath = fixture.getPath(`tsx-${userId}/s`);
		if (Buffer.byteLength(socketPath) > 100) {
			skip('Temporary path is too long for a Unix socket');
		}
		const server = net.createServer();
		server.listen(socketPath);
		await once(server, 'listening');
		try {
			await execaNode(fixture.getPath('entry.ts'), {
				nodeOptions: ['--import', new URL('../../dist/loader.mjs', import.meta.url).toString()],
				env: {
					TMPDIR: fixture.path,
					TMP: fixture.path,
					TEMP: fixture.path,
					TSX_DISABLE_CACHE: undefined,
					NODE_OPTIONS: undefined,
				},
			});
			const socket = await fs.promises.lstat(socketPath);
			expect(socket.isSocket()).toBe(true);
			expect(await fixture.exists(`tsx-${userId}/${legacyEntry}`)).toBe(false);
		} finally {
			await new Promise<void>((resolve) => {
				server.close(() => resolve());
			});
		}
	});

	await test('cleans legacy entries when the new cache is untrusted', async () => {
		if (process.platform === 'win32') {
			skip('POSIX permissions');
		}
		const userId = process.geteuid!();
		const legacyEntry = `${getTime()}-${getKey(1)}`;
		await using fixture = await createFixture({
			[`tsx-${userId}/${legacyEntry}`]: 'old cache',
			[`tsx-cache-${userId}/sentinel`]: 'keep',
			'entry.ts': 'const value: number = 1; setTimeout(() => console.log(value), 200);',
		});
		await fs.promises.chmod(fixture.getPath(`tsx-cache-${userId}`), 0o755);
		const { stdout } = await execaNode(fixture.getPath('entry.ts'), {
			nodeOptions: ['--import', new URL('../../dist/loader.mjs', import.meta.url).toString()],
			env: {
				TMPDIR: fixture.path,
				TMP: fixture.path,
				TEMP: fixture.path,
				TSX_DISABLE_CACHE: undefined,
				NODE_OPTIONS: undefined,
			},
		});
		expect(stdout).toBe('1');
		expect(await fixture.exists(`tsx-${userId}/${legacyEntry}`)).toBe(false);
		expect(await fixture.readdir(`tsx-cache-${userId}`)).toStrictEqual(['sentinel']);
	});

	await test('does not call readdirSync during lookup', async () => {
		await using fixture = await createFixture();
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);
		using readDirectory = spyOn(fs, 'readdirSync');

		expect(cache.get(getKey(0))).toBeUndefined();
		expect(readDirectory.callCount).toBe(0);
	});

	await test('does not maintain the cache for read-only misses', async () => {
		await using fixture = await createFixture({
			[`cache/${getTime() - 8}-${getKey(1)}`]: '{}',
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);

		expect(cache.get(getKey(0))).toBeUndefined();
		await waitForImmediate();
		expect(await fixture.readdir('cache')).toHaveLength(1);
	});

	await test('finds a warm entry among many unrelated entries', async () => {
		const time = getTime();
		const targetKey = 'f'.repeat(40);
		const files = Object.fromEntries(Array.from(
			{ length: 2000 },
			(_, index) => [
				`cache/${time}-${getKey(index)}`,
				JSON.stringify({ value: `unrelated-${index}` }),
			],
		));
		files[`cache/${time}-${targetKey}`] = JSON.stringify({ value: 'target' });
		await using fixture = await createFixture(files);
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);

		expect(cache.get(targetKey)).toStrictEqual({ value: 'target' });
	});

	await test('ignores malformed cache file names', async () => {
		const time = getTime();
		const invalidTimeKey = getKey(1);
		const extraSegmentKey = getKey(2);
		const validKey = getKey(3);
		await using fixture = await createFixture({
			'cache/not-a-cache-file': '{}',
			[`cache/invalid-${invalidTimeKey}`]: JSON.stringify({ value: 'invalid time' }),
			[`cache/${time}-${extraSegmentKey}-extra`]: JSON.stringify({ value: 'extra segment' }),
			[`cache/${time}-${validKey}`]: JSON.stringify({ value: 'valid' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);

		expect(cache.get(invalidTimeKey)).toBeUndefined();
		expect(cache.get(extraSegmentKey)).toBeUndefined();
		expect(cache.get(validKey)).toStrictEqual({ value: 'valid' });
	});

	await test('falls back when the newest cache entry is corrupt', async () => {
		const time = getTime();
		const key = getKey(1);
		await using fixture = await createFixture({
			[`cache/${time - 1}-${key}`]: JSON.stringify({ value: 'older valid' }),
			[`cache/${time}-${key}`]: 'invalid JSON',
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);

		expect(cache.get(key)).toStrictEqual({ value: 'older valid' });
		await waitForImmediate();
		expect(await fixture.readFile(`cache/${time}-${key}`, 'utf8')).toBe('invalid JSON');
	});

	await test('only reads entries in the live retention window', async () => {
		const time = getTime();
		await using fixture = await createFixture({
			[`cache/${time - 7}-${getKey(1)}`]: JSON.stringify({ value: 'live' }),
			[`cache/${time - 8}-${getKey(2)}`]: JSON.stringify({ value: 'expired' }),
			[`cache/${time + 1}-${getKey(3)}`]: JSON.stringify({ value: 'future' }),
			[`cache/${time}-${getKey(4)}`]: 'invalid JSON',
			[`cache/${time - 8}-${getKey(4)}`]: JSON.stringify({ value: 'expired fallback' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));

		expect(cache.get(getKey(1))).toStrictEqual({ value: 'live' });
		expect(cache.get(getKey(2))).toBeUndefined();
		expect(cache.get(getKey(3))).toBeUndefined();
		expect(cache.get(getKey(4))).toBeUndefined();
	});

	await test('updates the lookup window when the time bucket rolls over', async () => {
		const time = getTime();
		await using fixture = await createFixture({
			[`cache/${time}-${getKey(1)}`]: JSON.stringify({ value: 'current' }),
			[`cache/${time - 7}-${getKey(2)}`]: JSON.stringify({ value: 'boundary' }),
			[`cache/${time + 1}-${getKey(3)}`]: JSON.stringify({ value: 'next' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));
		using dateNow = spyOn(Date, 'now');
		dateNow.willCall(() => time * 1e8);
		expect(cache.get(getKey(2))).toStrictEqual({ value: 'boundary' });
		expect(cache.get(getKey(3))).toBeUndefined();
		cache.delete(getKey(2));

		dateNow.willCall(() => (time + 1) * 1e8);
		expect(cache.get(getKey(1))).toStrictEqual({ value: 'current' });
		expect(cache.get(getKey(2))).toBeUndefined();
		expect(cache.get(getKey(3))).toStrictEqual({ value: 'next' });
	});

	await test('prefers the newest valid entry and retains it in memory', async () => {
		const time = getTime();
		const key = getKey(1);
		await using fixture = await createFixture({
			[`cache/${time - 1}-${key}`]: JSON.stringify({ value: 'older' }),
			[`cache/${time}-${key}`]: JSON.stringify({ value: 'newest' }),
		});
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));

		const value = cache.get(key);
		expect(value).toStrictEqual({ value: 'newest' });
		await fs.promises.unlink(fixture.getPath(`cache/${time}-${key}`));
		await fs.promises.unlink(fixture.getPath(`cache/${time - 1}-${key}`));
		expect(cache.get(key)).toBe(value);
	});

	await test('competing writers share one expiry scan per time bucket', async () => {
		const time = getTime();
		await using fixture = await createFixture();
		const directory = fixture.getPath('cache');
		const first = new FileCache<CacheValue>(directory);
		const second = new FileCache<CacheValue>(directory);
		using dateNow = spyOn(Date, 'now');
		dateNow.willCall(() => time * 1e8);
		using openDirectory = spyOn(fs.promises, 'opendir');
		await Promise.all([first.expireDiskCache(), second.expireDiskCache()]);
		expect(openDirectory.callCount).toBe(1);

		const boundary = `cache/${time - 7}-${getKey(1)}`;
		await fixture.writeFile(boundary, '{}');
		await new FileCache<CacheValue>(directory).expireDiskCache();
		expect(openDirectory.callCount).toBe(1);
		dateNow.willCall(() => (time + 1) * 1e8);
		await first.expireDiskCache();
		expect(openDirectory.callCount).toBe(2);
		expect(await fixture.exists(boundary)).toBe(false);
	});

	await test('streams every expired duplicate while preserving other entries', async () => {
		const time = getTime();
		const files: Record<string, string> = {};
		const preserved = [`${time}-expiry`];
		files[`cache/${time - 8}-expiry`] = '';
		for (let index = 0; index < 130; index += 1) {
			const key = getKey(index);
			files[`cache/${time - 9}-${key}`] = '{}';
			files[`cache/${time - 8}-${key}`] = '{}';
			for (const name of [`${time - 7}-${key}`, `${time}-${key}`, `${time + 1}-${key}`, `malformed-${key}`]) {
				files[`cache/${name}`] = JSON.stringify({ value: 'preserved' });
				preserved.push(name);
			}
		}
		const unsafeTime = `99999999999999999999-${getKey(0)}`;
		files[`cache/${unsafeTime}`] = '{}';
		preserved.push(unsafeTime);
		// An individual unlink failure must not interrupt the rest of the sweep.
		const directory = `${time - 8}-directory`;
		files[`cache/${directory}/sentinel`] = '';
		preserved.push(directory);
		await using fixture = await createFixture(files);
		await fs.promises.chmod(fixture.getPath('cache'), 0o700);
		const cache = new FileCache<CacheValue>(fixture.getPath('cache'));

		await cache.expireDiskCache();
		const remaining = await fixture.readdir('cache');
		expect(remaining.sort()).toStrictEqual(preserved.sort());
		expect(cache.get(getKey(0))).toStrictEqual({ value: 'preserved' });
	});

	await test('initializes safely when expiration is called directly', async () => {
		await using fixture = await createFixture();
		const cache = new FileCache<CacheValue>(
			fixture.getPath('cache'),
		);

		await cache.expireDiskCache();
		expect(await fixture.exists('cache')).toBe(true);
		expect(await fixture.readdir('cache')).toStrictEqual([`${getTime()}-expiry`]);
	});

	await test('preserves concurrent writes from separate cache instances', async () => {
		await using fixture = await createFixture();
		const cacheDirectory = fixture.getPath('cache');
		const firstCache = new FileCache<CacheValue>(cacheDirectory);
		const secondCache = new FileCache<CacheValue>(cacheDirectory);
		const reader = new FileCache<CacheValue>(cacheDirectory);
		expect(reader.get(getKey(1))).toBeUndefined();
		expect(reader.get(getKey(2))).toBeUndefined();

		using writeFileSpy = spyOn(fs.promises, 'writeFile');
		using renameSpy = spyOn(fs.promises, 'rename');
		using firstExpiry = spyOn(firstCache, 'expireDiskCache');
		using secondExpiry = spyOn(secondCache, 'expireDiskCache');

		firstCache.set(getKey(1), { value: 'first' });
		firstCache.set(getKey(1), { value: 'first' });
		secondCache.set(getKey(2), { value: 'second' });
		await Promise.allSettled(writeFileSpy.returns);
		await Promise.allSettled(renameSpy.returns);
		await Promise.all([...firstExpiry.returns, ...secondExpiry.returns]);
		expect(await fixture.readdir('cache')).toHaveLength(3);
		expect(reader.get(getKey(1))).toStrictEqual({ value: 'first' });
		expect(reader.get(getKey(2))).toStrictEqual({ value: 'second' });
	});
});
