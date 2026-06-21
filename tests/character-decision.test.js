// 單字讀音抽取的測試：覆蓋 moedict 重排序導致 primary 跑錯的真實案例。

import { describe, it, expect } from "@rstest/core";
import { decideCharacterReadings } from "../src/character-decision.js";

// 建模擬 moedict 字條目：title + heteronyms bopomofo 字串列表。
function entry(title, ...bopomofos) {
	return {
		title,
		heteronyms: bopomofos.map((b) => ({ bopomofo: b })),
	};
}

describe("decideCharacterReadings：字級讀音抽取", () => {
	describe("無 hint：沿用 moedict 第一筆當 primary", () => {
		it("單音字：唯一讀音為 primary", () => {
			const r = decideCharacterReadings(entry("我", "ㄨㄛˇ"));
			expect(r).toEqual([{ std: "ㄨㄛˇ", primary: true }]);
		});

		it("多音字：第一筆為 primary（無 hint 時的預設行為）", () => {
			const r = decideCharacterReadings(entry("和", "ㄏㄜˊ", "ㄏㄢˋ", "ㄏㄨㄛˋ"));
			expect(r).toEqual([
				{ std: "ㄏㄜˊ", primary: true },
				{ std: "ㄏㄢˋ" },
				{ std: "ㄏㄨㄛˋ" },
			]);
		});

		it("輕聲符號從前置正規化為末尾", () => {
			const r = decideCharacterReadings(entry("的", "˙ㄉㄜ", "ㄉㄧˋ"));
			expect(r[0].std).toBe("ㄉㄜ˙");
			expect(r[0].primary).toBe(true);
		});

		it("重複讀音去重", () => {
			const r = decideCharacterReadings(entry("X", "ㄚ", "ㄚ", "ㄅ"));
			expect(r).toEqual([{ std: "ㄚ", primary: true }, { std: "ㄅ" }]);
		});

		it("無 heteronyms 回傳空陣列", () => {
			expect(decideCharacterReadings({ title: "X", heteronyms: [] })).toEqual([]);
			expect(decideCharacterReadings({ title: "X" })).toEqual([]);
		});
	});

	describe("有 hint：用 hint 矯正 primary（修正 moedict 重排序）", () => {
		it("【我】moedict 第一筆是讀音 ㄜˇ，但 hint ㄨㄛˇ 應成為 primary", () => {
			// 這是經典案例：moedict 把次要讀音排第一筆，需 hint 矯正。
			// 教育部官方語音 = ㄨㄛˇ（口語主流），讀音 = ㄜˇ（書面）。
			const e = entry("我", "ㄜˇ", "ㄨㄛˇ");
			const r = decideCharacterReadings(e, "ㄨㄛˇ");
			expect(r).toEqual([
				{ std: "ㄜˇ" },
				{ std: "ㄨㄛˇ", primary: true },
			]);
		});

		it("hint 即第一筆時：行為不變", () => {
			const e = entry("和", "ㄏㄜˊ", "ㄏㄢˋ");
			const r = decideCharacterReadings(e, "ㄏㄜˊ");
			expect(r[0].primary).toBe(true);
			expect(r[1].primary).toBeUndefined();
		});

		it("hint 不在 readings 中：退回 moedict 第一筆，不報錯", () => {
			// hint 提供了一個不存在的讀音時應安全降級，避免影響其他字的抽取。
			const e = entry("我", "ㄜˇ", "ㄨㄛˇ");
			const r = decideCharacterReadings(e, "ㄒㄒㄒ");
			expect(r[0]).toEqual({ std: "ㄜˇ", primary: true });
			expect(r[1]).toEqual({ std: "ㄨㄛˇ" });
		});

		it("hint 為 undefined / null：退回預設行為", () => {
			const e = entry("和", "ㄏㄜˊ", "ㄏㄢˋ");
			expect(decideCharacterReadings(e, undefined)[0].primary).toBe(true);
			expect(decideCharacterReadings(e, null)[0].primary).toBe(true);
			// 第一筆都是 ㄏㄜˊ
			expect(decideCharacterReadings(e, undefined)[0].std).toBe("ㄏㄜˊ");
		});

		it("只有一個讀音時，hint 必為該音才有效（其他值降級）", () => {
			const e = entry("一", "ㄧ");
			expect(decideCharacterReadings(e, "ㄧ")).toEqual([
				{ std: "ㄧ", primary: true },
			]);
			expect(decideCharacterReadings(e, "ㄦ")).toEqual([
				{ std: "ㄧ", primary: true },
			]);
		});
	});
});
