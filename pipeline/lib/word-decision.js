// 詞讀音的判定核心：給一個 moedict 詞條目 + 各字 primary 本調，
// 決定該詞在 words.json 該存什麼（{} 可推算、或 {std:[...]} 收實際讀音）。
//
// 這是 build.js 的核心邏輯，抽成獨立純函式以便單元測試。

import { applySandhi } from "../../src/js/sandhi.js";

// moedict 輕聲符號置於音節「前」（˙ㄉㄜ）；本資料庫規範置於「末尾」（ㄉㄜ˙）。
const NEUTRAL = "˙";
export function normalizeNeutral(zhuyin) {
	if (zhuyin.startsWith(NEUTRAL)) {
		return zhuyin.slice(1) + NEUTRAL;
	}
	return zhuyin;
}

/** 取詞條「所有」heteronym 的逐字注音陣列（已正規化輕聲位置）。 */
export function allReadingsOf(entry) {
	const out = [];
	for (const het of entry.heteronyms ?? []) {
		const bopomofo = het?.bopomofo;
		if (!bopomofo) continue;
		out.push(bopomofo.trim().split(/\s+/).map(normalizeNeutral));
	}
	return out;
}

/** 取詞條第一個 heteronym 的逐字注音陣列；取不到回傳 null。 */
export function firstReadingOf(entry) {
	const readings = allReadingsOf(entry);
	return readings[0] ?? null;
}

/**
 * 判定詞在 words.json 該存什麼。
 *
 * @param {object} entry moedict 詞條目（含 title, heteronyms）
 * @param {string[]} charBenpiao 各字 primary 本調（依字序）；null 表查不到
 * @returns {{ kind: "skip" } | { kind: "inferable" } | { kind: "explicit", std: string[] }}
 *   - skip：無讀音或長度對不齊，不收錄
 *   - inferable：值為 {}，由「各字 primary + 變調規則」推算
 *   - explicit：值為 { std }，需要明確收錄變調後的讀音
 *
 * 關鍵規則：moedict 會重排序 heteronyms（把次要讀音排前面），故不能只看第一筆。
 * 須檢查「是否有任一 heteronym 等於各字 primary 相加」。
 *   - 例「知道」第一筆為輕聲 ㄓ ㄉㄠ˙、第二筆 ㄓ ㄉㄠˋ 才等於各字 primary，
 *     應判為可推算（統一讀主要音 ㄓ ㄉㄠˋ，輕聲不另收）。
 *   - 例「銀行」moedict 唯一筆 ㄧㄣˊ ㄏㄤˊ 即等於各字 primary（行 primary 為 ㄏㄤˊ），
 *     可推算。
 *   - 例「行走」moedict 為 ㄒㄧㄥˊ ㄗㄡˇ（行 取非 primary 的 ㄒㄧㄥˊ），無任一 heteronym
 *     等於 primary，須收 std。
 */
export function decideWordReading(entry, charBenpiao) {
	const chars = [...(entry.title ?? "")];
	if (chars.length < 2) return { kind: "skip" };

	const first = firstReadingOf(entry);
	if (!first) return { kind: "skip" };

	// 長度不齊：保守套變調後收錄
	if (first.length !== chars.length) {
		const fixed = applySandhi(
			chars.map((ch, i) => ({ char: ch, zhuyin: first[i] ?? "" }))
		).map((s) => s.zhuyin);
		return { kind: "explicit", std: fixed };
	}

	// 任一 heteronym 等於各字 primary → 可推算
	const allReadings = allReadingsOf(entry);
	const canInfer =
		charBenpiao.every((z) => z != null) &&
		allReadings.some(
			(reading) =>
				reading.length === chars.length &&
				charBenpiao.every((z, i) => z === reading[i])
		);
	if (canInfer) return { kind: "inferable" };

	// 收 std：對 moedict 第一筆套變調後存入
	const fixed = applySandhi(
		chars.map((ch, i) => ({ char: ch, zhuyin: first[i] }))
	).map((s) => s.zhuyin);
	return { kind: "explicit", std: fixed };
}
