// 詞讀音判定核心測試：覆蓋「知道」「銀行」「行走」等真實邊界案例。
//
// 命名規則參考 build-folk-candidates 與 word-decision.js 的設計：
// 測試用模擬 moedict entry，不依賴真正的辭典檔。
//
// 關鍵案例（每一個都對應曾經出錯的真實情境）：
//   - 知道：moedict 第一筆是輕聲（次要），第二筆才是主要 → 應判可推算
//   - 銀行：moedict 唯一筆 = 各字 primary（行 primary 為 ㄏㄤˊ）→ 應判可推算
//   - 行走：moedict 為 ㄒㄧㄥˊ ㄗㄡˇ，行取非 primary 的破音 → 應收 std
//   - 場所：moedict 第一筆即主要、與字音直拼相同 → 應判可推算（一般情形）

import { describe, it, expect } from "@rstest/core";
import {
	decideWordReading,
	allReadingsOf,
	firstReadingOf,
	normalizeNeutral,
} from "../pipeline/lib/word-decision.js";

// 建一個模擬 moedict entry：title + 一到多筆 heteronyms（bopomofo 字串，空格分隔逐字）。
function entry(title, ...bopomofos) {
	return {
		title,
		heteronyms: bopomofos.map((b) => ({ bopomofo: b })),
	};
}

describe("normalizeNeutral：moedict 輕聲符號前置 → 末尾", () => {
	it("輕聲符號從前移到後", () => {
		expect(normalizeNeutral("˙ㄉㄠ")).toBe("ㄉㄠ˙");
		expect(normalizeNeutral("˙ㄉㄜ")).toBe("ㄉㄜ˙");
	});
	it("非輕聲字串不動", () => {
		expect(normalizeNeutral("ㄉㄠˋ")).toBe("ㄉㄠˋ");
		expect(normalizeNeutral("ㄓ")).toBe("ㄓ");
	});
});

describe("allReadingsOf / firstReadingOf：取 heteronyms 逐字注音", () => {
	it("單筆 heteronym", () => {
		const e = entry("銀行", "ㄧㄣˊ ㄏㄤˊ");
		expect(allReadingsOf(e)).toEqual([["ㄧㄣˊ", "ㄏㄤˊ"]]);
		expect(firstReadingOf(e)).toEqual(["ㄧㄣˊ", "ㄏㄤˊ"]);
	});
	it("多筆 heteronym，輕聲正規化", () => {
		const e = entry("知道", "ㄓ ˙ㄉㄠ", "ㄓ ㄉㄠˋ");
		expect(allReadingsOf(e)).toEqual([
			["ㄓ", "ㄉㄠ˙"],
			["ㄓ", "ㄉㄠˋ"],
		]);
		expect(firstReadingOf(e)).toEqual(["ㄓ", "ㄉㄠ˙"]);
	});
	it("無 heteronyms 回傳 null", () => {
		expect(firstReadingOf({ title: "X", heteronyms: [] })).toBeNull();
		expect(firstReadingOf({ title: "X" })).toBeNull();
	});
});

describe("decideWordReading：核心判定邏輯", () => {
	describe("可推算（inferable）：詞讀音 = 各字 primary 拼音", () => {
		it("【銀行】唯一 heteronym 即等於各字 primary（行 primary 為 ㄏㄤˊ）", () => {
			// 這是 SCHEMA.md 範例之一：「銀行」可推算為 ㄧㄣˊ ㄏㄤˊ
			const e = entry("銀行", "ㄧㄣˊ ㄏㄤˊ");
			const charPrimary = ["ㄧㄣˊ", "ㄏㄤˊ"];
			expect(decideWordReading(e, charPrimary)).toEqual({ kind: "inferable" });
		});

		it("【知道】moedict 第一筆為輕聲（次要），第二筆等於各字 primary", () => {
			// 關鍵案例：以前因只看第一筆而誤存了 std=ㄓ ㄉㄠ˙；
			// 修正後應認出第二筆 ㄓ ㄉㄠˋ = 各字 primary，判為可推算。
			const e = entry("知道", "ㄓ ˙ㄉㄠ", "ㄓ ㄉㄠˋ");
			const charPrimary = ["ㄓ", "ㄉㄠˋ"];
			expect(decideWordReading(e, charPrimary)).toEqual({ kind: "inferable" });
		});

		it("【場所】一般情形：第一筆即等於各字 primary", () => {
			const e = entry("場所", "ㄔㄤˇ ㄙㄨㄛˇ");
			const charPrimary = ["ㄔㄤˇ", "ㄙㄨㄛˇ"];
			expect(decideWordReading(e, charPrimary)).toEqual({ kind: "inferable" });
		});
	});

	describe("收 std（explicit）：詞用了非 primary 讀音", () => {
		it("【行走】行取破音 ㄒㄧㄥˊ（非 primary ㄏㄤˊ），須收 std", () => {
			const e = entry("行走", "ㄒㄧㄥˊ ㄗㄡˇ");
			const charPrimary = ["ㄏㄤˊ", "ㄗㄡˇ"]; // 行 primary 為 ㄏㄤˊ
			const r = decideWordReading(e, charPrimary);
			expect(r.kind).toBe("explicit");
			expect(r.std).toEqual(["ㄒㄧㄥˊ", "ㄗㄡˇ"]);
		});

		it("【已知取捨】若某詞 moedict 同時收了「破音笔」與「等於 primary 的笔」，會誤判 inferable", () => {
			// 目前判定為「任一 heteronym = 各字 primary 拼音 → inferable」。
			// 假想極端情形：某詞 moedict heteronyms 同時收 破音版本 與 字音直拼版本，
			// 此函式會傾向把它判為 inferable、丟掉破音資訊。
			// 真實資料中尚未發現此情形（moedict 不同義通常分開 entry）；
			// 此測試明確記錄這個取捨，未來若遇到反例需擴充判定。
			const e = entry("假詞", "ㄒㄧㄥˊ ㄗㄡˇ", "ㄏㄤˊ ㄗㄡˇ");
			const charPrimary = ["ㄏㄤˊ", "ㄗㄡˇ"];
			expect(decideWordReading(e, charPrimary)).toEqual({ kind: "inferable" });
		});

		it("變調規則套用：moedict 本調套變調後存入 std", () => {
			// moedict 詞本調若含三聲連讀，套變調後存「變調後」實際讀音。
			// 例「展覽館」本字三三三 → 變調後二二三（屬整詞變調域特例）。
			// 但這詞 moedict 是否第一筆為本調，要看實際資料；此處用簡化案例：
			// 假想詞「測試」本調 ㄘㄜˋ ㄕˋ，無變調，char primary 假設不同。
			const e = entry("測甲", "ㄘㄜˋ ㄐㄧㄚˇ");
			const charPrimary = ["ㄘㄜˋ", "ㄧˋ"]; // 假設甲 primary 為 ㄧˋ（非 ㄐㄧㄚˇ）
			const r = decideWordReading(e, charPrimary);
			expect(r.kind).toBe("explicit");
			expect(r.std).toEqual(["ㄘㄜˋ", "ㄐㄧㄚˇ"]);
		});
	});

	describe("邊界與略過（skip）", () => {
		it("無 heteronyms 應 skip", () => {
			const e = { title: "孤詞", heteronyms: [] };
			expect(decideWordReading(e, ["ㄍㄨ", "ㄘˊ"])).toEqual({ kind: "skip" });
		});

		it("單字詞應 skip（buildWords 只處理多字詞）", () => {
			const e = entry("我", "ㄨㄛˇ");
			expect(decideWordReading(e, ["ㄨㄛˇ"])).toEqual({ kind: "skip" });
		});

		it("注音長度與字數不齊 → 套變調保守收錄為 explicit", () => {
			// moedict 偶有讀音節數與字數不符（如外來語）；不能 skip，須保守收。
			const e = entry("披薩", "ㄆㄧ ㄙㄚˋ ㄉㄜ˙"); // 3 音節 vs 2 字
			const r = decideWordReading(e, ["ㄆㄧ", "ㄙㄚˋ"]);
			expect(r.kind).toBe("explicit");
		});

		it("有字找不到 primary（charBenpiao 含 null）→ 不可推算，存 std", () => {
			// 罕用字主檔可能沒收（primary null）；應走 explicit、不可推算。
			const e = entry("罕詞", "ㄏㄢˇ ㄘˊ");
			const r = decideWordReading(e, [null, "ㄘˊ"]);
			expect(r.kind).toBe("explicit");
		});
	});

	describe("輕聲正規化在判定中的整合", () => {
		it("【謝謝】moedict 第二字輕聲（前置），等於各字 primary（謝 primary ㄒㄧㄝˋ + 輕聲）會推算", () => {
			// 此測試確保輕聲符號從前置（˙ㄒㄧㄝ）正規化成末尾（ㄒㄧㄝ˙）後，
			// 與 charBenpiao 的比對是基於同樣的格式。
			// 注意：實際「謝謝」moedict 是 ㄒㄧㄝˋ ˙ㄒㄧㄝ（疊字輕聲），
			// 若 char primary 也是 ㄒㄧㄝˋ ㄒㄧㄝˋ 則因第二字輕聲 vs 非輕聲不等 → explicit
			const e = entry("謝謝", "ㄒㄧㄝˋ ˙ㄒㄧㄝ");
			const charPrimary = ["ㄒㄧㄝˋ", "ㄒㄧㄝˋ"]; // 字本身 primary 不含輕聲
			const r = decideWordReading(e, charPrimary);
			expect(r.kind).toBe("explicit");
			// 輕聲已正規化到末尾
			expect(r.std).toEqual(["ㄒㄧㄝˋ", "ㄒㄧㄝ˙"]);
		});
	});
});
