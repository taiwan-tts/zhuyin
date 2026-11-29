// 注音引擎：完整版（含詞邊界 wordId 與兩階段三聲連讀變調）。
//
// 與 tests/support/resolver.js 的差異：
//   - resolver.js 是「最簡引擎模擬」，刻意關閉三聲連讀（測試用，避免變調影響本調比對）。
//   - engine.js 是「完整引擎」，跑完整的一/不/三聲連讀變調，與 kotlin/ 的 ZhuyinDict.kt、python/src/engine.py 對等（由 tests/ 的一致性測試驗證）。
//   - engine.js 是 js/dist/ 打包的對外 API（resolve(text, options)）。
//
// 行為遵守 SCHEMA.md 與 RULES.md：
//   1. 最長匹配斷詞（基於 words）
//   2. 命中詞：用其 std 或 folk；{} 退回各字 primary
//   3. 未命中字：用該字 primary（folk 模式取字級 folk）
//   4. 每個音節標 wordId（同詞同號）與 fromWordStd（讀音是否定案）
//   5. 套變調：一、不（永遠）、三聲連讀（可選）
//
// 此模組獨立於資料來源——使用者必須提供 characters 與 words 物件。dist/ 版會把
// data/characters.json 與 data/words.json 內建進去。

import { applySandhi } from "./sandhi.js";

/**
 * @param {string} text 輸入字串（純漢字或混雜標點皆可；非漢字位置保留為空字串）
 * @param {object} [options]
 * @param {object} options.words 詞庫物件
 * @param {object} options.characters 字檔物件
 * @param {boolean} [options.folk=true] 是否優先採用台灣俗讀音
 * @param {boolean} [options.sandhi=true] 是否套用三聲連讀變調（一、不變調永遠套用）
 * @returns {string[]} 與 text 各字一一對應的注音陣列
 */
export function resolve(text, options = {}) {
	const { words, characters, folk = true, sandhi = true } = options;
	if (!words || !characters) {
		throw new Error("resolve() 需要 options.words 與 options.characters");
	}

	const charReading = (ch) => {
		const e = characters[ch];
		if (!e) return null;
		return folk && e.folk ? e.folk : e.std;
	};

	const chars = [...text];

	// 全段最長詞優先斷詞：對整段掃描所有可能詞、選最長者鎖定，
	// 鎖定段左右兩側分別遞迴。同長時取最左。語言學上比「左到右最長匹配」更合直覺，
	// 例「這條子午線」會切成「這|條|子午線」而不是「這|條子|午|線」。
	// segments：[{ start, len, entry } | { start, len, single: true }]
	const segments = [];
	function segment(lo, hi) {
		if (lo >= hi) return;
		let bestStart = -1, bestLen = 0, bestEntry = null;
		for (let s = lo; s < hi; s++) {
			for (let e = hi; e - s >= 2 && e - s > bestLen; e--) {
				const cand = chars.slice(s, e).join("");
				const entry = words[cand];
				if (!entry) continue;
				bestStart = s;
				bestLen = e - s;
				bestEntry = entry;
				break; // 此起點已找到最長，不必再縮
			}
		}
		if (bestStart < 0) {
			for (let p = lo; p < hi; p++) segments.push({ start: p, len: 1, single: true });
			return;
		}
		segment(lo, bestStart);
		segments.push({ start: bestStart, len: bestLen, entry: bestEntry });
		segment(bestStart + bestLen, hi);
	}
	segment(0, chars.length);

	const syllables = []; // { char, zhuyin, wordId, fromWordStd, noSandhi }
	let nextWordId = 0;
	for (const seg of segments) {
		if (seg.single) {
			const ch = chars[seg.start];
			syllables.push({
				char: ch,
				zhuyin: charReading(ch) ?? "",
				wordId: nextWordId++,
				fromWordStd: false,
				noSandhi: false,
			});
			continue;
		}
		const e = seg.entry;
		const reading = folk && e.folk ? e.folk : e.std;
		const wid = nextWordId++;
		// noSandhi: 詞條明文宣告不參與三聲變調（用於「喔喲」這類特例：實際音 ㄛˇㄧㄡˇ
		// 真的是兩個三聲連讀、不該被反掃變調成 ㄛˊㄧㄡˇ）。
		const noSandhi = e.sandhi === false;
		if (reading && reading.length === seg.len) {
			for (let k = 0; k < seg.len; k++) {
				syllables.push({
					char: chars[seg.start + k],
					zhuyin: reading[k],
					wordId: wid,
					fromWordStd: true,
					noSandhi,
				});
			}
		} else {
			// {} 詞 fallback:對每個字位置先找「含該位置最長子詞 std」,沒有才退到字 primary。
			// 這讓「阿根廷共和國」`{}` 走「共和國」子詞 std=ㄍㄨㄥˋ ㄏㄜˊ ㄍㄨㄛˊ,
			// 而非用字 primary(若「和」primary=ㄏㄢˋ,直拼會錯成 ㄏㄢˋ)。
			// 注意:子詞 std 不視為「定案」(fromWordStd 仍 false),允許三聲連讀變調介入。
			const segReadings = new Array(seg.len);
			// 掃所有 [lo, hi) 子段,找含每個位置的最長有 std 子詞
			for (let s = 0; s < seg.len; s++) {
				for (let l = seg.len; l > s + 1; l--) {
					if (l - s === seg.len) continue; // 整詞自己跳過(就是當前 `{}`)
					const sub = chars.slice(seg.start + s, seg.start + l).join("");
					const subEntry = words[sub];
					if (!subEntry) continue;
					const subReading = folk && subEntry.folk ? subEntry.folk : subEntry.std;
					if (!subReading || subReading.length !== l - s) continue;
					for (let k = s; k < l; k++) {
						if (segReadings[k] == null) segReadings[k] = subReading[k - s];
					}
					break; // 此起點已找到最長,不必再縮
				}
			}
			for (let k = 0; k < seg.len; k++) {
				const z = segReadings[k] ?? charReading(chars[seg.start + k]) ?? "";
				syllables.push({
					char: chars[seg.start + k],
					zhuyin: z,
					wordId: wid,
					fromWordStd: false,
					noSandhi,
				});
			}
		}
	}

	const toned = applySandhi(syllables, { skipThirdTone: !sandhi });
	return toned.map((s) => s.zhuyin);
}
