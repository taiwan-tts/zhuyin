// 一次性審查腳本:列出所有「靠非第一筆 heteronym 才被判可推算」的詞。
// 這些詞 moedict 第一筆讀音與各字 primary 不同(=該詞本來該標 std),
// 但因為「任一 heteronym === 各字 primary 即可推」規則被吞成 {}。
// 「知道」這種同義不同調無妨,但「便宜」這種不同義不同調就會誤導引擎。
//
// 輸出 TSV(含表頭),最後一欄留空供人工審查。
// 用法:node tools/audit/audit-non-first-inferable.js > build/audit/non-first-inferable-audit.tsv

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { allReadingsOf, firstReadingOf } from "../../pipeline/lib/word-decision.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function loadDict() {
	const xzPath = join(ROOT, "build", "cache", "dict-revised.json.xz");
	const buf = execSync(`xz -dkc "${xzPath}"`, { maxBuffer: 1024 * 1024 * 1024 });
	return JSON.parse(buf.toString("utf8"));
}

function loadCharPrimary() {
	const chars = JSON.parse(readFileSync(join(ROOT, "build", "characters.full.json"), "utf8"));
	const out = {};
	for (const [ch, readings] of Object.entries(chars)) {
		const p = readings.find((r) => r.primary) ?? readings[0];
		out[ch] = p?.std ?? null;
	}
	return out;
}

const dict = loadDict();
const charPrimary = loadCharPrimary();

const isAllHan = (s) => /^[㐀-鿿]+$/.test(s);

// 判斷差異類型:
//   neutral  ── 只差輕聲(˙ 位置或有無)
//   tone     ── 只差聲調(去掉聲調符後相同)
//   phonetic ── 連聲母韻母都不同(真正不同字音)
const stripTone = (z) => z.replace(/[ˊˇˋ˙]/g, "");
const removeNeutral = (z) => z.replace(/˙/g, "");
function classifyDiff(a, b) {
	const aSegs = a;
	const bSegs = b;
	let hasNeutral = false;
	let hasTone = false;
	let hasPhonetic = false;
	for (let i = 0; i < aSegs.length; i++) {
		const x = aSegs[i];
		const y = bSegs[i];
		if (x === y) continue;
		if (removeNeutral(x) === removeNeutral(y)) {
			hasNeutral = true;
		} else if (stripTone(x) === stripTone(y)) {
			hasTone = true;
		} else {
			hasPhonetic = true;
		}
	}
	if (hasPhonetic) return "phonetic";
	if (hasTone) return "tone";
	if (hasNeutral) return "neutral";
	return "same";
}

// 抽該詞條第一筆 heteronym 的義(definitions 串接,截短)供審查參考
function firstDef(entry, maxLen = 60) {
	const h = entry.heteronyms?.[0];
	if (!h) return "";
	const defs = (h.definitions ?? []).map((d) => d.def ?? "").filter(Boolean);
	const s = defs.join("/");
	return s.length > maxLen ? s.slice(0, maxLen) + "…" : s;
}
function matchedDef(entry, idx, maxLen = 60) {
	const h = entry.heteronyms?.[idx];
	if (!h) return "";
	const defs = (h.definitions ?? []).map((d) => d.def ?? "").filter(Boolean);
	const s = defs.join("/");
	return s.length > maxLen ? s.slice(0, maxLen) + "…" : s;
}

const rows = [];
for (const entry of dict) {
	const title = entry.title;
	if (!title) continue;
	const chars = [...title];
	if (chars.length < 2 || !isAllHan(title)) continue;

	const charBenpiao = chars.map((ch) => charPrimary[ch]);
	if (charBenpiao.some((z) => z == null)) continue;

	const readings = allReadingsOf(entry);
	if (readings.length < 2) continue;

	const first = firstReadingOf(entry);
	if (!first || first.length !== chars.length) continue;
	const firstMatchesPrimary = charBenpiao.every((z, i) => z === first[i]);
	if (firstMatchesPrimary) continue;

	let matchIdx = -1;
	for (let i = 1; i < readings.length; i++) {
		const r = readings[i];
		if (r.length !== chars.length) continue;
		if (charBenpiao.every((z, j) => z === r[j])) {
			matchIdx = i;
			break;
		}
	}
	if (matchIdx < 0) continue;

	const diffType = classifyDiff(first, readings[matchIdx]);
	rows.push({
		word: title,
		firstReading: first.join(" "),
		matchedReading: readings[matchIdx].join(" "),
		matchedIdx: matchIdx + 1,
		totalHet: readings.length,
		diffType,
		firstDef: firstDef(entry),
		matchedDef: matchedDef(entry, matchIdx),
	});
}

// 排序:先按 diffType(phonetic > tone > neutral)、再按詞
const order = { phonetic: 0, tone: 1, neutral: 2, same: 3 };
rows.sort((a, b) => {
	const d = order[a.diffType] - order[b.diffType];
	if (d !== 0) return d;
	return a.word.localeCompare(b.word, "zh");
});

// TSV
const header = [
	"類型", "詞", "moedict第一筆", "命中筆(=各字primary)",
	"位置", "第一筆義", "命中筆義", "決定",
];
console.log(header.join("\t"));
for (const r of rows) {
	const fields = [
		r.diffType,
		r.word,
		r.firstReading,
		r.matchedReading,
		`#${r.matchedIdx}/${r.totalHet}`,
		r.firstDef.replace(/\t/g, " ").replace(/\n/g, " "),
		r.matchedDef.replace(/\t/g, " ").replace(/\n/g, " "),
		"",
	];
	console.log(fields.join("\t"));
}
