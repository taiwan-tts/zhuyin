// 詞庫簡化：對「std 等於『最長匹配子詞/字 + 不/一變調規則』推算」的詞，
// 把 std 移除（值改 {}，讓引擎遞迴推算）。
//
// 動機：
//   - 節省空間（重複資訊不必收）。
//   - 讓更短子詞的 folk 自動遞移（例「舒服」加 folk → 「不舒服」「不太舒服」等
//     全部跟著改，不必逐個維護）。
//
// 限制：
//   - 只跑「不」「一」變調（範圍小、規則明確、不依語法結構）。
//   - **不跑三聲連讀**（取決於語法結構，無法機械判定，原規則繼續保留 std）。
//
// 演算法：
//   對一個 W：把 W 用最長匹配切成子片段（在 words 找；找不到就單字），
//   每片段取本調讀音（子詞 std 或 {} 推算的話用各字 primary、單字直接 primary），
//   串起來套不/一變調，與 W 原 std 比對。一致 → 可推算。

import { applySandhi } from "../../src/js/sandhi.js";

/**
 * 對單字陣列做最長匹配切詞。
 * @param {string[]} chars
 * @param {Set<string>} wordSet 已知詞集合
 * @param {string} [excludeWord] 切詞時要排除的詞（防止 W 用自己當子詞推算）
 * @returns {string[][]} 切完的片段（每段是 chars 子陣列）；總和 = chars
 */
export function longestMatchSegments(chars, wordSet, excludeWord) {
	const out = [];
	let i = 0;
	while (i < chars.length) {
		let matched = null;
		for (let j = chars.length; j > i; j--) {
			if (j - i === 1) break; // 單字另外處理
			const candidate = chars.slice(i, j).join("");
			if (candidate === excludeWord) continue;
			if (wordSet.has(candidate)) {
				matched = j - i;
				break;
			}
		}
		if (matched == null) matched = 1; // 退回單字
		out.push(chars.slice(i, i + matched));
		i += matched;
	}
	return out;
}

/**
 * 給一個詞段（chars 陣列），取它的本調讀音（逐字注音陣列）。
 * 對含 ≥ 2 字的段（= 已被 longestMatchSegments 切出的子詞），優先用子詞 std；
 * 沒 std 才退到字 primary。對單字段直接用 primary。
 *
 * 引擎已支援 `{}` 詞 fallback 走子詞 std（engine.js 對 {} 段先掃含每位置最長子詞），
 * 此處的「能否簡化」判定須與引擎行為一致，否則會把實際引擎吐不同的詞錯誤簡化掉。
 */
function segmentBenpiao(chars, words, primaryOf) {
	if (chars.length === 1) return [primaryOf(chars[0])];
	const word = chars.join("");
	const entry = words[word];
	if (entry?.std && entry.std.length === chars.length) return [...entry.std];
	return chars.map(primaryOf);
}

/**
 * 嘗試把一個有 std 的詞推算回去；若推算結果 === 原 std，則可簡化為 {}。
 *
 * @param {string} word
 * @param {string[]} originalStd 詞的原 std
 * @param {object} words 完整詞庫（已建好的 words.json）
 * @param {(ch:string)=>string|null} primaryOf 取字 primary 注音
 * @returns {boolean} 是否可簡化
 */
export function canSimplifyWord(word, originalStd, words, primaryOf, wordSet) {
	const chars = [...word];
	if (chars.length !== originalStd.length) return false;

	// 切詞時排除 W 自己（不然會無限套自己的 std → 永遠相等）
	const set = wordSet ?? new Set(Object.keys(words));
	const segments = longestMatchSegments(chars, set, word);
	if (segments.length === 1 && segments[0].length === chars.length) {
		// 整個 W 只切成一段（單字長度 N，等於自己）—— 沒有更短子詞可推算
		return false;
	}

	// 串接各段本調
	const flat = [];
	for (const seg of segments) {
		const segReading = segmentBenpiao(seg, words, primaryOf);
		if (segReading.some((z) => z == null)) return false;
		for (let i = 0; i < seg.length; i++) {
			flat.push({ char: seg[i], zhuyin: segReading[i] });
		}
	}

	// 套變調（不含三聲連讀）
	const inferred = applySandhi(flat, { skipThirdTone: true }).map((s) => s.zhuyin);
	return inferred.every((z, i) => z === originalStd[i]);
}

/**
 * 對整個詞庫跑簡化 pass：所有有 std 的詞嘗試簡化，能簡化的 std 改 {}。
 * 原地修改 words；回傳簡化字數。
 */
export function simplifyWords(words, primaryOf) {
	let simplified = 0;
	const wordSet = new Set(Object.keys(words));
	// 短詞優先處理：較短的詞被簡化後，較長的詞有更多 {} 子詞可遞迴
	// （segmentBenpiao 對 {} 子詞退回字 primary，效果一致；但仍以短先為清晰）
	const wordsByLen = Object.keys(words).sort((a, b) => [...a].length - [...b].length);
	for (const word of wordsByLen) {
		const entry = words[word];
		if (!entry?.std) continue;
		if (entry._pin) continue; // manual-word-additions 補入,顯式覆蓋意圖,不可簡化
		if (canSimplifyWord(word, entry.std, words, primaryOf, wordSet)) {
			delete entry.std;
			simplified++;
		}
	}
	return simplified;
}
