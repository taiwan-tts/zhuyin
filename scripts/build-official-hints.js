// 從教育部官方原始檔（dict-revised-official.xlsx）抽出「多音字 → 主要讀音」對應，
// 產生 build/official-primary-hints.json 供 build.js 矯正 moedict 順序。
//
// 動機：moedict heteronyms 順序不可靠（已知 862 個多音字 moedict 第一筆 ≠ 教育部 po=1），
// 教育部「多音排序」欄（po=1 為主要讀音）是更權威的順序來源。
//
// 設計：抽到的 hint 是「建議的 primary」，但**不是最高優先級**——
// 審定表（folk-candidates / folk2-candidates）與手動矯正清單仍可覆蓋。
// 這層只在「moedict 順序明顯不對、且沒有人工審定」的情況下生效。

import ExcelJS from "exceljs";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OFFICIAL = join(ROOT, "source", "cache", "dict-revised-official.xlsx");
const OUT = join(ROOT, "build", "official-primary-hints.json");

const NEUTRAL = "˙";
const normNeutral = (z) => (z.startsWith(NEUTRAL) ? z.slice(1) + NEUTRAL : z);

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
		console.error("請先跑 pnpm run fetch 下載。");
		process.exit(1);
	}

	const wb = new ExcelJS.Workbook();
	await wb.xlsx.readFile(OFFICIAL);
	const sheet = wb.worksheets[0];

	// 字 → po=1 的注音（只取主要讀音）
	const hints = {};
	const stats = { total: 0, multiReading: 0 };

	// 字 → [{po, zh}]，先收集再篩 po=1
	const buckets = {};
	sheet.eachRow((row, rn) => {
		if (rn === 1) return;
		const name = cell(row, 1);
		if (cell(row, 3) !== "1") return; // 只看單字（字數=1）
		if ([...name].length !== 1) return;
		const po = Number(cell(row, 8));
		const zh = normNeutral(cell(row, 9));
		if (!po || !zh) return;
		(buckets[name] ??= []).push({ po, zh });
	});

	for (const [ch, list] of Object.entries(buckets)) {
		stats.total++;
		if (list.length > 1) stats.multiReading++;
		const primary = list.find((x) => x.po === 1);
		if (!primary) continue;
		hints[ch] = primary.zh;
	}

	mkdirSync(dirname(OUT), { recursive: true });
	const out = {
		_comment:
			"由 build-official-hints.js 從教育部《重編國語辭典修訂本》官方檔抽出。" +
			"每筆為「字 → po=1（主要讀音）注音」。build.js 讀此檔當 primary hint 來源之一。",
		_total: Object.keys(hints).length,
		hints,
	};
	writeFileSync(OUT, JSON.stringify(out, null, "\t") + "\n", "utf8");

	console.log(`已產生 build/official-primary-hints.json`);
	console.log(
		`  共 ${stats.total} 字（其中 ${stats.multiReading} 多音字），抽出 ${Object.keys(hints).length} 筆 hint`
	);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
