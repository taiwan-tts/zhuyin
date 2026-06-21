// 共用模組：給定一個字，從 words.json 找出它出現的詞，
// 並算出「該字在各詞中的注音」，作為審定時「該收為單字俗讀還是詞俗讀」的判斷參考。
//
// 取樣策略（依使用者需求）：
//   - 優先列出「該字讀音與主流不同」的詞（最能看出是否分詞），其餘補主流讀音常見詞。
//   - 最多 limit 個（預設 10），並回傳總數。
//   - 可推算的詞（words.json 值為 {}）沒有逐字 std，以該字 primary 本調呈現並標 inferred。

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const characters = JSON.parse(readFileSync(join(ROOT, "build", "characters.full.json"), "utf8"));
const words = JSON.parse(readFileSync(join(ROOT, "build", "words.full.json"), "utf8"));

function primaryOf(ch) {
	const r = characters[ch];
	if (!r) return null;
	return (r.find((x) => x.primary) ?? r[0])?.std ?? null;
}

// 建一次「字 → 含該字的詞 index」反向索引，避免每個候選都全掃 15 萬詞
let charIndex = null;
function buildIndex() {
	if (charIndex) return charIndex;
	charIndex = new Map();
	for (const word of Object.keys(words)) {
		const seen = new Set();
		for (const ch of word) {
			if (seen.has(ch)) continue; // 同詞同字只記一次
			seen.add(ch);
			if (!charIndex.has(ch)) charIndex.set(ch, []);
			charIndex.get(ch).push(word);
		}
	}
	return charIndex;
}

/**
 * 取某字的「出現詞」參考樣本。
 * @param {string} ch 目標字
 * @param {object} opts { limit=10 }
 * @returns {{ total:number, sample:Array<{word,zh,inferred,len}> }}
 */
export function wordOccurrences(ch, { limit = 10 } = {}) {
	const idx = buildIndex();
	const wordList = idx.get(ch) ?? [];

	const items = [];
	for (const word of wordList) {
		const arr = [...word];
		const pos = arr.indexOf(ch); // 取第一個出現位置的注音
		const entry = words[word];
		let zh;
		let inferred = false;
		if (entry.std && entry.std[pos] != null) {
			zh = entry.std[pos];
		} else {
			zh = primaryOf(ch); // {} 可推算 → 用字 primary
			inferred = true;
		}
		items.push({ word, zh, inferred, len: arr.length });
	}

	const total = items.length;
	if (total === 0) return { total, sample: [] };

	// 找主流讀音（出現最多次的 zh）
	const freq = new Map();
	for (const it of items) freq.set(it.zh, (freq.get(it.zh) ?? 0) + 1);
	const mainZh = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];

	// 分兩組：讀音與主流不同的（優先）、主流的（補充）。各自短詞優先。
	const byLen = (a, b) => a.len - b.len || a.word.localeCompare(b.word, "zh");
	const different = items.filter((it) => it.zh !== mainZh).sort(byLen);
	const same = items.filter((it) => it.zh === mainZh).sort(byLen);

	const sample = [...different, ...same].slice(0, limit);
	return { total, sample, mainZh, distinctReadings: freq.size };
}

/**
 * 取某字「全部」出現詞（供前端展開勾選），短詞優先、讀音不同者在前。
 * @returns {Array<{word,zh,inferred,len}>}
 */
export function allWordOccurrences(ch) {
	const r = wordOccurrences(ch, { limit: Infinity });
	return r.sample;
}
