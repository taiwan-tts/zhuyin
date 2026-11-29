// 獨立工具：把 official-chars.json 轉置成「讀音 → 字陣列」，
// 輸出到專案根目錄（official-readings.json）。
//
// 規則：
//   - key = 所有可能的讀音（注音一式）
//   - value = 所有可能發成該讀音的字之陣列
//   - 輸出格式：頂層 prettify 一層，每個 value 陣列寫在同一行。
//
// 與主資料管線無關，純粹是一次性的資料匯出工具。

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const IN = join(ROOT, "build", "official", "official-chars.json");
const OUT = join(ROOT, "build", "official", "official-readings.json");

function main() {
	if (!existsSync(IN)) {
		console.error(`找不到輸入檔：${IN}`);
		console.error("請先跑 node tools/official-export/export-official-chars.js 產生。");
		process.exit(1);
	}

	const chars = JSON.parse(readFileSync(IN, "utf8"));

	// 讀音 → 字陣列（保留字加入的先後，去重）
	const map = new Map();
	for (const [ch, readings] of Object.entries(chars)) {
		for (const zh of readings) {
			if (!map.has(zh)) map.set(zh, []);
			const list = map.get(zh);
			if (!list.includes(ch)) list.push(ch);
		}
	}

	// 依讀音排序輸出穩定
	const keys = [...map.keys()].sort();

	// 手動組裝：頂層每個 key 一行縮排（一層 tab），value 陣列壓成同一行。
	const lines = keys.map(
		(k) => `\t${JSON.stringify(k)}: ${JSON.stringify(map.get(k))}`
	);
	const json = "{\n" + lines.join(",\n") + "\n}\n";
	mkdirSync(dirname(OUT), { recursive: true });
	writeFileSync(OUT, json, "utf8");

	console.log(`已產生 ${OUT}`);
	console.log(`  共 ${keys.length} 種讀音`);
}

main();
