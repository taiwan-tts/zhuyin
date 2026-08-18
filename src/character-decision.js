// 單字讀音的抽取核心：給 moedict 字條目、決定該字的 readings 陣列與 primary。
//
// 為何不直接信 moedict 順序：moedict 會重排序 heteronyms 把次要讀音排前面。
// 例「我」moedict 第一筆 ㄜˇ（讀音）、第二筆 ㄨㄛˇ（語音）— 主要讀音是 ㄨㄛˇ。
// 例「液」moedict 第一筆 ㄧˋ（讀音）、第二筆 ㄧㄝˋ（語音）— 主要讀音是 ㄧㄝˋ。
//
// 這個函式接受一個選用的 primaryHint：若 hint 在該字的讀音中存在，就用它當 primary；
// 否則退回 moedict 第一筆。primaryHint 的來源是審定後的 review/folk-candidates.json。

import { normalizeNeutral } from "./word-decision.js";

/**
 * 從 moedict 字條目產生 readings 陣列（含 primary 標記）。
 *
 * @param {object} entry moedict 字條目（含 heteronyms）
 * @param {string} [primaryHint] 期望的 primary 注音；若在 readings 中存在，就用它
 * @returns {Array<{std:string, primary?:true}>} 讀音陣列；空陣列表示無有效讀音
 */
export function decideCharacterReadings(entry, primaryHint) {
	const readings = [];
	const seen = new Set();
	for (const het of entry.heteronyms ?? []) {
		const raw = het?.bopomofo?.trim();
		if (!raw) continue;
		const bopomofo = normalizeNeutral(raw);
		if (seen.has(bopomofo)) continue;
		seen.add(bopomofo);
		readings.push({ std: bopomofo });
	}
	if (readings.length === 0) return readings;

	// 決定 primary：若有 hint 且 hint 在 readings 中，就用 hint；否則用第一筆。
	// 若 hint 不在字典既有讀音中（破例：如「台」字典只收 ㄊㄞ/ㄧˊ，但異體字「臺」
	// primary 是 ㄊㄞˊ，manual-char-primary 需要插入這個字典沒有的讀音當 primary），
	// 就把 hint 插入 readings 陣列（不覆蓋既有讀音，只是新增一筆並設為 primary）。
	let hintIndex =
		primaryHint != null ? readings.findIndex((r) => r.std === primaryHint) : -1;
	if (primaryHint != null && hintIndex < 0) {
		readings.push({ std: primaryHint });
		hintIndex = readings.length - 1;
	}
	const primaryIndex = hintIndex >= 0 ? hintIndex : 0;
	readings[primaryIndex].primary = true;
	return readings;
}
