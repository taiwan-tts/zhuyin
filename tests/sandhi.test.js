// 規則性變調引擎測試。覆蓋三條規則：一、不、三聲連讀。
//
// 注意：resolver.js 故意把三聲連讀關掉（skipThirdTone:true），因為實際引擎
// 該不該套三聲連讀取決於詞邊界資訊（見 RULES.md），resolver 是「最簡引擎模擬」、
// 不負責詞邊界處理，故保留中性。本測試直接驗 applySandhi 本身的行為。

import { describe, it, expect } from "@rstest/core";
import { applySandhi } from "../src/js/sandhi.js";

// 把「字 + 注音」陣列包成 sandhi 需要的 syllable 結構
function syl(pairs) {
	return pairs.map(([char, zhuyin]) => ({ char, zhuyin }));
}

// 同上但每個 pair 含 wordId（[char, zhuyin, wordId, fromWordStd?, noSandhi?]）
function sylW(pairs) {
	return pairs.map(([char, zhuyin, wordId, fromWordStd, noSandhi]) => ({
		char, zhuyin, wordId,
		fromWordStd: fromWordStd ?? false,
		noSandhi: noSandhi ?? false,
	}));
}

function run(pairs, opts) {
	return applySandhi(syl(pairs), opts).map((s) => s.zhuyin);
}

function runW(pairs, opts) {
	return applySandhi(sylW(pairs), opts).map((s) => s.zhuyin);
}

describe("一變調（規則 A）", () => {
	it("一 + 四聲 → 二聲（一定）", () => {
		expect(run([["一", "ㄧ"], ["定", "ㄉㄧㄥˋ"]])).toEqual(["ㄧˊ", "ㄉㄧㄥˋ"]);
	});
	it("一 + 一/二/三聲 → 四聲（一天、一年、一起）", () => {
		expect(run([["一", "ㄧ"], ["天", "ㄊㄧㄢ"]])).toEqual(["ㄧˋ", "ㄊㄧㄢ"]);
		expect(run([["一", "ㄧ"], ["年", "ㄋㄧㄢˊ"]])).toEqual(["ㄧˋ", "ㄋㄧㄢˊ"]);
		expect(run([["一", "ㄧ"], ["起", "ㄑㄧˇ"]])).toEqual(["ㄧˋ", "ㄑㄧˇ"]);
	});
	it("詞尾的「一」維持本調", () => {
		expect(run([["第", "ㄉㄧˋ"], ["一", "ㄧ"]])).toEqual(["ㄉㄧˋ", "ㄧ"]);
	});
});

describe("不變調（規則 B）", () => {
	it("不 + 四聲 → 二聲（不對）", () => {
		expect(run([["不", "ㄅㄨˋ"], ["對", "ㄉㄨㄟˋ"]])).toEqual(["ㄅㄨˊ", "ㄉㄨㄟˋ"]);
	});
	it("不 + 非四聲 → 維持四聲（不行、不來）", () => {
		expect(run([["不", "ㄅㄨˋ"], ["行", "ㄒㄧㄥˊ"]])).toEqual(["ㄅㄨˋ", "ㄒㄧㄥˊ"]);
		expect(run([["不", "ㄅㄨˋ"], ["來", "ㄌㄞˊ"]])).toEqual(["ㄅㄨˋ", "ㄌㄞˊ"]);
	});
});

describe("三聲連讀（規則 C）", () => {
	it("兩個三聲：前字變二聲（你好、很好）", () => {
		expect(run([["你", "ㄋㄧˇ"], ["好", "ㄏㄠˇ"]])).toEqual(["ㄋㄧˊ", "ㄏㄠˇ"]);
		expect(run([["很", "ㄏㄣˇ"], ["好", "ㄏㄠˇ"]])).toEqual(["ㄏㄣˊ", "ㄏㄠˇ"]);
	});

	it("三個三聲（詞內變調域整詞）：前兩字變二、末字三聲（展覽館、總統府）", () => {
		// 展覽館：三三三 → 二二三（同一 wordId）
		expect(runW([
			["展", "ㄓㄢˇ", 1],
			["覽", "ㄌㄢˇ", 1],
			["館", "ㄍㄨㄢˇ", 1],
		])).toEqual(["ㄓㄢˊ", "ㄌㄢˊ", "ㄍㄨㄢˇ"]);
		// 總統府：三三三 → 二二三
		expect(runW([
			["總", "ㄗㄨㄥˇ", 1],
			["統", "ㄊㄨㄥˇ", 1],
			["府", "ㄈㄨˇ", 1],
		])).toEqual(["ㄗㄨㄥˊ", "ㄊㄨㄥˊ", "ㄈㄨˇ"]);
	});

	it("我很好（[我]|[很好]）：跨詞邊界，我自成一詞、不與很好連動 → 我維持三聲", () => {
		expect(runW([
			["我", "ㄨㄛˇ", 1],
			["很", "ㄏㄣˇ", 2],
			["好", "ㄏㄠˇ", 2],
		])).toEqual(["ㄨㄛˇ", "ㄏㄣˊ", "ㄏㄠˇ"]);
	});

	it("fromWordStd 音節仍參與反掃（詞表 std 多為本調，不該『定案』）", () => {
		// 「就得」std=[ㄐㄧㄡˋ, ㄉㄟˇ] 是本調、fromWordStd=true；右鄰「走」三聲
		// → 「得」應變二聲（不因 fromWordStd 而被保護）
		expect(runW([
			["就", "ㄐㄧㄡˋ", 1, true],
			["得", "ㄉㄟˇ", 1, true],
			["走", "ㄗㄡˇ", 2, false],
		])).toEqual(["ㄐㄧㄡˋ", "ㄉㄟˊ", "ㄗㄡˇ"]);
	});

	it("noSandhi 旗標：詞表明文宣告『實際音、不變調』（喔喲 ㄛˇㄧㄡˇ）", () => {
		// [char, zhuyin, wordId, fromWordStd, noSandhi]
		// 兩個三聲應原樣保留、不套反掃
		expect(runW([
			["喔", "ㄛˇ", 1, true, true],
			["喲", "ㄧㄡˇ", 1, true, true],
		])).toEqual(["ㄛˇ", "ㄧㄡˇ"]);
	});

	it("跨詞邊界相鄰兩三聲仍會變（你好 [你]|[好]）：反掃機制涵蓋跨詞", () => {
		expect(runW([
			["你", "ㄋㄧˇ", 1],
			["好", "ㄏㄠˇ", 2],
		])).toEqual(["ㄋㄧˊ", "ㄏㄠˇ"]);
	});

	it("跨詞 3333 → 2323（[AB]|[CD] 反掃在跨詞處自然斷裂）", () => {
		// 反掃流程：D不變→C看D三變二→B看C(已變二)不變→A看B三變二
		// → A=二 B=三 C=二 D=三 → 二三二三
		// 跨詞點處因右鄰已變二而中斷鏈，這正是反掃的精妙
		expect(runW([
			["甲", "ㄐㄧㄚˇ", 1],
			["乙", "ㄧˇ", 1],
			["丙", "ㄅㄧㄥˇ", 2],
			["丁", "ㄉㄧㄥˇ", 2],
		])).toEqual(["ㄐㄧㄚˊ", "ㄧˇ", "ㄅㄧㄥˊ", "ㄉㄧㄥˇ"]);
	});

	it("無 wordId（fallback 反掃）：兩字三聲仍正確，三字會錯（已知限制）", () => {
		expect(run([["你", "ㄋㄧˇ"], ["好", "ㄏㄠˇ"]])).toEqual(["ㄋㄧˊ", "ㄏㄠˇ"]);
		// 三字三聲反掃會得三二三（首字未變）—— 這正是 fallback 的已知限制
		expect(run([["展", "ㄓㄢˇ"], ["覽", "ㄌㄢˇ"], ["館", "ㄍㄨㄢˇ"]]))
			.toEqual(["ㄓㄢˇ", "ㄌㄢˊ", "ㄍㄨㄢˇ"]);
	});

	it("skipThirdTone 旗標可關閉三聲連讀（resolver.js 用法）", () => {
		expect(run([["你", "ㄋㄧˇ"], ["好", "ㄏㄠˇ"]], { skipThirdTone: true }))
			.toEqual(["ㄋㄧˇ", "ㄏㄠˇ"]);
	});
});

describe("變調的相互關係", () => {
	it("「一起」走一變調，不被三聲連讀影響（起ㄑㄧˇ三聲讓一變四聲，最後串為 ㄧˋㄑㄧˇ）", () => {
		expect(run([["一", "ㄧ"], ["起", "ㄑㄧˇ"]])).toEqual(["ㄧˋ", "ㄑㄧˇ"]);
	});
	it("「不好」走不變調？好是三聲不是四聲 → 不維持四聲；好不變", () => {
		expect(run([["不", "ㄅㄨˋ"], ["好", "ㄏㄠˇ"]])).toEqual(["ㄅㄨˋ", "ㄏㄠˇ"]);
	});
});
