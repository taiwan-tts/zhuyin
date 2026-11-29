// 步驟 2：在標準音層上套用俗讀，並用真正的引擎決定每個詞要存什麼。
//
//   輸入：_next/build/base.characters.json、base.words.json、_next/overrides/chars.json、words.json
//   輸出：_next/build/characters.full.json、words.full.json（格式與舊流程相同，供 emit-compact 使用）
//         _next/build/trace.json（每個有俗讀的詞，逐字記下俗讀來自哪裡）
//
// 逐字決定俗讀（與處理順序無關），優先序：
//   1. 該詞自己的設定（overrides/words.json 的 folk，或字級規則的 exclude 所產生的鎖定）
//   2. 所含較短詞的設定（最長者優先、同長取最左；且該位置的標準音必須相同）
//   3. 字級規則 scope=all（該字、該標準音的位置一律改念俗讀）
//   4. 都沒有 → 不指定（存成 {} 時交給引擎：所含子詞的讀音、scope=fallback 的字級俗讀）
//
// 存法（取代舊的 pass 2 簡化與 merge-folk 的原地改寫）：
//   由短到長處理每個詞，先試著存成 {}，用 js/src/engine.js 實際念一次；
//   標準音與所有「有指定」的俗讀位置都和預期相同才存 {}，否則存明確的 std／folk。

import { join } from "node:path";
import { ASSETS, BUILD, readJson, writeJson } from "./lib/paths.js";
import { resolve } from "../src/js/engine.js";

const baseChars = readJson(join(BUILD, "base.characters.json"));
const baseWords = readJson(join(BUILD, "base.words.json"));
const charOv = readJson(join(ASSETS, "chars.json")).chars;
const wordOv = readJson(join(ASSETS, "words.json")).words;

const warnings = [];

// ---------- 字：套字級俗讀 ----------
const characters = structuredClone(baseChars);
/** (字, 標準音) → scope=all 的規則 */
const allRules = new Map();
/** (字, 標準音) → scope=standalone 的規則：只用於詞庫外單獨出現的字，詞內一律鎖定為標準音 */
const standaloneRules = new Map();
/** 兒化規則（「兒」的規則帶 erhua: true）：標準音中併入前字的「兒」拆開念 */
let erhuaRule = null;
const ERHUA_TAIL = /ㄦ([ˊˇˋ˙]?)$/;
/** 去掉兒化的 ㄦ，保留聲調（ㄉㄧㄢˇㄦ→ㄉㄧㄢˇ、ㄅㄚㄦ˙→ㄅㄚ˙、ㄓˊㄦˊ→ㄓˊ） */
function dropErhua(z) {
	const m = z.match(ERHUA_TAIL);
	let base = z.slice(0, -m[0].length);
	if (m[1] && !/[ˊˇˋ˙]$/.test(base)) base += m[1];
	return base;
}
const ruleKey = (ch, std) => `${ch}\u0000${std}`;
for (const [ch, e] of Object.entries(charOv)) {
	for (const rule of e.folk ?? []) {
		const reading = characters[ch]?.find((r) => r.std === rule.std);
		if (reading) reading.folk = rule.folk;
		else warnings.push(`字「${ch}」沒有標準音 ${rule.std} 的讀音，字級俗讀只用於詞`);
		if (rule.scope === "all") allRules.set(ruleKey(ch, rule.std), { ch, ...rule });
		if (rule.scope === "standalone") standaloneRules.set(ruleKey(ch, rule.std), { ch, ...rule });
		if (rule.erhua) erhuaRule = { ch, ...rule };
	}
}

// ---------- 詞級設定：overrides 的逐字俗讀 + 排除產生的鎖定 ----------
/** 詞 → { std: 參照標準音, set: [ {v, src} | null ] } */
const settings = new Map();
function settingOf(word, refStd) {
	if (!settings.has(word)) settings.set(word, { std: refStd, set: new Array([...word].length).fill(null) });
	return settings.get(word);
}
for (const [w, e] of Object.entries(wordOv)) {
	if (!e.folk) continue;
	const ref = baseWords[w]?.std ?? e.folk.std;
	if (baseWords[w] && e.folk.std && e.folk.std.join("|") !== ref.join("|")) {
		warnings.push(`詞「${w}」覆寫的參照標準音 ${e.folk.std.join(" ")} 與目前的 ${ref.join(" ")} 不同（仍逐字套用）`);
	}
	const s = settingOf(w, ref);
	e.folk.folk.forEach((v, i) => {
		if (v != null) s.set[i] = { v, src: `詞（${e.folk.from.join("、")}）` };
	});
}
for (const rule of allRules.values()) {
	for (const w of rule.exclude ?? []) {
		const b = baseWords[w];
		if (!b) {
			warnings.push(`規則「${rule.ch}」的排除詞「${w}」不在詞庫中`);
			continue;
		}
		const s = settingOf(w, b.std);
		[...w].forEach((c, i) => {
			if (c === rule.ch && b.std[i] === rule.std && !s.set[i]) s.set[i] = { v: rule.std, src: `鎖定（排除「${rule.ch}」規則）` };
		});
	}
}
const settingsByFirst = new Map();
for (const w of settings.keys()) {
	const f = [...w][0];
	if (!settingsByFirst.has(f)) settingsByFirst.set(f, []);
	settingsByFirst.get(f).push(w);
}

/** 計算詞的逐字俗讀目標（null＝不指定）與來源 */
function folkTarget(word, std) {
	const chars = [...word];
	const n = chars.length;
	const out = new Array(n).fill(null);
	const src = new Array(n).fill(null);
	const own = settings.get(word);
	// 1. 自己的設定
	if (own) own.set.forEach((x, i) => x && ((out[i] = x.v), (src[i] = x.src)));
	// 1b. 兒化：標準音中「兒」為空（併入前一字）→ 前字去掉 ㄦ、「兒」念規則的俗讀
	if (erhuaRule) {
		for (let i = 0; i < n; i++) {
			if (chars[i] !== erhuaRule.ch || std[i] !== "") continue;
			const why = `兒化拆開念（${erhuaRule.from.join("、")}）`;
			if (out[i] == null) {
				out[i] = erhuaRule.folk;
				src[i] = why;
			}
			if (i > 0 && out[i - 1] == null && ERHUA_TAIL.test(std[i - 1])) {
				out[i - 1] = dropErhua(std[i - 1]);
				src[i - 1] = why;
			}
		}
	}
	// 2. 所含較短詞的設定（最長者優先、同長取最左）
	const best = new Array(n).fill(null); // {len, start}
	for (let s = 0; s < n; s++) {
		for (const v of settingsByFirst.get(chars[s]) ?? []) {
			const vc = [...v];
			const L = vc.length;
			if (L >= n || s + L > n) continue;
			if (chars.slice(s, s + L).join("") !== v) continue;
			const vs = settings.get(v);
			for (let k = 0; k < L; k++) {
				const i = s + k;
				const x = vs.set[k];
				if (!x || out[i] != null && src[i]?.startsWith("詞")) continue;
				if (own?.set[i]) continue;
				if (vs.std[k] !== std[i]) continue;
				const b = best[i];
				if (b && (b.len > L || (b.len === L && b.start <= s))) continue;
				best[i] = { len: L, start: s };
				out[i] = x.v;
				src[i] = `上位繼承「${v}」：${x.src}`;
			}
		}
	}
	// 3. scope=all 的字級規則
	for (let i = 0; i < n; i++) {
		if (out[i] != null) continue;
		const rule = allRules.get(ruleKey(chars[i], std[i]));
		if (rule) {
			out[i] = rule.folk;
			src[i] = `字級規則「${rule.ch}」${rule.std}→${rule.folk}（${rule.from.join("、")}）`;
		}
	}
	// 4. scope=standalone 的字在詞內一律鎖定為標準音（例「兒童」「女兒」的「兒」不念輕聲）
	for (let i = 0; i < n; i++) {
		if (out[i] != null) continue;
		const rule = standaloneRules.get(ruleKey(chars[i], std[i]));
		if (rule) {
			out[i] = std[i];
			src[i] = `鎖定（「${rule.ch}」${rule.folk} 只用於詞庫外單獨出現）`;
		}
	}
	return { folk: out, src };
}

// ---------- 存法：由短到長，用引擎判定 ----------
const engineChars = {};
for (const [ch, readings] of Object.entries(characters)) {
	const p = readings.find((r) => r.primary) ?? readings[0];
	engineChars[ch] = p.folk ? { std: p.std, folk: p.folk } : { std: p.std };
}
const stored = {}; // 引擎用的詞表（逐步填入）
const full = {}; // 輸出（含 _pin）
const trace = {};
const stat = { empty: 0, explicit: 0, withFolk: 0 };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// 每個詞的預期標準音＝辭典對這個詞本身的讀音（base.words.json：inferable 詞＝各字 primary，與辭典相同）。
// 注意：不能改用「引擎對 {} 詞的子詞推算」當預期值。引擎只認得有存 std 的子詞，會挑到跨在中間的錯誤子詞
// （例「主觀主義」：「主觀」是 {} 被跳過，反而挑中「觀主」ㄍㄨㄢˋ）。這類詞由下方的存法判定改存明確 std。
const expected = {}; // 詞 → 預期標準音（驗證用）
const order = Object.keys(baseWords).sort((a, b) => [...a].length - [...b].length);
for (const word of order) {
	const b = baseWords[word];
	const std = b.std;
	expected[word] = std;
	const ov = wordOv[word];
	const noSandhi = ov?.folk?.sandhi === false;
	const { folk: target, src } = folkTarget(word, std);
	const filled = target.map((v, i) => v ?? std[i]);
	const hasFolk = !same(filled, std);

	const explicitEntry = { std: [...std] };
	if (hasFolk) explicitEntry.folk = filled;
	if (noSandhi) explicitEntry.sandhi = false;

	let entry = null;
	if (b.kind !== "added" && !noSandhi) {
		// 先試 {}
		stored[word] = {};
		const natStd = resolve(word, { words: stored, characters: engineChars, folk: false, sandhi: false });
		const natFolk = resolve(word, { words: stored, characters: engineChars, folk: true, sandhi: false });
		stored[word] = explicitEntry;
		const expStd = resolve(word, { words: stored, characters: engineChars, folk: false, sandhi: false });
		const expFolk = resolve(word, { words: stored, characters: engineChars, folk: true, sandhi: false });
		const ok = same(natStd, expStd) && target.every((v, i) => v == null || natFolk[i] === expFolk[i]);
		if (ok) entry = {};
	}
	if (entry) {
		stored[word] = {};
		full[word] = {};
		stat.empty++;
	} else {
		stored[word] = explicitEntry;
		full[word] = b.kind === "added" ? { ...explicitEntry, _pin: true } : explicitEntry;
		stat.explicit++;
		if (hasFolk) stat.withFolk++;
	}
	if (target.some((v) => v != null)) trace[word] = { std, folk: filled, src, stored: entry ? "{}" : "explicit" };
}

writeJson(join(BUILD, "characters.full.json"), characters);
writeJson(join(BUILD, "words.full.json"), full);
writeJson(join(BUILD, "trace.json"), trace);
writeJson(join(BUILD, "expected-std.json"), expected, "");
writeJson(join(BUILD, "folk-warnings.json"), warnings);
console.log(`詞：${order.length}（存 {} ${stat.empty}、明確 ${stat.explicit}，其中有俗讀 ${stat.withFolk}）；警告 ${warnings.length}`);
