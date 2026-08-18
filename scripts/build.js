// 抽取腳本：解壓 moedict-data 辭典，產生 characters.json 與 words.json。
//
// - characters.json：單字 → 讀音陣列（[{std, primary?}, ...]），primary 為來源第一筆。
// - words.json：多字詞 → {} 或 {std:[...]}。
//   詞一律收錄（供斷詞）；若「字本調 + 變調規則」試算結果 === 來源實際讀音，
//   則省略 std（值為 {}）；否則寫入 std（逐字實際注音）。

import { createReadStream, readFileSync, existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { decideWordReading } from "../src/word-decision.js";
import { decideCharacterReadings } from "../src/character-decision.js";
import { simplifyWords } from "../src/word-simplification.js";

// xz-decompress 是 UMD/CommonJS bundle，以 createRequire 互通匯入
const require = createRequire(import.meta.url);
const xzModule = require("xz-decompress");
const XzReadableStream = xzModule.XzReadableStream ?? xzModule.default ?? xzModule;

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SOURCE_FILE = join(ROOT, "source", "cache", "dict-revised.json.xz");
const BUILD_DIR = join(ROOT, "build");

const HAN = /\p{Script=Han}/u;
const isHan = (ch) => HAN.test(ch);
const isAllHan = (s) => [...s].every(isHan);

/** 解壓並解析來源辭典 JSON */
async function loadDict() {
	const fileStream = Readable.toWeb(createReadStream(SOURCE_FILE));
	const xz = new XzReadableStream(fileStream);
	const text = await new Response(xz).text();
	return JSON.parse(text);
}

function buildCharacters(dict, primaryHints = {}) {
	const characters = {};
	for (const entry of dict) {
		const title = entry.title;
		if (!title || [...title].length !== 1 || !isHan(title)) continue;
		const readings = decideCharacterReadings(entry, primaryHints[title]);
		if (readings.length === 0) continue;
		characters[title] = readings;
	}
	return characters;
}

/** 取某字的主要本調注音；查不到回傳 null */
function primaryReading(characters, ch) {
	const readings = characters[ch];
	if (!readings) return null;
	const primary = readings.find((r) => r.primary) ?? readings[0];
	return primary?.std ?? null;
}

function buildWords(dict, characters) {
	const words = {};
	let total = 0;
	let inferable = 0;

	for (const entry of dict) {
		const title = entry.title;
		const chars = title ? [...title] : [];
		if (chars.length < 2 || !isAllHan(title)) continue;

		// 各字主要讀音（本調）相加
		const charBenpiao = chars.map((ch) => primaryReading(characters, ch));

		// 用核心判定函式（已抽到 src/word-decision.js 以利測試）
		const decision = decideWordReading(entry, charBenpiao);
		if (decision.kind === "skip") continue;
		total++;
		if (decision.kind === "inferable") {
			words[title] = {};
			inferable++;
		} else {
			words[title] = { std: decision.std };
		}
	}

	return { words, total, inferable };
}

/**
 * 從審定候選表讀出「字 → 期望 primary 注音」對應表。
 * 第 1 類（語音/讀音）審定後的 suggestedStd 即該字應為 primary 的音。
 * 例：「我」審定 only-yu → suggestedStd=ㄨㄛˇ → primary 該是 ㄨㄛˇ（而非 moedict 第一筆 ㄜˇ）。
 * 審定表不存在時回傳空物件，build 沿用 moedict 原順序。
 */
function loadPrimaryHints() {
	const hints = {};
	const source = {}; // 追蹤每字 hint 來源，供衝突警告

	// silent=true 用於批量來源（如教育部 po=1），衝突時靜默讓步、不印 warning
	const addHint = (ch, std, src, { silent = false } = {}) => {
		if (!std) return;
		if (hints[ch] != null) {
			if (hints[ch] !== std && !silent) {
				console.warn(
					`primary hint 衝突：「${ch}」 ${source[ch]}=${hints[ch]} vs ${src}=${std}（沿用前者）`
				);
			}
			return;
		}
		hints[ch] = std;
		source[ch] = src;
	};

	// 第 1 類（語音/讀音）：所有已審定字皆出 hint
	// 手動 primary 矯正清單（最高優先級）：對「審定方向錯」或「審定未涵蓋」的字做最後覆寫。
	// 例「骨」cat2 把 std=ㄍㄨˊ folk=ㄍㄨˇ 搞反了（教育部 po=1 才對），靠 manual 強制 ㄍㄨˇ。
	const manual = join(ROOT, "source", "manual-char-primary.json");
	if (existsSync(manual)) {
		const m = JSON.parse(readFileSync(manual, "utf8"));
		for (const c of m.entries ?? []) {
			addHint(c.char, c.std, "manual");
		}
	}

	const cat1 = join(ROOT, "review", "folk-candidates.json");
	if (existsSync(cat1)) {
		const review = JSON.parse(readFileSync(cat1, "utf8"));
		for (const c of review.candidates ?? []) {
			if (!c.decided || c.skip) continue;
			addHint(c.char, c.suggestedStd, "cat1");
		}
	}

	// 第 2 類（正音/俗讀）：只取字級條目；詞級（kind=word）跳過。
	// accept / no-folk / word-only / manual 都讓 suggestedStd 當 primary。
	const cat2 = join(ROOT, "review", "folk2-candidates.json");
	if (existsSync(cat2)) {
		const review = JSON.parse(readFileSync(cat2, "utf8"));
		for (const c of review.candidates ?? []) {
			if (!c.decided || c.skip) continue;
			if (c.kind === "word") continue;
			addHint(c.char, c.suggestedStd, "cat2");
		}
	}

	// 教育部官方 po=1 hints：批量矯正 moedict 順序。
	// 優先級最低（前面 addHint 已設過的字不會被覆蓋），
	// 因為審定/manual 是針對個案的精細判斷，比批量規則更可信。
	const official = join(ROOT, "build", "official-primary-hints.json");
	if (existsSync(official)) {
		const o = JSON.parse(readFileSync(official, "utf8"));
		for (const [ch, std] of Object.entries(o.hints ?? {})) {
			addHint(ch, std, "official", { silent: true });
		}
	}

	return hints;
}

/**
 * 從 source/manual-char-primary.json 載入有 forceInWords:true 的字 → 字 primary 對應表。
 * 用於『moedict 把某字所有相關詞 std 標成古音/罕用音、但字 primary 已是現代音』。
 */
function loadForceInWords() {
	const file = join(ROOT, "source", "manual-char-primary.json");
	if (!existsSync(file)) return {};
	const m = JSON.parse(readFileSync(file, "utf8"));
	const out = {};
	for (const c of m.entries ?? []) {
		if (c.forceInWords && c.char && c.std) out[c.char] = c.std;
	}
	return out;
}

/**
 * Post-pass：對標 forceInWords 的字，掃 words 中所有含該字的詞，把該字位置的 std 強制改成字 primary。
 * 之後 pass 2 簡化會把那些變得 === 各字 primary 直拼的詞自動改成 {}。
 * 對 {} 詞不動（本就用字 primary 拼）。回傳被覆蓋的「(詞, 字位置)」次數。
 *
 * 輕聲保留：若原 std 該位置是輕聲（末尾 `˙`），覆蓋時保留輕聲符號、只換音節本體。
 * 例：「姊姊」moedict std=[ㄗˇ, ㄗ˙] → 強制後 [ㄐㄧㄝˇ, ㄐㄧㄝ˙]（而非 [ㄐㄧㄝˇ, ㄐㄧㄝˇ]）。
 */
function applyForceInWords(words, forceMap) {
	let changed = 0;
	const entries = Object.entries(forceMap);
	if (entries.length === 0) return 0;
	const stripTone = (z) => z.replace(/[ˊˇˋ˙]$/, "");
	const forcedBase = {};
	for (const [ch, std] of entries) forcedBase[ch] = stripTone(std);
	for (const [title, entry] of Object.entries(words)) {
		if (!entry || !entry.std) continue;
		const chars = [...title];
		let touched = false;
		for (let i = 0; i < chars.length; i++) {
			const forced = forceMap[chars[i]];
			if (!forced) continue;
			const orig = entry.std[i];
			const isNeutral = orig?.endsWith("˙");
			const replacement = isNeutral ? forcedBase[chars[i]] + "˙" : forced;
			if (orig !== replacement) {
				entry.std[i] = replacement;
				touched = true;
				changed++;
			}
		}
		if (touched) words[title] = entry;
	}
	return changed;
}

/**
 * 把 source/manual-char-additions.json 的字注入 characters。
 * 用於 moedict 完全未收的字（如日文造字「峠」ㄑㄧㄚˇ）。
 * 注入結構為 [{ std, folk?, primary: true }]。若字已存在，發出警告並略過（避免意外蓋掉）。
 * 回傳注入筆數。
 */
function mergeManualChars(characters) {
	const file = join(ROOT, "source", "manual-char-additions.json");
	if (!existsSync(file)) return 0;
	const m = JSON.parse(readFileSync(file, "utf8"));
	let added = 0;
	for (const e of m.entries ?? []) {
		if (!e.char || !e.std) continue;
		if ([...e.char].length !== 1) {
			console.warn(`manual-char-additions：${e.char} 不是單字，略過`);
			continue;
		}
		if (characters[e.char]) {
			console.warn(`manual-char-additions：${e.char} 已存在於主檔，略過`);
			continue;
		}
		const reading = { std: e.std, primary: true };
		if (e.folk) reading.folk = e.folk;
		characters[e.char] = [reading];
		added++;
	}
	return added;
}

/**
 * 把 source/manual-word-additions.json 的詞合入 words。
 * 用於 moedict 沒收、但需要顯式條目的詞（例：為人 ㄨㄟˊㄖㄣˊ）。
 * 若 word 已存在，以手動 std 覆蓋。回傳合入筆數。
 */
/**
 * 從 source/manual-word-exclude.json 載入「不收錄詞」清單,從 words 移除。
 * 用於 moedict 收的冷僻古詞/罕用義會干擾現代常見斷句的詞(例「和頭」古指棺材兩頭,
 * 干擾「帽子和頭盔」「鞋子和頭巾」常見句構)。
 */
function applyManualExcludes(words) {
	const file = join(ROOT, "source", "manual-word-exclude.json");
	if (!existsSync(file)) return 0;
	const m = JSON.parse(readFileSync(file, "utf8"));
	let removed = 0;
	for (const e of m.entries ?? []) {
		if (!e.word) continue;
		if (words[e.word]) {
			delete words[e.word];
			removed++;
		}
	}
	return removed;
}

function mergeManualWords(words) {
	const file = join(ROOT, "source", "manual-word-additions.json");
	if (!existsSync(file)) return 0;
	const m = JSON.parse(readFileSync(file, "utf8"));
	let added = 0;
	for (const e of m.entries ?? []) {
		if (!e.word || !Array.isArray(e.std)) continue;
		if ([...e.word].length !== e.std.length) {
			console.warn(`manual-word-additions：${e.word} std 長度與字數不符，略過`);
			continue;
		}
		// _pin: true 標記為「manual 顯式補入」,word-simplification 不可簡化
		// (因為這類詞的存在本身就是為了覆蓋字 primary 直拼會誤讀的情境)
		words[e.word] = { std: e.std, _pin: true };
		added++;
	}
	return added;
}

async function main() {
	console.log("解壓並解析來源辭典…");
	const dict = await loadDict();
	if (!Array.isArray(dict)) {
		throw new Error("來源格式非預期：根層應為陣列");
	}
	console.log(`辭典條目數：${dict.length}`);

	const primaryHints = loadPrimaryHints();
	const hintCount = Object.keys(primaryHints).length;
	if (hintCount) console.log(`primary 矯正提示：${hintCount} 字（來自審定表）`);

	const characters = buildCharacters(dict, primaryHints);
	const charsAdded = mergeManualChars(characters);
	if (charsAdded) console.log(`字檔（手動補入）：${charsAdded} 字`);
	console.log(`字檔：${Object.keys(characters).length} 字`);

	const { words, total, inferable } = buildWords(dict, characters);
	console.log(
		`詞檔（pass 1）：${total} 詞（其中 ${inferable} 詞讀音可推算、省略 std，` +
		`${total - inferable} 詞寫入 std）`
	);

	// forceInWords：把標記字在所有含它的詞 std 強制改成字 primary
	// （moedict 把該字相關詞 std 全標古音/罕用音的個案，例「姊」全標 ㄗˇ）
	const forceMap = loadForceInWords();
	const forced = applyForceInWords(words, forceMap);
	if (forced) {
		const chars = Object.keys(forceMap).join("、");
		console.log(`詞檔（forceInWords 覆蓋）：${forced} 個字位置（針對「${chars}」）`);
	}

	// 從詞庫剔除冷僻古詞(會干擾現代常見斷句)
	const excluded = applyManualExcludes(words);
	if (excluded) console.log(`詞檔（手動剔除）：${excluded} 詞`);

	// 手動補入詞庫:moedict 未收、但選定 primary 後沒詞條會誤讀的詞
	const manualAdded = mergeManualWords(words);
	if (manualAdded) console.log(`詞檔（手動補入）：${manualAdded} 詞`);

	// Pass 2：簡化詞庫
	// 若某詞 std === 「最長匹配子詞/字 + 不/一變調規則」推算結果，把 std 改 {}。
	// 例「不舒服」std=ㄅㄨˋㄕㄨㄈㄨ˙，可由「不」+「舒服({std:ㄕㄨ ㄈㄨ˙})」拼出，
	// 簡化為 {}。好處：節省空間；折扣子詞（舒服）的 folk 自動遞移。
	const simplified = simplifyWords(words, (ch) => primaryReading(characters, ch));
	console.log(`詞檔（pass 2 簡化）：再簡化 ${simplified} 詞為可推算`);

	await mkdir(BUILD_DIR, { recursive: true });
	await writeFile(
		join(BUILD_DIR, "characters.full.json"),
		JSON.stringify(characters, null, "\t") + "\n",
		"utf8"
	);
	await writeFile(
		join(BUILD_DIR, "words.full.json"),
		JSON.stringify(words, null, "\t") + "\n",
		"utf8"
	);
	console.log("已輸出 build/characters.full.json 與 build/words.full.json");
	console.log("（最終消費端用的精簡版在 data/，由 pnpm run compact 產生）");
	console.log("接著可執行 `pnpm run merge-folk` 合併俗讀音差異。");
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
