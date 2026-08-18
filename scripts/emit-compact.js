// 從建置完成的 build/characters.full.json 與 build/words.full.json 派生消費端用的
// 精簡版主檔 data/characters.json 與 data/words.json。
//
// 精簡策略：
//   - characters：只保留每個字的 primary 讀音（消費引擎用不到其他破音讀音）；
//     輸出 schema：{ "字": { "std": "...", "folk": "..." } }（folk 為選填）。
//   - words：移除「整個拿掉後引擎重切仍能得到相同讀音」的詞（純為斷詞邊界存在的詞）。
//     移除條件：
//       (1) 字本調序列無 2 連續三聲（否則需詞邊界決定三聲連讀域）
//       (2) 模擬移除後重切，std/folk 模式結果都與原詞相符
//     兩階段處理：先批次嘗試所有 {} 詞，再對有 std/folk 的詞短詞優先逐一嘗試。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { longestMatchSegments } from "../src/word-simplification.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const BUILD_DIR = join(ROOT, "build");
const DATA_DIR = join(ROOT, "data");

const fullCharacters = JSON.parse(readFileSync(join(BUILD_DIR, "characters.full.json"), "utf8"));
const fullWords = JSON.parse(readFileSync(join(BUILD_DIR, "words.full.json"), "utf8"));

// ---- 1) characters：取 primary，輸出 { 字: { std, folk? } } ----
const compactChars = {};
let withFolk = 0;
for (const [ch, readings] of Object.entries(fullCharacters)) {
	const p = readings.find((r) => r.primary) ?? readings[0];
	if (!p) continue;
	const e = { std: p.std };
	if (p.folk) { e.folk = p.folk; withFolk++; }
	compactChars[ch] = e;
}

// ---- 2) words 精簡：靠 build/words.full.json 的完整詞庫評估 ----
// 取字 primary 讀音；mode='folk' 時若 entry 有 folk 則用 folk（與 resolver 行為一致）
const primaryOf = (ch, mode = "std") => {
	const e = compactChars[ch];
	if (!e) return null;
	return mode === "folk" && e.folk ? e.folk : e.std;
};
const isThird = (z) => z && z.endsWith("ˇ");

let maxLen = 2;
for (const w of Object.keys(fullWords)) {
	const n = [...w].length;
	if (n > maxLen) maxLen = n;
}

function noConsecutiveThird(word) {
	const tones = [...word].map(primaryOf);
	if (tones.some((t) => !t)) return false;
	let max = 0, cur = 0;
	for (const t of tones) {
		if (isThird(t)) { cur++; if (cur > max) max = cur; }
		else cur = 0;
	}
	return max < 2;
}

function longestMatch(chars, start, removed) {
	const limit = Math.min(maxLen, chars.length - start);
	for (let len = limit; len >= 2; len--) {
		const sub = chars.slice(start, start + len).join("");
		if (removed.has(sub)) continue;
		if (fullWords[sub]) return { len, entry: fullWords[sub] };
	}
	return null;
}

function resegment(word, removed, mode) {
	const chars = [...word];
	const out = [];
	let i = 0;
	while (i < chars.length) {
		const m = longestMatch(chars, i, removed);
		if (m) {
			const e = m.entry;
			const reading = mode === "folk" && e.folk ? e.folk : e.std;
			if (reading) {
				for (const z of reading) out.push(z);
			} else {
				// {} 詞 fallback：對每個字位置先找含該位置最長有 std 子詞、用其對應位置;
				// 沒才退到字 primary（folk 模式也套字級 folk）。與 engine.js 對齊。
				const segReadings = new Array(m.len);
				for (let s = 0; s < m.len; s++) {
					for (let l = m.len; l > s + 1; l--) {
						if (l - s === m.len) continue;
						const sub = chars.slice(i + s, i + l).join("");
						if (removed.has(sub)) continue;
						const subEntry = fullWords[sub];
						if (!subEntry) continue;
						const subReading = mode === "folk" && subEntry.folk ? subEntry.folk : subEntry.std;
						if (!subReading || subReading.length !== l - s) continue;
						for (let k = s; k < l; k++) {
							if (segReadings[k] == null) segReadings[k] = subReading[k - s];
						}
						break;
					}
				}
				for (let k = 0; k < m.len; k++) {
					const z = segReadings[k] ?? primaryOf(chars[i + k], mode);
					if (z == null) return null;
					out.push(z);
				}
			}
			i += m.len;
		} else {
			const t = primaryOf(chars[i], mode);
			if (t == null) return null;
			out.push(t);
			i++;
		}
	}
	return out;
}

function expectedReading(word, entry, mode) {
	if (mode === "folk" && entry.folk) return entry.folk;
	if (entry.std) return entry.std;
	// {} 詞：字本調（folk 模式套字級 folk）
	return [...word].map((ch) => primaryOf(ch, mode));
}

function tonesEqual(a, b) {
	return a && b && a.length === b.length && a.every((z, i) => z === b[i]);
}

const removed = new Set();

// 是否符合精簡條件:長度 ≥ 4 字、且重切後首尾兩端都是 ≥ 2 字子詞
// (兩字詞 like 「便當」/「當晚」絕不精簡 ── 它們在更長串中是常見斷句單位,
// 若精簡掉、會被冷僻 std 詞 like 「當當」搶斷,例「便當當晚」被切成「便+當當+晚」)
const allWordsSet = new Set(Object.keys(fullWords));
function isSimplifiable(word) {
	const chs = [...word];
	if (chs.length < 4) return false;
	// 切詞看頭尾段(排除自己,避免遞迴)
	const segments = longestMatchSegments(chs, allWordsSet, word);
	if (segments.length < 2) return false;
	const head = segments[0];
	const tail = segments[segments.length - 1];
	return head.length >= 2 && tail.length >= 2;
}

// Phase 1：{} 詞批次嘗試
const emptyCandidates = new Set();
for (const [word, entry] of Object.entries(fullWords)) {
	if (entry.std || entry.folk) continue;
	if (!noConsecutiveThird(word)) continue;
	if (!isSimplifiable(word)) continue;
	emptyCandidates.add(word);
}
// 載入「不該被精簡的詞」清單:這些詞即使能精簡掉、消費端結果仍對,但因為它們
// 在更長句子中是常見斷句依據(例「東西」精簡掉後,「東西都可以」會被「西都」古地名穿掉),
// 為了保留 segment 邊界優勢,顯式列出來保留。
const KEEP_FILE = join(ROOT, "source", "manual-word-keep.json");
const keepWords = new Set();
if (existsSync(KEEP_FILE)) {
	const data = JSON.parse(readFileSync(KEEP_FILE, "utf8"));
	for (const e of data.entries ?? []) if (e.word) keepWords.add(e.word);
}

let phase1Removed = 0;
let phase1Kept = 0;
for (const word of emptyCandidates) {
	const entry = fullWords[word]; // {}
	if (keepWords.has(word)) { phase1Kept++; continue; }
	const reStd = resegment(word, emptyCandidates, "std");
	const reFolk = resegment(word, emptyCandidates, "folk");
	const ok =
		tonesEqual(reStd, expectedReading(word, entry, "std")) &&
		tonesEqual(reFolk, expectedReading(word, entry, "folk"));
	if (ok) {
		removed.add(word);
		phase1Removed++;
	}
}
const phase1Unsafe = emptyCandidates.size - phase1Removed - phase1Kept;

// Phase 2：有 std/folk 的詞短詞優先逐一嘗試
// sandhi:false 的詞絕不簡化（它的特殊變調行為靠詞表本身存在）
const stdCandidates = Object.keys(fullWords)
	.filter((k) => (fullWords[k].std || fullWords[k].folk) && noConsecutiveThird(k) && fullWords[k].sandhi !== false && !fullWords[k]._pin && isSimplifiable(k))
	.sort((a, b) => [...a].length - [...b].length);
let phase2Removed = 0;
let phase2Unsafe = 0;
let phase2Kept = 0;
for (const word of stdCandidates) {
	const entry = fullWords[word];
	if (keepWords.has(word)) { phase2Kept++; continue; }
	removed.add(word);
	const reStd = resegment(word, removed, "std");
	const reFolk = resegment(word, removed, "folk");
	// 一律檢查兩種模式：folk 缺 → 期望跟隨 std；entry 有 folk → 期望就是 folk
	const ok =
		tonesEqual(reStd, expectedReading(word, entry, "std")) &&
		tonesEqual(reFolk, expectedReading(word, entry, "folk"));
	if (ok) phase2Removed++;
	else { removed.delete(word); phase2Unsafe++; }
}

const compactWords = {};
for (const [word, entry] of Object.entries(fullWords)) {
	if (removed.has(word)) continue;
	// 去除內部用旗標 _pin(不該流入消費端)
	const { _pin, ...rest } = entry;
	compactWords[word] = rest;
}

// ---- 3) 輸出（不縮排，最小化檔案大小）----
mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(join(DATA_DIR, "characters.json"), JSON.stringify(compactChars) + "\n", "utf8");
writeFileSync(join(DATA_DIR, "words.json"), JSON.stringify(compactWords) + "\n", "utf8");

const charBytesFull = readFileSync(join(BUILD_DIR, "characters.full.json")).length;
const wordBytesFull = readFileSync(join(BUILD_DIR, "words.full.json")).length;
const charBytes = readFileSync(join(DATA_DIR, "characters.json")).length;
const wordBytes = readFileSync(join(DATA_DIR, "words.json")).length;

console.log(`characters：${Object.keys(fullCharacters).length} 字 → ${Object.keys(compactChars).length} 字 (含 folk ${withFolk})`);
console.log(`  ${(charBytesFull / 1024).toFixed(1)} KB → ${(charBytes / 1024).toFixed(1)} KB (縮減 ${Math.round((1 - charBytes / charBytesFull) * 100)}%)`);
console.log(`words：${Object.keys(fullWords).length} 詞 → ${Object.keys(compactWords).length} 詞`);
console.log(`  Phase 1 ({} 詞候選 ${emptyCandidates.size}) 移除 ${phase1Removed}、keep 清單保護 ${phase1Kept}、保留 ${phase1Unsafe}`);
console.log(`  Phase 2 (有 std/folk 詞候選 ${stdCandidates.length}) 移除 ${phase2Removed}、keep 清單保護 ${phase2Kept}、保留 ${phase2Unsafe}`);
console.log(`  ${(wordBytesFull / 1024 / 1024).toFixed(2)} MB → ${(wordBytes / 1024 / 1024).toFixed(2)} MB (縮減 ${Math.round((1 - wordBytes / wordBytesFull) * 100)}%)`);
console.log(`\n已輸出 data/characters.json 與 data/words.json（消費端精簡版）`);
