// 步驟 3b：精簡的安全網。emit-compact 判斷「刪掉這個詞會不會改變讀音」時用的切詞方式與引擎不同，
// 少數詞刪掉後讀音會走樣。這裡用真正的引擎逐詞比對完整版與精簡版，走樣的詞放回精簡版，
// 重複到完全一致為止（放回的詞可能影響其他詞的切法）。
//
//   輸入／輸出：build/*.full.json → 改寫 dist/data/words.json

import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { BUILD, DATA, readJson } from "./lib/paths.js";
import { resolve } from "../src/js/engine.js";

const fullChars = readJson(join(BUILD, "characters.full.json"));
const fullWords = readJson(join(BUILD, "words.full.json"));
const dataChars = readJson(join(DATA, "characters.json"));
const dataWords = readJson(join(DATA, "words.json"));

const engineChars = Object.fromEntries(
	Object.entries(fullChars).map(([ch, rs]) => {
		const p = rs.find((r) => r.primary) ?? rs[0];
		return [ch, p.folk ? { std: p.std, folk: p.folk } : { std: p.std }];
	}),
);
const strip = ({ _pin, ...e }) => e;
const fullEngineWords = Object.fromEntries(Object.entries(fullWords).map(([w, e]) => [w, strip(e)]));
const say = (w, words, chars, folk) => resolve(w, { words, characters: chars, folk, sandhi: false }).join(" ");

let restored = [];
for (let round = 1; round <= 10; round++) {
	const bad = [];
	for (const w of Object.keys(fullWords)) {
		for (const folk of [false, true]) {
			if (say(w, dataWords, dataChars, folk) !== say(w, fullEngineWords, engineChars, folk)) {
				bad.push(w);
				break;
			}
		}
	}
	if (!bad.length) break;
	for (const w of bad) dataWords[w] = strip(fullWords[w]);
	restored.push(...bad);
	console.log(`第 ${round} 輪：放回 ${bad.length} 詞（${bad.slice(0, 10).join("、")}）`);
}
writeFileSync(join(DATA, "words.json"), JSON.stringify(dataWords) + "\n", "utf8");
writeFileSync(join(BUILD, "compact-restored.json"), JSON.stringify(restored) + "\n", "utf8");
console.log(`精簡版：${Object.keys(dataWords).length} 詞（安全網放回 ${restored.length} 詞）`);
