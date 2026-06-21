// 第 2 類 folk（正音 vs 約定俗成俗讀）候選表抽取。
//
// 與第 1 類（語音/讀音對立，build-folk-candidates.js）的差別：
//   第 1 類來自教育部官方「語音/讀音」標籤，權威明確。
//   第 2 類是「教育部只標一個標準音，但台灣民間慣讀另一個」，
//   無單一權威來源，故彙整多個候選來源、全部標待審，絕不機械定案
//   （見記憶 folk-needs-human-review：來源權威性 ≠ 台灣主流唸法）。
//
// 來源：
//   A. 維基詞典《台灣常見誤讀字列表》（source/wiktionary-misreadings.json）
//      —— 詞級「誤讀 vs 標準」，已排除人名地名。誤讀＝folk 候選、標準＝std。
//   B. 教育部官方檔「又音」單字（dict-revised-official.xlsx 欄10 變體類型含「又音」）
//      —— 官方承認的異讀；用作交叉驗證標記與補充候選。
//
// 處理：
//   - 來源 A 為詞，需拆字鎖定差異字：詞內某字的主檔標準音 === 表中 std，該字即差異字，
//     其俗讀 folk 即表中 folk。保留來源詞供人工判斷「該字通用」或「僅限該詞」。
//   - 排除已被第 1 類（review/folk-candidates.json）涵蓋的字，避免重複審。
//   - 全部 decided:false 待審；輸出 review/folk2-candidates.json。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { wordOccurrences } from "./word-occurrences.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CHARACTERS = join(ROOT, "build", "characters.full.json");
const CAT1 = join(ROOT, "review", "folk-candidates.json");
const WIKI = join(ROOT, "source", "wiktionary-misreadings.json");
const OFFICIAL = join(ROOT, "source", "cache", "dict-revised-official.xlsx");
const OUT = join(ROOT, "review", "folk2-candidates.json");

const NEUTRAL = "˙";
const normNeutral = (z) => (z.startsWith(NEUTRAL) ? z.slice(1) + NEUTRAL : z);

const cell = (row, c) => {
	let v = row.getCell(c).value;
	if (v && typeof v === "object" && "richText" in v) v = v.richText.map((t) => t.text).join("");
	if (v && typeof v === "object" && "text" in v) v = v.text;
	return v == null ? "" : String(v).trim();
};

const characters = JSON.parse(readFileSync(CHARACTERS, "utf8"));
const stdsOf = (ch) => (characters[ch] ?? []).map((r) => r.std);

const WORDS = join(ROOT, "build", "words.full.json");
const words = JSON.parse(readFileSync(WORDS, "utf8"));
// 取詞在主檔 words.json 的 std（可推算者為 {} → 回傳 null）
function wordsMainStd(word) {
	const e = words[word];
	if (!e) return "(不在詞庫)";
	return e.std ?? null; // null 代表可推算（{}）
}

// 第 1 類已涵蓋的字（避免重複）
const cat1Chars = new Set(
	JSON.parse(readFileSync(CAT1, "utf8")).candidates.map((c) => c.char)
);

// --- 來源 A：維基誤讀表，拆詞鎖定差異字 ---
function fromWiktionary() {
	const wiki = JSON.parse(readFileSync(WIKI, "utf8"));
	const out = [];
	const unresolved = [];
	for (const { word, folk, std } of wiki.entries) {
		const chars = [...word];
		// 找詞內哪個字的主檔標準音 === 表中 std
		const hits = chars.filter((c) => stdsOf(c).includes(std));
		if (hits.length === 1) {
			out.push({ char: hits[0], std, folk, word });
		} else {
			// 0 個或多個對應：無法自動鎖定，記下供人工處理
			unresolved.push({ word, folk, std, hits });
		}
	}
	return { out, unresolved };
}

// --- 來源 B：官方檔「又音」單字 ---
async function fromOfficialVariants() {
	const wb = new ExcelJS.Workbook();
	await wb.xlsx.readFile(OFFICIAL);
	const sheet = wb.worksheets[0];
	// 字 → Set(又音注音)；同時記每字的所有注音以判斷哪個是「主音」
	const youyin = {}; // 字 → [又音...]
	const allReadings = {}; // 字 → [所有注音(依出現序)]
	sheet.eachRow((row, rn) => {
		if (rn === 1) return;
		if (cell(row, 3) !== "1") return;
		const name = cell(row, 1);
		if ([...name].length !== 1) return;
		const zh = normNeutral(cell(row, 9));
		if (!zh) return;
		(allReadings[name] ??= []).push(zh);
		if (cell(row, 10).includes("又")) (youyin[name] ??= []).push(zh);
	});
	return { youyin, allReadings };
}

async function main() {
	const { out: wikiOut, unresolved } = fromWiktionary();
	const { youyin } = await fromOfficialVariants();

	// 以「字 + std + folk」為鍵彙整，記錄來源
	const map = new Map();
	const keyOf = (c) => `${c.char}|${c.std}|${c.folk}`;

	for (const e of wikiOut) {
		const k = keyOf(e);
		if (!map.has(k)) {
			map.set(k, {
				kind: "char",
				char: e.char,
				suggestedStd: e.std,
				suggestedFolk: e.folk,
				sources: [],
				sourceWords: [],
				moedictStds: stdsOf(e.char),
				officialYouyin: youyin[e.char] ?? [],
				alsoInCat1: cat1Chars.has(e.char),
				// 該字在 words.json 出現的詞與各詞中的注音（判斷單字俗讀 vs 詞俗讀）
				occurrences: wordOccurrences(e.char, { limit: 10 }),
				review: true,
				decided: false,
			});
		}
		const item = map.get(k);
		if (!item.sources.includes("維基誤讀表")) item.sources.push("維基誤讀表");
		if (e.word && !item.sourceWords.includes(e.word)) item.sourceWords.push(e.word);
	}

	const charCandidates = [...map.values()].sort((a, b) =>
		a.char.localeCompare(b.char, "zh")
	);

	// --- 詞級候選（wordEntries）：俗讀無法歸於單一字、或僅限該詞 ---
	const wiki = JSON.parse(readFileSync(WIKI, "utf8"));
	const wordCandidates = (wiki.wordEntries ?? []).map((w) => ({
		kind: "word",
		char: w.word, // 沿用 char 欄當識別鍵（伺服器以 char 查找）
		word: w.word,
		suggestedStd: w.std, // 逐字陣列
		suggestedFolk: w.folk, // 逐字陣列
		note: w.note ?? "",
		sources: ["維基誤讀表"],
		// 主檔現有的詞讀音（供對照：確認官方輕聲標音是否與來源一致）
		wordsJsonStd: wordsMainStd(w.word),
		review: true,
		decided: false,
	}));

	// 人工維護的詞級 folk（source/manual-word-folk.json）
	const MANUAL = join(ROOT, "source", "manual-word-folk.json");
	if (existsSync(MANUAL)) {
		const manual = JSON.parse(readFileSync(MANUAL, "utf8"));
		for (const w of manual.wordEntries ?? []) {
			wordCandidates.push({
				kind: "word",
				char: w.word,
				word: w.word,
				suggestedStd: w.std,
				suggestedFolk: w.folk,
				note: w.why ?? w.note ?? "",
				sources: ["手動清單"],
				wordsJsonStd: wordsMainStd(w.word),
				review: true,
				decided: false,
			});
		}
	}

	const candidates = [...charCandidates, ...wordCandidates];

	mkdirSync(dirname(OUT), { recursive: true });
	const result = {
		_comment:
			"第 2 類 folk（正音 vs 台灣約定俗成俗讀）人工審定候選表。" +
			"suggestedStd=教育部標準音、suggestedFolk=台灣民間慣讀。**全部待審，勿機械定案**" +
			"（來源權威性≠主流唸法）。sourceWords 為俗讀出現的詞，供判斷『該字通用』或『僅限該詞』；" +
			"後者宜進 words 而非 characters。officialYouyin 為官方檔該字的『又音』，供交叉參考。" +
			"alsoInCat1=true 者第 1 類已處理過，通常可跳過。審定後由 build-folk-overrides 納入（待擴充）。",
		_sources: {
			A: "維基詞典《台灣常見誤讀字列表》（已排除人名地名）",
			B: "教育部官方檔『又音』（officialYouyin 欄交叉標記）",
			note:
				"教育部《重編辭典 vs 一字多音審訂表》取音差異表 PDF 經評估：字型無 Unicode 對應、" +
				"無法可靠抽取（需 OCR，注音易錯），故未納入；如需可另行 OCR 處理。",
		},
		_total: candidates.length,
		_unresolved: unresolved,
		candidates,
	};
	writeFileSync(OUT, JSON.stringify(result, null, "\t") + "\n", "utf8");

	console.log(`已產生 review/folk2-candidates.json`);
	console.log(`  字級候選：${charCandidates.length}（維基拆字 ${wikiOut.length} 筆去重）`);
	console.log(`  詞級候選：${wordCandidates.length}（wordEntries）`);
	console.log(`  無法自動鎖定差異字（_unresolved）：${unresolved.length} 筆`);
	if (unresolved.length) {
		for (const u of unresolved) {
			console.log(`    ⚠ ${u.word} folk=${u.folk} std=${u.std} 對應字數=${u.hits.length}（${u.hits.join("")}）`);
		}
	}
	const inCat1 = candidates.filter((c) => c.alsoInCat1).length;
	console.log(`  其中 ${inCat1} 字第 1 類已涵蓋（標 alsoInCat1）`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
