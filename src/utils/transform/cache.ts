import crypto from 'node:crypto';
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
const privateFileOptions = {
	flag: 'wx',
	mode: 0o600,
};

// One writer scans per ~27.8-hour bucket. The normal sweep ages out claims.
const claimExpiry = async (directory: string, time: number) => {
	try {
		await fs.promises.writeFile(path.join(directory, `${time}-expiry`), '', privateFileOptions);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
			return false;
		}
		throw error;
	}
};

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

const writeCacheEntry = async (
	directory: string,
	time: number,
	key: string,
	content: string,
) => {
	// Keep one hyphen after the bucket prefix so expireDiskCache sweeps orphaned temp files.
	const targetPath = path.join(directory, `${time}-${key}`);
	const temporaryPath = path.join(
		directory,
		`${time}-${key}.${crypto.randomBytes(6).toString('hex')}.tmp`,
	);

	try {
		await fs.promises.writeFile(temporaryPath, content, privateFileOptions);
		await fs.promises.rename(temporaryPath, targetPath);
	} catch {
		// Expected on rename races or full disks; discard the uncommitted temp file.
		await fs.promises.unlink(temporaryPath).catch(noop);
	}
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

	private expiryBucket?: number;

	private trusted: fs.Stats | boolean | undefined;

	constructor(cacheDirectory = defaultCacheDirectory) {
		super();
		this.cacheDirectory = cacheDirectory;
	}

	private isTrusted() {
		if (this.trusted === undefined) {
			// Older installations can write legacy entries even between warm hits.
			if (this.cacheDirectory === defaultCacheDirectory) {
				removeLegacyCache().catch(noop);
			}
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

		if (value && this.isTrusted()) {
			const time = getTime();
			if (this.expiryBucket !== time) {
				this.expiryBucket = time;
				this.expireDiskCache().catch(noop);
			}

			// Write to a unique exclusive temp file and rename so a killed process never leaves
			// a partial record and existing links are replaced rather than written through.
			writeCacheEntry(
				this.cacheDirectory,
				time,
				key,
				JSON.stringify(value),
			).catch(noop);
		}

		return this;
	}

	async expireDiskCache() {
		if (!this.isTrusted()) {
			return;
		}
		const time = getTime();
		if (!await claimExpiry(this.cacheDirectory, time) || !this.isTrusted()) {
			return;
		}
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
