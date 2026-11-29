// 獨立工具：把教育部官方原始檔（dict-revised-official.xlsx）的單字匯出成
// key-value JSON，放在 build/official/official-chars.json。
//
// 規則：
//   - key = 所有「單字」（字數 == 1）
//   - value = 該字所有可能的讀音之陣列（注音一式，欄9）
//   - 依官方「多音排序」欄8（po）由小到大排序，主要讀音（po=1）在前；
//     無 po 者排在最後。
//   - 輕聲符號正規化到音節末尾（官方為 ˙ㄗ → 本專案規範 ㄗ˙）。
//   - 同字重複讀音去重。
//
// 與主資料管線無關，純粹是一次性的資料匯出工具。

import ExcelJS from "exceljs";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const OFFICIAL = join(ROOT, "build", "cache", "dict-revised-official.xlsx");
const OUT = join(ROOT, "build", "official", "official-chars.json");

const NEUTRAL = "˙";
// 把每個音節的「前置輕聲符號」移到末尾：˙ㄗ → ㄗ˙
const normNeutral = (zh) =>
	zh
		.split(" ")
		.map((s) => (s.startsWith(NEUTRAL) ? s.slice(1) + NEUTRAL : s))
		.join(" ");

const cell = (row, c) => {
	let v = row.getCell(c).value;
	if (v && typeof v === "object" && "richText" in v)
		v = v.richText.map((t) => t.text).join("");
	if (v && typeof v === "object" && "text" in v) v = v.text;
	return v == null ? "" : String(v).trim();
};

async function main() {
	if (!existsSync(OFFICIAL)) {
		console.error(`找不到官方檔：${OFFICIAL}`);
		console.error("請先執行 node pipeline/fetch-source.js --official 下載。");
		process.exit(1);
	}

	const wb = new ExcelJS.Workbook();
	await wb.xlsx.readFile(OFFICIAL);
	const sheet = wb.worksheets[0];

	// 字 → [{ po, zh }]（先收集再排序去重）
	const buckets = new Map();
	sheet.eachRow((row, rn) => {
		if (rn === 1) return; // 表頭
		const name = cell(row, 1);
		if ([...name].length !== 1) return; // 只要單字
		const zh = normNeutral(cell(row, 9));
		if (!zh) return;
		// po 缺漏時當 Infinity 排到最後
		const po = Number(cell(row, 8)) || Infinity;
		if (!buckets.has(name)) buckets.set(name, []);
		buckets.get(name).push({ po, zh });
	});

	const out = {};
	for (const [ch, list] of buckets) {
		list.sort((a, b) => a.po - b.po);
		const seen = new Set();
		const readings = [];
		for (const { zh } of list) {
			if (seen.has(zh)) continue; // 去重
			seen.add(zh);
			readings.push(zh);
		}
		out[ch] = readings;
	}

	// 依字排序，輸出穩定
	const sorted = {};
	for (const k of Object.keys(out).sort()) sorted[k] = out[k];

	mkdirSync(dirname(OUT), { recursive: true });

	writeFileSync(OUT, JSON.stringify(sorted, null, "\t") + "\n", "utf8");

	const total = Object.keys(sorted).length;
	const poly = Object.values(sorted).filter((a) => a.length > 1).length;
	console.log(`已產生 ${OUT}`);
	console.log(`  收錄 ${total} 字（其中 ${poly} 個破音字有多讀音）`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
