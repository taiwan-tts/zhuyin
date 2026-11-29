// 詞庫簡化 pass 2 邏輯測試：守住
//   1. longestMatchSegments 切詞行為（含排除自己）
//   2. canSimplifyWord 對「不/一變調可推算」的詞簡化、對「子詞 std 不一致」的詞不動
//   3. simplifyWords 不誤刪牽涉三聲連讀變調的詞

import { describe, it, expect } from "@rstest/core";
import {
	longestMatchSegments,
	canSimplifyWord,
	simplifyWords,
} from "../pipeline/lib/word-simplification.js";

describe("longestMatchSegments：最長匹配切詞", () => {
	it("有匹配子詞時，切出最長子詞", () => {
		const set = new Set(["舒服"]);
		const r = longestMatchSegments([..."不舒服"], set);
		expect(r).toEqual([["不"], ["舒", "服"]]);
	});

	it("無匹配時退回逐字", () => {
		const set = new Set();
		const r = longestMatchSegments([..."abc"], set);
		expect(r).toEqual([["a"], ["b"], ["c"]]);
	});

	it("excludeWord 排除：W 不能用自己當子詞", () => {
		const set = new Set(["不舒服", "舒服"]);
		const r = longestMatchSegments([..."不舒服"], set, "不舒服");
		// 應切成「不 | 舒服」，不是整段「不舒服」
		expect(r).toEqual([["不"], ["舒", "服"]]);
	});
});

describe("canSimplifyWord：判斷能否簡化", () => {
	const primaryOf = (ch) =>
		({ 不: "ㄅㄨˋ", 舒: "ㄕㄨ", 服: "ㄈㄨˊ", 坦: "ㄊㄢˇ", 我: "ㄨㄛˇ", 們: "ㄇㄣ˙" })[ch] ?? null;

	it("【不舒服】子詞「舒服」std=ㄕㄨ ㄈㄨ˙ → 推算= ㄅㄨˋ ㄕㄨ ㄈㄨ˙ === std → 可簡化", () => {
		// 引擎已支援 `{}` 詞 fallback 走子詞 std（engine.js 對 {} 段先找含位置最長子詞）。
		// word-simplification 跟著對齊：含 ≥ 2 字的段優先用子詞 std。
		// 「不舒服」=「不」+「舒服」(子詞 std=ㄕㄨ ㄈㄨ˙) → ㄅㄨˋ ㄕㄨ ㄈㄨ˙ === std → 可簡化。
		const words = {
			舒服: { std: ["ㄕㄨ", "ㄈㄨ˙"] },
			不舒服: { std: ["ㄅㄨˋ", "ㄕㄨ", "ㄈㄨ˙"] },
		};
		expect(
			canSimplifyWord("不舒服", ["ㄅㄨˋ", "ㄕㄨ", "ㄈㄨ˙"], words, primaryOf)
		).toBe(true);
	});

	it("【不舒坦】子詞「舒坦」std 為字 primary 直拼、但「不舒坦」結尾輕聲 → 推不出、不簡化", () => {
		const words = {
			舒坦: {}, // {} 退回字 primary：ㄕㄨ + ㄊㄢˇ
			不舒坦: { std: ["ㄅㄨˋ", "ㄕㄨ", "ㄊㄢ˙"] },
		};
		expect(
			canSimplifyWord("不舒坦", ["ㄅㄨˋ", "ㄕㄨ", "ㄊㄢ˙"], words, primaryOf)
		).toBe(false);
	});

	it("不能用自己當子詞：整個 W 找不到更短子詞 → 不簡化", () => {
		const words = {
			我們: { std: ["ㄨㄛˇ", "ㄇㄣ˙"] }, // 無「我」「們」以外的可推算路徑
		};
		// 「我」primary=ㄨㄛˇ、「們」primary=ㄇㄣ˙，直拼=ㄨㄛˇ ㄇㄣ˙ === std
		// 雖然可由字直拼推算（這應在 pass 1 就判可推算了），但若進到 pass 2
		// canSimplifyWord 也應同意（因為 segments=逐字 ≠ 整段 W）
		expect(
			canSimplifyWord("我們", ["ㄨㄛˇ", "ㄇㄣ˙"], words, primaryOf)
		).toBe(true);
	});

	it("含三聲連讀的詞：跳過三聲連讀變調，若 std 是變調後形式則不簡化", () => {
		// 假想詞「你好」std=[ㄋㄧˊ, ㄏㄠˇ]（前字已變二聲）；
		// 推算（不含三聲變調）= [ㄋㄧˇ, ㄏㄠˇ]，與 std 不等 → 不可簡化。
		// 這守住「不誤刪三聲變調已寫死的詞」。
		const primaryOf2 = (ch) =>
			({ 你: "ㄋㄧˇ", 好: "ㄏㄠˇ" })[ch] ?? null;
		const words = { 你好: { std: ["ㄋㄧˊ", "ㄏㄠˇ"] } };
		expect(
			canSimplifyWord("你好", ["ㄋㄧˊ", "ㄏㄠˇ"], words, primaryOf2)
		).toBe(false);
	});
});

describe("simplifyWords：對整個詞庫掃過", () => {
	const primaryOf = (ch) =>
		({ 不: "ㄅㄨˋ", 一: "ㄧ", 定: "ㄉㄧㄥˋ", 舒: "ㄕㄨ", 服: "ㄈㄨˊ", 你: "ㄋㄧˇ", 好: "ㄏㄠˇ" })[ch] ?? null;

	it("簡化可由字 primary + 不/一 規則推得的詞、保留其他詞", () => {
		// 「不一定」字本調 ㄅㄨˋ ㄧ ㄉㄧㄥˋ，套不/一變調：
		//   一(後接四聲)→ 變二聲 ㄧˊ；不(後接二聲)→ 維持四聲 ㄅㄨˋ
		//   結果 ㄅㄨˋ ㄧˊ ㄉㄧㄥˋ === std → 可簡化
		const words = {
			不一定: { std: ["ㄅㄨˋ", "ㄧˊ", "ㄉㄧㄥˋ"] },
			不舒服: { std: ["ㄅㄨˋ", "ㄕㄨ", "ㄈㄨ˙"] }, // 「服」輕聲非 primary ㄈㄨˊ → 不簡化
			你好: { std: ["ㄋㄧˊ", "ㄏㄠˇ"] }, // 三聲連讀 → 不簡化
		};
		const n = simplifyWords(words, primaryOf);
		expect(n).toBe(1);
		expect(words["不一定"]).toEqual({}); // 被簡化
		expect(words["不舒服"].std).toEqual(["ㄅㄨˋ", "ㄕㄨ", "ㄈㄨ˙"]); // 不動
		expect(words["你好"].std).toEqual(["ㄋㄧˊ", "ㄏㄠˇ"]); // 不動
	});
});
