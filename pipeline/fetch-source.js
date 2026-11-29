// 下載外部來源到 build/cache/，並核對 sha256（版本鎖定在 pipeline/lib/sources.js）。
//   1. moedict-data 的壓縮辭典（dict-revised.json.xz）：建置的主要來源。
//   2. 教育部官方原始檔（zip → xlsx）：只有重新產生 src/assets/official-primary-hints.json
//      或使用 tools/official-export/ 時才需要，加 --official 才下載。
//
// 用法：node pipeline/fetch-source.js             快取缺少或雜湊不符時下載 moedict
//       node pipeline/fetch-source.js --official  同時處理教育部官方檔

import { mkdir, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { unzipSync } from "fflate";
import { MOEDICT, OFFICIAL } from "./lib/sources.js";

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export const cacheValid = (src) => existsSync(src.path) && sha256(readFileSync(src.path)) === src.sha256;

async function download(url) {
	console.log(`下載：${url}`);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`下載失敗：HTTP ${res.status} ${res.statusText}`);
	return Buffer.from(await res.arrayBuffer());
}

/** 寫入前核對雜湊，避免把錯誤的檔案留在快取裡 */
async function save(src, buf) {
	const got = sha256(buf);
	if (got !== src.sha256) {
		throw new Error(`雜湊不符：${src.path}\n  預期 ${src.sha256}\n  實際 ${got}\n來源可能已更新，請確認後修改 pipeline/lib/sources.js`);
	}
	await mkdir(dirname(src.path), { recursive: true });
	await writeFile(src.path, buf);
	console.log(`已存檔：${src.path}（${(buf.length / 1024 / 1024).toFixed(2)} MB）`);
}

async function fetchMoedict() {
	await save(MOEDICT, await download(MOEDICT.url));
}

async function fetchOfficial() {
	// zip 內含兩個 xlsx：主資料檔與「欄位說明」檔；檔名為 Big5，fflate 解出會亂碼，
	// 所以以「最大的 .xlsx」判定為主資料檔，另存為固定 ASCII 檔名。
	const files = unzipSync(new Uint8Array(await download(OFFICIAL.url)));
	let biggest = null;
	for (const [name, data] of Object.entries(files)) {
		if (!name.toLowerCase().endsWith(".xlsx")) continue;
		if (!biggest || data.length > biggest.data.length) biggest = { name, data };
	}
	if (!biggest) throw new Error("官方 zip 內找不到 .xlsx 檔");
	await save(OFFICIAL, Buffer.from(biggest.data));
}

async function main() {
	const jobs = [[MOEDICT, fetchMoedict]];
	if (process.argv.includes("--official")) jobs.push([OFFICIAL, fetchOfficial]);
	for (const [src, job] of jobs) {
		if (cacheValid(src)) {
			console.log(`快取已是鎖定的版本：${src.path}`);
			continue;
		}
		await job();
	}
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("pipeline/fetch-source.js")) {
	main().catch((err) => {
		console.error(err.message ?? err);
		process.exit(1);
	});
}
