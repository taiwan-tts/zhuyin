// 下載兩個來源到 source/cache/：
//   1. moedict-data 的壓縮辭典（dict-revised.json.xz）：主檔（字音、詞）抽取來源。
//      解壓與抽取由 build.js 處理。
//   2. 教育部官方原始檔（dict_revised_*.zip → 內含 xlsx）：folk 俗讀音抽取來源，
//      保留 moedict 已遺失的「語音/讀音」標籤且未重排序。解壓出 xlsx 供
//      build-folk-candidates.js 使用。

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SOURCE_DIR = join(ROOT, "source", "cache");

// moedict-data 主分支的壓縮辭典檔（主檔抽取來源）
const MOEDICT_URL =
	"https://raw.githubusercontent.com/g0v/moedict-data/master/dict-revised.json.xz";
const MOEDICT_OUT = join(SOURCE_DIR, "dict-revised.json.xz");

// 教育部官方《重編國語辭典修訂本》文字資料庫（folk 來源，含語音/讀音標籤）
// 公眾授權頁：https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_reviseddict_download.html
const OFFICIAL_URL =
	"https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/dict_revised_2015_20260325.zip";
// 解壓後另存的固定 ASCII 檔名（避免 zip 內 Big5 檔名亂碼）；下游腳本讀此名。
const OFFICIAL_XLSX_NAME = "dict-revised-official.xlsx";

async function download(url) {
	console.log(`下載：${url}`);
	const res = await fetch(url);
	if (!res.ok) {
		throw new Error(`下載失敗：HTTP ${res.status} ${res.statusText}`);
	}
	return Buffer.from(await res.arrayBuffer());
}

async function fetchMoedict() {
	const buf = await download(MOEDICT_URL);
	await writeFile(MOEDICT_OUT, buf);
	console.log(`已存檔：${MOEDICT_OUT}（${(buf.length / 1024 / 1024).toFixed(2)} MB）`);
}

async function fetchOfficial() {
	const buf = await download(OFFICIAL_URL);
	// zip 內含兩個 xlsx：主資料檔與「欄位說明」檔。
	// zip 內檔名為 Big5 編碼，fflate 以 latin1 解出後中文字會亂碼；
	// 故不直接沿用 zip 內檔名，改以「最大的 .xlsx」判定為主資料檔，
	// 另存為固定 ASCII 檔名 OFFICIAL_XLSX_NAME（build-folk-candidates.js 讀此名）。
	const files = unzipSync(new Uint8Array(buf));
	let biggest = null;
	for (const [name, data] of Object.entries(files)) {
		if (!name.toLowerCase().endsWith(".xlsx")) continue;
		if (!biggest || data.length > biggest.data.length) biggest = { name, data };
	}
	if (!biggest) {
		throw new Error("官方 zip 內找不到 .xlsx 檔");
	}
	await writeFile(join(SOURCE_DIR, OFFICIAL_XLSX_NAME), Buffer.from(biggest.data));
	console.log(
		`已解壓：source/cache/${OFFICIAL_XLSX_NAME}（${(biggest.data.length / 1024 / 1024).toFixed(2)} MB）`
	);
}

async function main() {
	await mkdir(SOURCE_DIR, { recursive: true });

	await fetchMoedict();
	await fetchOfficial();

	console.log("\n接著：");
	console.log("  pnpm run build              # 從 moedict 重建主檔");
	console.log("  pnpm run folk-candidates    # 從官方檔產生 folk 審定候選表");
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
