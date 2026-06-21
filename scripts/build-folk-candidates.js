// 從教育部官方原始檔（保留「語音/讀音」標籤、未重排序）抽取有語音/讀音對立的單字，
// 產生供「人工審定」的候選表 review/folk-candidates.json。
//
// 為什麼需要人工審定（勿略過）：
//   使用者初步定義「語音=std、讀音=folk」，但實例顯示此對應並非總是成立
//   （例「液」「我」moedict 把讀音排成 primary，而口語常用音其實是語音）。
//   且「哪個音該當主要音(std/primary)」涉及語感判斷，必須人工逐字確認，
//   不可憑機械規則或記憶（見 CLAUDE.md 設計原則第 6 點）。
//
// 本腳本只「整合資訊、預填建議」，不做最終決定。輸出每字一條，含：
//   - 官方語音 / 官方讀音（權威來源、未重排序）
//   - moedict primary 與主檔現有 std 順序（揭露是否與官方語音一致）
//   - 兩筆讀音的釋義摘要與「參見」欄（輔助判斷）
//   - 預填 suggestedStd / suggestedFolk（= 語音 / 讀音）與 review 旗標
//
// 使用者修改本檔後，再由 build-folk-overrides.js 轉成 folk-overrides.json。

import ExcelJS from "exceljs";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wordOccurrences } from "./word-occurrences.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
// 教育部官方原始檔（由 fetch-source.js 解壓後另存的固定 ASCII 檔名）
const OFFICIAL = join(ROOT, "source", "cache", "dict-revised-official.xlsx");
const REVIEW_DIR = join(ROOT, "review");

// moedict 輕聲符號置於音節前（˙ㄅㄛ）；本資料庫規範置於末尾（ㄅㄛ˙）。
const NEUTRAL = "˙";
const normNeutral = (z) => (z.startsWith(NEUTRAL) ? z.slice(1) + NEUTRAL : z);

const cell = (row, c) => {
	let v = row.getCell(c).value;
	if (v && typeof v === "object" && "richText" in v) v = v.richText.map((t) => t.text).join("");
	if (v && typeof v === "object" && "text" in v) v = v.text;
	return v == null ? "" : String(v).trim();
};

// 欄位索引（1-based），對照官方「欄位說明」檔
const COL = {
	name: 1,        // 字詞名
	charCount: 3,   // 字數
	polyOrder: 8,   // 多音排序（1=（一）…）
	zhuyin: 9,      // 注音一式
	variantType: 10, // 變體類型 1:變 2:又音 3:語音 4:讀音
	def: 16,        // 釋義
	ref: 17,        // 多音參見訊息
};

async function loadOfficialPairs() {
	const wb = new ExcelJS.Workbook();
	await wb.xlsx.readFile(OFFICIAL);
	const sheet = wb.worksheets[0];

	// 字 → { 語音:{zh,def,ref}, 讀音:{zh,def,ref} }
	const map = {};
	sheet.eachRow((row, rn) => {
		if (rn === 1) return;
		const name = cell(row, COL.name);
		if (cell(row, COL.charCount) !== "1" || [...name].length !== 1) return;
		const vtype = cell(row, COL.variantType);
		const isYu = vtype.includes("語音");
		const isDu = vtype.includes("讀音");
		if (!isYu && !isDu) return;
		const info = {
			zh: normNeutral(cell(row, COL.zhuyin)),
			def: cell(row, COL.def).replace(/\s+/g, " ").trim().slice(0, 80),
			ref: cell(row, COL.ref).replace(/\s+/g, " ").trim(),
		};
		(map[name] ??= {})[isYu ? "語音" : "讀音"] = info;
	});
	return map;
}

async function main() {
	const characters = JSON.parse(readFileSync(join(ROOT, "build", "characters.full.json"), "utf8"));
	const map = await loadOfficialPairs();

	const candidates = [];
	let reversedCount = 0;

	for (const ch of Object.keys(map).sort()) {
		const { 語音: yu, 讀音: du } = map[ch];
		// 只處理「語音、讀音同時存在」的真正對立字
		if (!yu || !du) continue;

		const readings = characters[ch];
		const stds = readings ? readings.map((r) => r.std) : [];
		const primary = readings?.find((r) => r.primary)?.std ?? readings?.[0]?.std ?? null;

		// primary 是否被 moedict 排成讀音（與官方語音優先相反）；標 review 供人工多看一眼
		const primaryIsReading = primary === du.zh && primary !== yu.zh;
		if (primaryIsReading) reversedCount++;

		candidates.push({
			char: ch,
			// === 官方權威來源（未重排序）===
			語音: yu.zh,
			讀音: du.zh,
			// === 預填建議：依使用者定義「語音=std、讀音=folk」，但請逐字確認 ===
			suggestedStd: yu.zh,
			suggestedFolk: du.zh,
			// review=true 表示此字 moedict primary 與官方語音不符，特別需要確認
			review: primaryIsReading,
			// === 輔助判斷資訊 ===
			moedictPrimary: primary,
			moedictStds: stds,
			語音釋義: yu.def,
			讀音釋義: du.def,
			語音參見: yu.ref,
			讀音參見: du.ref,
			// 該字在 words.json 出現的詞與各詞中的注音（判斷單字俗讀 vs 詞俗讀）
			occurrences: wordOccurrences(ch, { limit: 10 }),
		});
	}

	mkdirSync(REVIEW_DIR, { recursive: true });
	const out = {
		_comment:
			"folk 俗讀音人工審定候選表。來源：教育部《重編國語辭典修訂本》官方原始檔（保留語音/讀音標籤、未重排序）。" +
			"每字一條：語音/讀音為官方原值；suggestedStd/suggestedFolk 為預填建議（語音=std、讀音=folk），" +
			"請逐字確認後修改。review=true 者其 moedict primary 與官方語音不符，最需注意。" +
			"審定完成後由 build-folk-overrides.js 轉成 data/folk-overrides.json。",
		_total: candidates.length,
		_reviewFlagged: reversedCount,
		candidates,
	};
	writeFileSync(
		join(REVIEW_DIR, "folk-candidates.json"),
		JSON.stringify(out, null, "\t") + "\n",
		"utf8"
	);

	console.log(`已產生 review/folk-candidates.json`);
	console.log(`  語音/讀音對立字：${candidates.length}`);
	console.log(`  其中 moedict primary 與官方語音不符（review=true）：${reversedCount}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
