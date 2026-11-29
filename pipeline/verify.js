// 建置的最後一道檢查：「資料檔實際念出來的讀音」就是預期的讀音。任何一項不符就讓建置失敗。
//
//   (a) 完整版 vs 預期：每個詞以完整版詞表用引擎念（sandhi=false），標準音模式要等於預期標準音
//       （build/expected-std.json），俗讀模式在有指定俗讀的位置要等於預期俗讀（build/trace.json）
//   (b) 精簡版 vs 完整版：精簡後（dist/data/）念出來要和完整版完全相同
//
// 結果寫入 build/verify.json。

import { join } from "node:path";
import { BUILD, DATA, readJson, writeJson } from "./lib/paths.js";
import { resolve } from "../src/js/engine.js";

const fullChars = readJson(join(BUILD, "characters.full.json"));
const fullWords = readJson(join(BUILD, "words.full.json"));
const dataChars = readJson(join(DATA, "characters.json"));
const dataWords = readJson(join(DATA, "words.json"));
const trace = readJson(join(BUILD, "trace.json"));
const expectedStd = readJson(join(BUILD, "expected-std.json"));

const fullEngineChars = Object.fromEntries(
	Object.entries(fullChars).map(([ch, rs]) => {
		const p = rs.find((r) => r.primary) ?? rs[0];
		return [ch, p.folk ? { std: p.std, folk: p.folk } : { std: p.std }];
	}),
);
// 完整版詞表去掉內部旗標 _pin，與引擎看到的一致
const fullEngineWords = Object.fromEntries(Object.entries(fullWords).map(([w, { _pin, ...e }]) => [w, e]));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const say = (w, words, chars, folk) => resolve(w, { words, characters: chars, folk, sandhi: false });

const problems = { expected: [], compact: [] };
for (const w of Object.keys(fullWords)) {
	const fStd = say(w, fullEngineWords, fullEngineChars, false);
	const fFolk = say(w, fullEngineWords, fullEngineChars, true);
	// 暫時把該詞換成「預期讀音」的明確條目念一次，再還原（不複製整份詞表）
	const saved = fullEngineWords[w];
	fullEngineWords[w] = { std: expectedStd[w], ...(trace[w] ? { folk: trace[w].folk } : {}) };
	const eStd = say(w, fullEngineWords, fullEngineChars, false);
	const eFolk = say(w, fullEngineWords, fullEngineChars, true);
	fullEngineWords[w] = saved;
	const folkOk = !trace[w] || trace[w].src.every((s, i) => s == null || fFolk[i] === eFolk[i]);
	if (!same(fStd, eStd) || !folkOk) problems.expected.push({ word: w, std: [fStd, eStd], folk: [fFolk, eFolk] });

	const cStd = say(w, dataWords, dataChars, false);
	const cFolk = say(w, dataWords, dataChars, true);
	if (!same(cStd, fStd) || !same(cFolk, fFolk)) {
		problems.compact.push({ word: w, full: { std: fStd, folk: fFolk }, compact: { std: cStd, folk: cFolk } });
	}
}

writeJson(join(BUILD, "verify.json"), problems);
const ok = !problems.expected.length && !problems.compact.length;
console.log(
	`${ok ? "✓" : "✗"} 驗證 ${Object.keys(fullWords).length} 詞：完整版與預期不符 ${problems.expected.length}、精簡後讀音走樣 ${problems.compact.length}`,
);
for (const p of problems.expected.slice(0, 8)) console.log(`  預期不符：${p.word}`);
for (const p of problems.compact.slice(0, 8)) console.log(`  精簡走樣：${p.word}`);
if (!ok) process.exit(1);
