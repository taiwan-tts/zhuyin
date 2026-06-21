// 把 data/ 底下的精簡版主檔同步到 kid-choice Android app 的 assets 資料夾。
// data/ 是消費端最終要用的，schema 已精簡（字只含 primary、詞已移除可推算者）。
//
// 同步前會自動跑 emit-compact 確保 data/ 是最新的（依當前 build/）。

import { copyFileSync, mkdirSync, statSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DATA_DIR = join(ROOT, "data");
const TARGET_DIR =
	"C:\\Users\\Donald\\Documents\\Projects\\Games\\kid-choice\\app\\src\\main\\assets\\zhuyin-data";

const FILES = ["characters.json", "words.json"];

function fmtSize(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

console.log("產生 data/ 精簡版…");
const r = spawnSync("node", [join(__dirname, "emit-compact.js")], { stdio: "inherit" });
if (r.status !== 0) {
	console.error("emit-compact 失敗");
	process.exit(1);
}

mkdirSync(TARGET_DIR, { recursive: true });

console.log(`\n同步到：${TARGET_DIR}`);
for (const name of FILES) {
	const src = join(DATA_DIR, name);
	const dst = join(TARGET_DIR, name);
	if (!existsSync(src)) {
		console.error(`  ✗ 找不到 ${src}`);
		process.exit(1);
	}
	copyFileSync(src, dst);
	const size = statSync(dst).size;
	console.log(`  ✓ ${name}（${fmtSize(size)}）`);
}
console.log("完成。");
