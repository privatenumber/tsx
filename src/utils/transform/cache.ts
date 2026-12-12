import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile } from '../read-json-file.js';
import {
	prepareCacheDirectory, isPrivateCacheDirectory, isSafeCacheParent,
	cacheDirectory as defaultCacheDirectory, tmpdir,
} from '../temporary-directory.js';
import type { Transformed } from './apply-transformers.js';

const noop = () => {};
const getTime = () => Math.floor(Date.now() / 1e8);
const cacheFileNamePattern = /^(\d+)-[^-]+$/;
const legacyCacheFileNamePattern = /^\d+-[\da-f]{40}$/;
const retention = 7;
const expiryBatchSize = 64;
let legacyCleanupScheduled = false;

const removeLegacyCache = async () => {
	if (process.platform === 'win32') {
		return;
	}
	const parent = await fs.promises.stat(path.dirname(tmpdir));
	if (!isSafeCacheParent(parent, process.geteuid!())) {
		return;
	}
	const stats = await fs.promises.lstat(tmpdir);
	if (!stats.isDirectory() || stats.uid !== process.geteuid!()) {
		return;
	}
	const directory = await fs.promises.opendir(tmpdir);
	const deletions: Promise<void>[] = [];
	let scanned = 0;
	for await (const entry of directory) {
		if (legacyCacheFileNamePattern.test(entry.name)) {
			const entryPath = path.join(tmpdir, entry.name);
			deletions.push(fs.promises.lstat(entryPath).then(async (entryStats) => {
				if (entryStats.isFile() || entryStats.isSymbolicLink()) {
					await fs.promises.unlink(entryPath);
				}
			}).catch(noop));
		}
		scanned += 1;
		if (scanned === expiryBatchSize) {
			await Promise.all(deletions);
			deletions.length = 0;
			scanned = 0;
		}
	}
	await Promise.all(deletions);
};

export class FileCache<ReturnType> extends Map<string, ReturnType> {
	/**
	 * By using tmpdir, the expectation is for the OS to clean any files
	 * that haven't been read for a while.
	 *
	 * macOS - 3 days: https://superuser.com/a/187105
	 * Linux - https://serverfault.com/a/377349
	 *
	 * Note on Windows, temp files are not cleaned up automatically.
	 * https://superuser.com/a/1599897
	 */
	cacheDirectory: string;

	private initialized = false;

	private trusted: fs.Stats | boolean | undefined;

	constructor(cacheDirectory = defaultCacheDirectory) {
		super();
		this.cacheDirectory = cacheDirectory;
	}

	private isTrusted() {
		if (this.trusted === undefined) {
			this.trusted = prepareCacheDirectory(this.cacheDirectory);
			return Boolean(this.trusted);
		}
		if (typeof this.trusted === 'boolean') {
			return this.trusted;
		}
		try {
			// A check-then-use race remains because Node has no openat-style API.
			const stats = fs.lstatSync(this.cacheDirectory);
			if (
				isPrivateCacheDirectory(stats)
				&& stats.dev === this.trusted.dev
				&& stats.ino === this.trusted.ino
			) {
				return true;
			}
		} catch {}
		this.trusted = false;
		return false;
	}

	private initialize() {
		if (!this.isTrusted()) {
			return false;
		}
		if (this.initialized) {
			return true;
		}

		this.initialized = true;

		setImmediate(() => {
			this.expireDiskCache().catch(noop);
		}).unref();
		return true;
	}

	override get(key: string) {
		const memoryCacheHit = super.get(key);

		if (memoryCacheHit) {
			return memoryCacheHit;
		}
		if (!this.isTrusted()) {
			return;
		}

		// Keep reads independent of cache size; writers own maintenance.
		const time = getTime();
		for (let age = 0; age <= retention; age += 1) {
			const cachedResult = readJsonFile<ReturnType>(
				path.join(this.cacheDirectory, `${time - age}-${key}`),
			);

			if (cachedResult) {
				super.set(key, cachedResult);
				return cachedResult;
			}
			// A failed read can race a writer; don't delete it when trying older entries.
		}
	}

	override set(key: string, value: ReturnType) {
		super.set(key, value);

		if (value && this.cacheDirectory === defaultCacheDirectory && !legacyCleanupScheduled) {
			legacyCleanupScheduled = true;
			setImmediate(() => {
				removeLegacyCache().catch(noop);
			}).unref();
		}

		if (value && this.initialize()) {
			/**
			 * Time is inaccurate by ~27.7 hours to minimize data
			 * and because this level of fidelity wont matter
			 */
			const time = getTime();
			const fileName = `${time}-${key}`;
			fs.promises.writeFile(
				path.join(this.cacheDirectory, fileName),
				JSON.stringify(value),
				{ mode: 0o600 },
			).catch(noop);
		}

		return this;
	}

	async expireDiskCache() {
		if (!this.initialize()) {
			return;
		}
		const time = getTime();
		const directory = await fs.promises.opendir(this.cacheDirectory);
		const deletions: Promise<void>[] = [];
		let scanned = 0;

		// The async iterator closes the directory on completion or error.
		for await (const entry of directory) {
			if (scanned === 0 && !this.isTrusted()) {
				return;
			}
			const match = cacheFileNamePattern.exec(entry.name);
			if (match) {
				const entryTime = Number(match[1]);
				if (Number.isSafeInteger(entryTime) && time - entryTime > retention) {
					deletions.push(fs.promises.unlink(
						path.join(this.cacheDirectory, entry.name),
					).catch(noop));
				}
			}

			// Count all scanned entries, even when no files need deleting.
			scanned += 1;
			if (scanned === expiryBatchSize) {
				await Promise.all(deletions);
				deletions.length = 0;
				scanned = 0;
			}
		}

		await Promise.all(deletions);
	}
}

export default (
	process.env.TSX_DISABLE_CACHE
		? new Map<string, Transformed>()
		: new FileCache<Transformed>()
);
