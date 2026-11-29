// 取字頻表前 N 字，列出其中的破音字（characters.json 中 heteronyms 多於 1），
// 標出當前 primary 與所有讀音，供人工依「最難覆蓋」原則檢視 primary 是否該調整。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const FREQ = join(ROOT, "build", "audit", "frequency.json");
const CHARS = join(ROOT, "build", "characters.full.json");
const WORDS = join(ROOT, "build", "words.full.json");
const OUT = join(ROOT, "build", "audit", "top-polyphones.json");

const TOP_N = Number(process.argv[2] ?? 500);

const freq = JSON.parse(readFileSync(FREQ, "utf8"));
const characters = JSON.parse(readFileSync(CHARS, "utf8"));
const words = JSON.parse(readFileSync(WORDS, "utf8"));

// 字 → 出現它的詞陣列（限制數量；用來幫忙判斷該讀音是否「詞庫可覆蓋」）
const occurrencesOf = (ch, limit = 20) => {
	const out = [];
	for (const [w, e] of Object.entries(words)) {
		if (!w.includes(ch)) continue;
		out.push({ word: w, std: e.std ?? null, folk: e.folk ?? null });
		if (out.length >= limit) break;
	}
	return out;
};

const top = freq.entries.slice(0, TOP_N);
const polyphones = [];
const missingFromChars = [];

for (const e of top) {
	const readings = characters[e.char];
	if (!readings) {
		missingFromChars.push({ rank: e.rank, char: e.char });
		continue;
	}
	if (readings.length < 2) continue;
	const primary = readings.find((r) => r.primary) ?? readings[0];
	polyphones.push({
		rank: e.rank,
		char: e.char,
		freq: e.freq,
		cumPct: e.cumPct,
		primary: primary.std,
		readings: readings.map((r) => ({
			std: r.std,
			primary: r.primary === true ? true : undefined,
			folk: r.folk ?? undefined,
		})),
		occurrences: occurrencesOf(e.char, 15),
	});
}

const out = {
	_comment:
		`字頻表前 ${TOP_N} 字中的破音字（characters.json heteronyms ≥ 2）。` +
		"依「最難覆蓋」原則檢視 primary 是否需調整：開放、難列舉的用法應為 primary。",
	_topN: TOP_N,
	_polyphoneCount: polyphones.length,
	_missingFromCharacters: missingFromChars,
	polyphones,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, "\t") + "\n", "utf8");

console.log(`已產生 ${OUT}`);
console.log(`  前 ${TOP_N} 字中：${polyphones.length} 個破音字`);
if (missingFromChars.length) {
	console.log(`  characters.json 缺漏：${missingFromChars.length} 字`);
	missingFromChars.forEach((m) => console.log(`    rank ${m.rank} ${JSON.stringify(m.char)}`));
}
console.log();
console.log("rank\tchar\tprimary\t\treadings");
for (const p of polyphones) {
	const all = p.readings.map((r) => r.std + (r.primary ? "*" : "") + (r.folk ? "(folk)" : "")).join(" / ");
	console.log(`${p.rank}\t${p.char}\t${p.primary}\t${all}`);
}
