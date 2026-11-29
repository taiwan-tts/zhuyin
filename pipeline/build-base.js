// 步驟 1：從 moedict 建出「標準音」層（不含任何俗讀）。
//
//   輸入：source/cache/dict-revised.json.xz、build/official-primary-hints.json（教育部 po=1）、
//         _next/overrides/chars.json（add、primary）、_next/overrides/words.json（add、exclude）
//   輸出：_next/build/base.characters.json：字 → [{ std, primary? }]
//         _next/build/base.words.json：詞 → { std: [逐字標準音], kind: "inferable" | "explicit" | "added" }
//
// 與現行 pipeline/build.js 的差異：
//   - primary 只來自 overrides 的 primary 與教育部 po=1；審定表不再兼任 primary 來源。
//   - 每個詞都記下「應該念的標準音」（inferable 詞＝各字 primary），是否需要存進資料檔
//     改由步驟 2 用真正的引擎判定（取代舊的 pass 2 簡化）。

import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ASSETS, BUILD, CACHE, readJson, writeJson } from "./lib/paths.js";
import { decideWordReading } from "./lib/word-decision.js";
import { decideCharacterReadings } from "./lib/character-decision.js";

const require = createRequire(import.meta.url);
const xzModule = require("xz-decompress");
const XzReadableStream = xzModule.XzReadableStream ?? xzModule.default ?? xzModule;

const HAN = /\p{Script=Han}/u;
const isHan = (ch) => HAN.test(ch);
const isAllHan = (s) => [...s].every(isHan);

const charOverrides = readJson(join(ASSETS, "chars.json")).chars;
const wordOverrides = readJson(join(ASSETS, "words.json")).words;

async function loadDict() {
	const fileStream = Readable.toWeb(createReadStream(join(CACHE, "dict-revised.json.xz")));
	return JSON.parse(await new Response(new XzReadableStream(fileStream)).text());
}

/** primary 提示：overrides 的 primary 優先，其次教育部 po=1 */
function primaryHints() {
	const hints = {};
	for (const [ch, e] of Object.entries(charOverrides)) if (e.primary?.std) hints[ch] = e.primary.std;
	const officialPath = join(ASSETS, "official-primary-hints.json");
	for (const [ch, std] of Object.entries(readJson(officialPath).hints ?? {})) hints[ch] ??= std;
	return hints;
}

const primaryOf = (characters, ch) => {
	const r = characters[ch];
	return r ? ((r.find((x) => x.primary) ?? r[0])?.std ?? null) : null;
};

/** 注音是否以兒化的「ㄦ」結尾（ㄦ 後可帶聲調，例 ㄉㄧㄢˇㄦ、ㄅㄚㄦ˙、ㄓˊㄦˊ） */
export const ERHUA_TAIL = /ㄦ[ˊˇˋ˙]?$/;

/**
 * 兒化詞的對位校正。moedict 把兒化的「兒」併入前一字的音節（例「今兒個」ㄐㄧㄣㄦ），
 * 但空字串一律放在陣列最後：["ㄐㄧㄣㄦ", "ㄍㄜ˙", ""]，逐字對應會讓「兒」標成 ㄍㄜ˙、「個」沒有讀音。
 * 這裡依字重新對位：「兒」緊接在以 ㄦ 結尾的音節之後時給空字串，其餘依序取用音節。
 * 只調整位置、不改讀音內容；音節數對不上時維持原樣。
 */
function realignErhua(word, std) {
	if (!std.includes("")) return std;
	const chars = [...word];
	const syllables = std.filter((z) => z !== "");
	const out = [];
	let k = 0;
	for (let i = 0; i < chars.length; i++) {
		if (chars[i] === "兒" && i > 0 && ERHUA_TAIL.test(out[i - 1] ?? "")) {
			out.push("");
			continue;
		}
		out.push(syllables[k++] ?? "");
	}
	return k === syllables.length ? out : std;
}

/** forceInWords：該字在所有「有存 std」的詞中強制改成 primary（輕聲保留輕聲） */
function applyForceInWords(words, characters) {
	const stripTone = (z) => z.replace(/[ˊˇˋ˙]$/, "");
	let changed = 0;
	const force = Object.entries(charOverrides).filter(([, e]) => e.primary?.forceInWords);
	if (!force.length) return 0;
	const forced = Object.fromEntries(force.map(([ch]) => [ch, primaryOf(characters, ch)]));
	for (const [word, entry] of Object.entries(words)) {
		if (entry.kind !== "explicit") continue;
		[...word].forEach((ch, i) => {
			const target = forced[ch];
			if (!target) return;
			const orig = entry.std[i];
			const replacement = orig?.endsWith("˙") ? stripTone(target) + "˙" : target;
			if (orig !== replacement) {
				entry.std[i] = replacement;
				changed++;
			}
		});
	}
	return changed;
}

async function main() {
	const dict = await loadDict();
	const hints = primaryHints();

	// 字
	const characters = {};
	for (const entry of dict) {
		const t = entry.title;
		if (!t || [...t].length !== 1 || !isHan(t)) continue;
		const readings = decideCharacterReadings(entry, hints[t]);
		if (readings.length) characters[t] = readings;
	}
	for (const [ch, e] of Object.entries(charOverrides)) {
		if (!e.add) continue;
		if (characters[ch]) console.warn(`補入字「${ch}」已存在於 moedict，略過`);
		else characters[ch] = [{ std: e.add.std, primary: true }];
	}

	// 詞
	const words = {};
	for (const entry of dict) {
		const t = entry.title;
		const chars = t ? [...t] : [];
		if (chars.length < 2 || !isAllHan(t)) continue;
		const benpiao = chars.map((ch) => primaryOf(characters, ch));
		const d = decideWordReading(entry, benpiao);
		if (d.kind === "skip") continue;
		words[t] = d.kind === "inferable" ? { std: benpiao, kind: "inferable" } : { std: realignErhua(t, d.std), kind: "explicit" };
	}
	const forced = applyForceInWords(words, characters);

	let excluded = 0;
	let added = 0;
	for (const [w, e] of Object.entries(wordOverrides)) {
		if (e.exclude && words[w]) {
			delete words[w];
			excluded++;
		}
		if (e.add) {
			if ([...w].length !== e.add.std.length) {
				console.warn(`補入詞「${w}」std 長度不符，略過`);
				continue;
			}
			words[w] = { std: [...e.add.std], kind: "added" };
			added++;
		}
	}

	writeJson(join(BUILD, "base.characters.json"), characters);
	writeJson(join(BUILD, "base.words.json"), words);
	console.log(
		`base：${Object.keys(characters).length} 字、${Object.keys(words).length} 詞` +
			`（forceInWords ${forced} 處、剔除 ${excluded}、補入 ${added}）`,
	);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
