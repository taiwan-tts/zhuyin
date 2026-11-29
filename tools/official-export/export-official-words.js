// 獨立工具：把教育部官方原始檔（dict-revised-official.xlsx）匯出成單純的
// key-value JSON，放在專案根目錄（official-words.json）。
//
// 規則：
//   - key = 所有「兩個字以上」的詞（字數 >= 2）
//   - value = 注音（注音一式，欄9）
//   - 輕聲符號正規化到音節末尾（官方為 ˙ㄗ → 本專案規範 ㄗ˙）
//   - 同一個詞若官方收錄多個讀音（破音字），整個詞不收（純 key-value 只能一對一，
//     且無法機械判斷哪個是主流，故直接略過）。
//
// 與主資料管線無關，純粹是一次性的資料匯出工具。

import ExcelJS from "exceljs";
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const OFFICIAL = join(ROOT, "build", "cache", "dict-revised-official.xlsx");
const OUT = join(ROOT, "build", "official", "official-words.json");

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

	// 先收集：詞 → 出現過的所有讀音（去重後判斷是否唯一）
	const buckets = new Map();
	sheet.eachRow((row, rn) => {
		if (rn === 1) return; // 表頭
		const name = cell(row, 1);
		if ([...name].length < 2) return; // 只要兩字以上
		const zh = normNeutral(cell(row, 9));
		if (!zh) return;
		if (!buckets.has(name)) buckets.set(name, new Set());
		buckets.get(name).add(zh);
	});

	const out = {};
	let dropped = 0;
	for (const [word, readings] of buckets) {
		if (readings.size > 1) {
			dropped++; // 多讀音的破音詞，依規則不收
			continue;
		}
		out[word] = [...readings][0];
	}

	// 依詞排序，輸出穩定
	const sorted = {};
	for (const k of Object.keys(out).sort()) sorted[k] = out[k];

	mkdirSync(dirname(OUT), { recursive: true });

	writeFileSync(OUT, JSON.stringify(sorted, null, "\t") + "\n", "utf8");

	console.log(`已產生 ${OUT}`);
	console.log(
		`  收錄 ${Object.keys(sorted).length} 詞（略過 ${dropped} 個多讀音破音詞）`
	);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
