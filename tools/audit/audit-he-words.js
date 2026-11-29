// 一次性腳本:掃 moedict 所有含「和」字的詞,挑出該字在 moedict heteronym 為
// ㄏㄜˊ 的詞,輸出 TSV 供人工確認(留決定欄)、再批次合入 manual-word-additions.json。
//
// 背景:「和」primary 將改為 ㄏㄢˋ(覆蓋開放連詞用法「A 和 B」),
// 但「和平/和諧/共和國/和尚/和睦…」等固定詞彙是 ㄏㄜˊ,需顯式補入詞庫
// std=ㄏㄜˊ;build pass 1 看到「字 primary=ㄏㄢˋ 拼起來 ≠ moedict std」會自動寫 std。
// 這個腳本只是「先列清單」,實際補入可走自動或人工兩條路。
//
// 用法:node tools/audit/audit-he-words.js > build/audit/he-words-audit.tsv

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function loadDict() {
	const xzPath = join(ROOT, "build", "cache", "dict-revised.json.xz");
	const buf = execSync(`xz -dkc "${xzPath}"`, { maxBuffer: 1024 * 1024 * 1024 });
	return JSON.parse(buf.toString("utf8"));
}

const NEUTRAL = "˙";
function normalizeNeutral(z) {
	if (z.startsWith(NEUTRAL)) return z.slice(1) + NEUTRAL;
	return z;
}
function allReadings(entry) {
	const out = [];
	for (const het of entry.heteronyms ?? []) {
		if (!het?.bopomofo) continue;
		out.push(het.bopomofo.trim().split(/\s+/).map(normalizeNeutral));
	}
	return out;
}
function firstReading(entry) {
	return allReadings(entry)[0] ?? null;
}

const dict = loadDict();
const isAllHan = (s) => /^[㐀-鿿]+$/.test(s);

const HE_HE = "ㄏㄜˊ";

const rows = [];
for (const entry of dict) {
	const title = entry.title;
	if (!title || !title.includes("和")) continue;
	const chars = [...title];
	if (chars.length < 2 || !isAllHan(title)) continue;

	const readings = allReadings(entry);
	if (readings.length === 0) continue;

	// 找含「和」位置中,任一 heteronym 該位置為 ㄏㄜˊ 的詞
	let hePositions = [];
	const positions = [];
	for (let i = 0; i < chars.length; i++) {
		if (chars[i] === "和") positions.push(i);
	}
	if (positions.length === 0) continue;
	// 取第一筆 heteronym 該位置注音當「主要讀法」
	const first = firstReading(entry);
	if (!first || first.length !== chars.length) continue;
	for (const p of positions) {
		if (first[p] === HE_HE) hePositions.push(p);
	}
	if (hePositions.length === 0) continue;

	rows.push({
		word: title,
		std: first.join(" "),
		hePositions: hePositions.join(","),
		hetCount: readings.length,
	});
}

rows.sort((a, b) => a.word.localeCompare(b.word, "zh"));

const header = ["詞", "moedict第一筆std", "和字位置", "heteronym數", "決定"];
console.log(header.join("\t"));
for (const r of rows) {
	console.log([r.word, r.std, r.hePositions, r.hetCount, ""].join("\t"));
}
console.error(`共 ${rows.length} 個含「和」且第一筆 heteronym 該位置為 ㄏㄜˊ 的詞`);
