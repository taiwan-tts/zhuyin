// 主檔消費端的「最簡引擎」模擬：給一段中文字串，輸出逐字注音陣列。
//
// 行為遵守 SCHEMA.md 與 RULES.md：
//   1. 對字串做「最長匹配斷詞」（基於 words.json 既有條目）
//   2. 命中的詞：用其 std 或 folk（取決於消費端是否啟用 folk）；
//      若值為 {}（可推算）→ 退回該段各字 primary
//   3. 未命中的字：用 characters.json 的字 primary
//   4. 對全串套用「不」「一」變調（不跑三聲連讀，保留語意中性）
//
// 輸入 schema（消費端精簡版，由 emit-compact.js 產出於 data/）：
//   characters.json：{ "字": { std, folk? } }
//   words.json：{ "詞": {} | { std?, folk? } }
//
// 這個函式存在的目的：讓 JSON 表驅動的測試能用「字串 → 注音陣列」一致對照。

import { applySandhi } from "../../src/js/sandhi.js";

/**
 * @param {string} text 輸入字串（多為純漢字；標點/空白會原樣保留為單一段、注音為空）
 * @param {object} options
 * @param {object} options.words 詞庫物件（data/words.json 內容）
 * @param {object} options.characters 字檔物件（data/characters.json 內容）
 * @param {boolean} [options.folk=false] 是否啟用 folk
 * @returns {string[]} 與 text 各字一一對應的注音陣列（標點等非漢字位置回傳空字串）
 */
export function resolve(text, { words, characters, folk = false }) {
	// 取字的 primary 讀音；folk 模式下若有 folk 欄則替換為 folk。
	// 對應 SCHEMA「字與詞採對稱結構」：詞 {} 與字省略 folk 都遵循「無差異時跟隨 std」。
	const primaryOf = (ch) => {
		const e = characters[ch];
		if (!e) return null;
		return folk && e.folk ? e.folk : e.std;
	};

	const chars = [...text];
	const out = []; // { char, zhuyin } 逐字
	let i = 0;
	while (i < chars.length) {
		// 最長匹配（從整段往前縮）
		let matched = null;
		let matchedReading = null;
		for (let j = chars.length; j > i; j--) {
			const candidate = chars.slice(i, j).join("");
			const entry = words[candidate];
			if (!entry) continue;
			matched = j - i;
			// folk 優先：啟用且詞條有 folk → 用 folk；否則用 std
			const reading = folk && entry.folk ? entry.folk : entry.std;
			if (reading && reading.length === matched) {
				matchedReading = reading;
			} else {
				// {} 可推算 → 退回各字 primary（folk 模式自動套字級 folk）
				matchedReading = chars.slice(i, j).map(primaryOf);
			}
			break;
		}
		if (matched == null) {
			// 未命中任何詞 → 單字（用 primaryOf 取讀音，folk 模式自動套字級 folk）
			const ch = chars[i];
			out.push({ char: ch, zhuyin: primaryOf(ch) ?? "" });
			i += 1;
			continue;
		}
		// {} 詞 fallback:若 matchedReading 是「各字 primary 串」(走 line 53 那條路徑),
		// 改成優先用子詞 std 補各位置。與 engine.js 對齊。
		const wasInferable = !(words[chars.slice(i, i + matched).join("")]?.std || words[chars.slice(i, i + matched).join("")]?.folk);
		if (wasInferable) {
			const segReadings = new Array(matched);
			for (let s = 0; s < matched; s++) {
				for (let l = matched; l > s + 1; l--) {
					if (l - s === matched) continue;
					const sub = chars.slice(i + s, i + l).join("");
					const subEntry = words[sub];
					if (!subEntry) continue;
					const subReading = folk && subEntry.folk ? subEntry.folk : subEntry.std;
					if (!subReading || subReading.length !== l - s) continue;
					for (let k = s; k < l; k++) {
						if (segReadings[k] == null) segReadings[k] = subReading[k - s];
					}
					break;
				}
			}
			for (let k = 0; k < matched; k++) {
				out.push({ char: chars[i + k], zhuyin: segReadings[k] ?? matchedReading[k] ?? "" });
			}
		} else {
			for (let k = 0; k < matched; k++) {
				out.push({ char: chars[i + k], zhuyin: matchedReading[k] ?? "" });
			}
		}
		i += matched;
	}

	// 套變調（不/一），不跑三聲連讀
	const sandhied = applySandhi(out, { skipThirdTone: true });
	return sandhied.map((s) => s.zhuyin);
}
