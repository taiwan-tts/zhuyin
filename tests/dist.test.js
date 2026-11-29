// dist/ 打包版本的整合測試。
//
// 與 resolve.test.js 的差別：
//   - resolve.test.js 直接用 tests/support/resolver.js（測試用「最簡引擎模擬」，刻意關閉三聲連讀）
//   - 本檔用 dist/index.js（對外打包 API，含完整的兩階段三聲連讀變調與 folk 開關）
//
// 用途：驗證最終使用者拿到的 resolve() 行為正確，覆蓋 sandhi/folk 選項各組合。
//
// 跑前須先執行 `pnpm run build-dist` 確保 dist/index.js 是最新。

import { describe, it, expect } from "@rstest/core";
import { resolve } from "../dist/js/index.js";

describe("dist resolve(): 預設行為（sandhi=true, folk=true）", () => {
	it("展覽館：詞內 ≥ 3 連續三聲 → 二二三", () => {
		expect(resolve("展覽館")).toEqual(["ㄓㄢˊ", "ㄌㄢˊ", "ㄍㄨㄢˇ"]);
	});
	it("總統府：同樣 ≥ 3 連續三聲 → 二二三", () => {
		expect(resolve("總統府")).toEqual(["ㄗㄨㄥˊ", "ㄊㄨㄥˊ", "ㄈㄨˇ"]);
	});
	it("我很好：3|33 跨詞反掃 → 三二三", () => {
		expect(resolve("我很好")).toEqual(["ㄨㄛˇ", "ㄏㄣˊ", "ㄏㄠˇ"]);
	});
	it("你好：跨詞雙字三聲 → 23", () => {
		expect(resolve("你好")).toEqual(["ㄋㄧˊ", "ㄏㄠˇ"]);
	});
	it("一定 / 不對：一/不變調", () => {
		expect(resolve("一定")).toEqual(["ㄧˊ", "ㄉㄧㄥˋ"]);
		expect(resolve("不對")).toEqual(["ㄅㄨˊ", "ㄉㄨㄟˋ"]);
	});
	it("你就得走路過去：詞表 std 給的本調仍須參與反掃（fromWordStd 不再保護）", () => {
		// 「就得」std=ㄐㄧㄡˋㄉㄟˇ 是本調；右鄰「走」三聲 → 「得」應變二
		expect(resolve("你就得走路過去"))
			.toEqual(["ㄋㄧˇ", "ㄐㄧㄡˋ", "ㄉㄟˊ", "ㄗㄡˇ", "ㄌㄨˋ", "ㄍㄨㄛˋ", "ㄑㄩˋ"]);
	});
	it("跩什麼跩：「什麼」folk=ㄕㄜˇㄇㄜˊ → 序列 3 3 2 3 → 反掃首跩變二", () => {
		expect(resolve("跩什麼跩"))
			.toEqual(["ㄓㄨㄞˊ", "ㄕㄜˇ", "ㄇㄜˊ", "ㄓㄨㄞˇ"]);
	});
	it("喔喲：詞 entry sandhi:false → 兩個三聲不變調（打破連讀規則）", () => {
		expect(resolve("喔喲")).toEqual(["ㄛˇ", "ㄧㄡˇ"]);
	});
	it("髓：propagate folk ㄙㄨㄟˇ→ㄙㄨㄟˊ；「恨入心髓」excludeWords 鎖定保留三聲", () => {
		expect(resolve("骨髓")).toEqual(["ㄍㄨˇ", "ㄙㄨㄟˊ"]);
		expect(resolve("精髓")).toEqual(["ㄐㄧㄥ", "ㄙㄨㄟˊ"]);
		expect(resolve("恨入心髓")).toEqual(["ㄏㄣˋ", "ㄖㄨˋ", "ㄒㄧㄣ", "ㄙㄨㄟˇ"]);
	});
});

describe("dist resolve(): sandhi=false（只關三聲連讀；一/不仍套）", () => {
	it("展覽館 / 你好：三聲連讀關閉 → 維持本調", () => {
		expect(resolve("展覽館", { sandhi: false })).toEqual(["ㄓㄢˇ", "ㄌㄢˇ", "ㄍㄨㄢˇ"]);
		expect(resolve("你好", { sandhi: false })).toEqual(["ㄋㄧˇ", "ㄏㄠˇ"]);
	});
	it("一定 / 不對：一/不變調仍套（不受 sandhi 旗標影響）", () => {
		expect(resolve("一定", { sandhi: false })).toEqual(["ㄧˊ", "ㄉㄧㄥˋ"]);
		expect(resolve("不對", { sandhi: false })).toEqual(["ㄅㄨˊ", "ㄉㄨㄟˋ"]);
	});
});

describe("dist resolve(): folk 選項", () => {
	it("石頭 std vs folk：頭字級 folk ㄊㄡ˙→ㄊㄡˊ", () => {
		expect(resolve("石頭", { folk: false, sandhi: false })).toEqual(["ㄕˊ", "ㄊㄡ˙"]);
		expect(resolve("石頭", { folk: true, sandhi: false })).toEqual(["ㄕˊ", "ㄊㄡˊ"]);
	});
	it("蘿蔔 std vs folk：蔔字級 folk ㄅㄛ˙→ㄅㄛ", () => {
		expect(resolve("蘿蔔", { folk: false, sandhi: false })).toEqual(["ㄌㄨㄛˊ", "ㄅㄛ˙"]);
		expect(resolve("蘿蔔", { folk: true, sandhi: false })).toEqual(["ㄌㄨㄛˊ", "ㄅㄛ"]);
	});
	it("歌仔戲 folk：仔→ㄗㄞˇ（台語俗讀 propagate）", () => {
		expect(resolve("歌仔戲", { folk: true, sandhi: false }))
			.toEqual(["ㄍㄜ", "ㄗㄞˇ", "ㄒㄧˋ"]);
		expect(resolve("歌仔戲", { folk: false, sandhi: false }))
			.toEqual(["ㄍㄜ", "ㄗˇ", "ㄒㄧˋ"]);
	});
});

describe("dist resolve(): 「骨」propagate folk + 「頭」propagate folk", () => {
	it("骨頭 std 保留 moedict ㄍㄨˊ；folk 由「骨」「頭」雙 propagate 產生 ㄍㄨˇㄊㄡˊ", () => {
		// 設計原則：std 是教育部標準音、保留原樣不動；台灣俗讀差異標在 folk。
		expect(resolve("骨頭", { folk: false, sandhi: false })).toEqual(["ㄍㄨˊ", "ㄊㄡ˙"]);
		expect(resolve("骨頭", { folk: true, sandhi: false })).toEqual(["ㄍㄨˇ", "ㄊㄡˊ"]);
	});
	it("骨董：moedict 本就標 ㄍㄨˇ → {} 推算", () => {
		expect(resolve("骨董", { sandhi: false })).toEqual(["ㄍㄨˇ", "ㄉㄨㄥˇ"]);
	});
	it("骨碌：「骨」propagate folk ㄍㄨˊ→ㄍㄨˇ", () => {
		expect(resolve("骨碌", { folk: false, sandhi: false })).toEqual(["ㄍㄨˊ", "ㄌㄨ˙"]);
		expect(resolve("骨碌", { folk: true, sandhi: false })).toEqual(["ㄍㄨˇ", "ㄌㄨ˙"]);
	});
	it("骨灰：moedict 本就標 ㄍㄨˇ（{} 推算）", () => {
		expect(resolve("骨灰", { sandhi: false })).toEqual(["ㄍㄨˇ", "ㄏㄨㄟ"]);
	});
	it("狗骨頭：std 保留 ㄍㄨˊㄊㄡ˙；folk 由雙 propagate 共同產生", () => {
		expect(resolve("狗骨頭", { folk: false, sandhi: false }))
			.toEqual(["ㄍㄡˇ", "ㄍㄨˊ", "ㄊㄡ˙"]);
		expect(resolve("狗骨頭", { folk: true, sandhi: false }))
			.toEqual(["ㄍㄡˇ", "ㄍㄨˇ", "ㄊㄡˊ"]);
	});
});

describe("dist resolve(): 跨詞變調詞內擴散", () => {
	it("展覽舉辦：[展覽]+[舉辦] 兩 2 字詞並排 → 2234（同詞內鏈不該斷）", () => {
		// 反掃覽看舉變ˊ，展與覽同詞 → 展也擴散變ˊ；不該交錯成 3234
		expect(resolve("展覽舉辦")).toEqual(["ㄓㄢˊ", "ㄌㄢˊ", "ㄐㄩˇ", "ㄅㄢˋ"]);
	});
	it("旁邊種了一盆薄荷：含「種」動詞 ㄓㄨㄥˋ 與整句變調", () => {
		expect(resolve("旁邊種了一盆薄荷"))
			.toEqual(["ㄆㄤˊ", "ㄅㄧㄢ", "ㄓㄨㄥˋ", "ㄌㄜ˙", "ㄧˋ", "ㄆㄣˊ", "ㄅㄛˋ", "ㄏㄜˊ"]);
	});
});

describe("dist resolve(): 全段最長詞優先斷詞", () => {
	it("這條子午線：應切成「這|條|子午線」而非「這|條子|午|線」", () => {
		// 三字詞「子午線」比兩字詞「條子」更長，整段掃描優先；
		// 子午線本身全三聲、變調後「子午」變二
		expect(resolve("這條子午線"))
			.toEqual(["ㄓㄜˋ", "ㄊㄧㄠˊ", "ㄗˊ", "ㄨˇ", "ㄒㄧㄢˋ"]);
	});
});

describe("dist resolve(): 「種」primary 改為 ㄓㄨㄥˋ", () => {
	it("種樹/種菜/種菇/種薄荷：動詞用法字直拼", () => {
		expect(resolve("種樹", { sandhi: false })).toEqual(["ㄓㄨㄥˋ", "ㄕㄨˋ"]);
		expect(resolve("種菜", { sandhi: false })).toEqual(["ㄓㄨㄥˋ", "ㄘㄞˋ"]);
		expect(resolve("種菇", { sandhi: false })).toEqual(["ㄓㄨㄥˋ", "ㄍㄨ"]);
	});
	it("名詞 ㄓㄨㄥˇ：moedict 已收的詞 build 自動寫入 std", () => {
		expect(resolve("品種", { sandhi: false })).toEqual(["ㄆㄧㄣˊ", "ㄓㄨㄥˇ"]);
		expect(resolve("種類", { sandhi: false })).toEqual(["ㄓㄨㄥˇ", "ㄌㄟˋ"]);
	});
	it("量詞 ㄓㄨㄥˇ：manual-word-additions 補入「N+種」「指示+種」", () => {
		expect(resolve("這種", { sandhi: false })).toEqual(["ㄓㄜˋ", "ㄓㄨㄥˇ"]);
		expect(resolve("三種", { sandhi: false })).toEqual(["ㄙㄢ", "ㄓㄨㄥˇ"]);
		expect(resolve("五種", { sandhi: false })).toEqual(["ㄨˇ", "ㄓㄨㄥˇ"]);
	});
});

describe("dist resolve(): 其他近期改動", () => {
	it("還沒：「沒」primary 改 ㄇㄟˊ", () => {
		expect(resolve("還沒")).toEqual(["ㄏㄞˊ", "ㄇㄟˊ"]);
	});
	it("沉沒/全軍覆沒：ㄇㄛˋ 用法 build 自動寫入 std", () => {
		expect(resolve("沉沒")).toEqual(["ㄔㄣˊ", "ㄇㄛˋ"]);
		expect(resolve("全軍覆沒")).toEqual(["ㄑㄩㄢˊ", "ㄐㄩㄣ", "ㄈㄨˋ", "ㄇㄛˋ"]);
	});
	it("睡覺：moedict 雙讀音、字 primary 拼出剛好等於古義 → 顯式補入 std 鎖定主流", () => {
		expect(resolve("睡覺")).toEqual(["ㄕㄨㄟˋ", "ㄐㄧㄠˋ"]);
	});
	it("汆燙：「汆」primary 改 ㄘㄨㄢ", () => {
		expect(resolve("汆燙")).toEqual(["ㄘㄨㄢ", "ㄊㄤˋ"]);
	});
	it("哐：manual-char-additions 補入", () => {
		expect(resolve("哐")).toEqual(["ㄎㄨㄤ"]);
	});
	it("痙攣：「攣」char folk ㄌㄩㄢˊ→ㄌㄨㄢˊ", () => {
		expect(resolve("痙攣", { folk: false })).toEqual(["ㄐㄧㄥˋ", "ㄌㄩㄢˊ"]);
		expect(resolve("痙攣", { folk: true })).toEqual(["ㄐㄧㄥˋ", "ㄌㄨㄢˊ"]);
	});
	it("模樣：詞級 folk", () => {
		expect(resolve("模樣", { folk: false })).toEqual(["ㄇㄨˊ", "ㄧㄤˋ"]);
		expect(resolve("模樣", { folk: true })).toEqual(["ㄇㄛˊ", "ㄧㄤˋ"]);
	});
	it("鮟鱇：魚名俗讀", () => {
		expect(resolve("鮟鱇", { folk: false })).toEqual(["ㄢˋ", "ㄎㄤ"]);
		expect(resolve("鮟鱇", { folk: true })).toEqual(["ㄢ", "ㄎㄤ"]);
	});
});
