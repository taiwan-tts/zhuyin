// 產生三語言一致性測試的標準答案：以 JS 引擎（src/js/engine.js）為基準，
// 對一批語料在多種模式下計算讀音，寫入 build/parity/golden.json。
// Python（tests/test_parity.py）與 Kotlin（ParityTest.kt）讀這份檔案逐筆比對。
//
// 語料：
//   - tests/fixtures/resolve-cases.json 的所有輸入
//   - dist/data/words.json 的每一個詞
//   - 相鄰詞兩兩（每 4 組取 1）、三三（每 12 組取 1）串接的句子（測跨詞斷詞與三聲連讀）
//
// 用法：node tests/gen-parity.js

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, VERSION } from "../pipeline/lib/meta.js";
import { resolve } from "../src/js/engine.js";

const characters = JSON.parse(readFileSync(join(ROOT, "dist", "data", "characters.json"), "utf8"));
const words = JSON.parse(readFileSync(join(ROOT, "dist", "data", "words.json"), "utf8"));
const fixtures = JSON.parse(readFileSync(join(ROOT, "tests", "fixtures", "resolve-cases.json"), "utf8"));

/** 產生語料（去重、保持順序） */
export function buildCorpus() {
	const wordKeys = Object.keys(words);
	const seen = new Set();
	const corpus = [];
	const add = (s) => {
		if (s && !seen.has(s)) {
			seen.add(s);
			corpus.push(s);
		}
	};
	for (const c of fixtures.cases) add(c.input);
	for (const w of wordKeys) add(w);
	for (let i = 0; i + 1 < wordKeys.length; i += 4) add(wordKeys[i] + wordKeys[i + 1]);
	for (let i = 2; i + 2 < wordKeys.length; i += 12) add(wordKeys[i] + wordKeys[i + 1] + wordKeys[i + 2]);
	return corpus;
}

export const MODES = [
	{ folk: true, sandhi: true },
	{ folk: false, sandhi: true },
	{ folk: true, sandhi: false },
];

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
	const corpus = buildCorpus();
	const outputs = MODES.map((m) => corpus.map((t) => resolve(t, { ...m, words, characters })));
	const dir = join(ROOT, "build", "parity");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "golden.json"), JSON.stringify({ version: VERSION, modes: MODES, inputs: corpus, outputs }));
	console.log(`已產生 build/parity/golden.json（${corpus.length} 筆語料 × ${MODES.length} 種模式）`);
}
