// 變調引擎：依 RULES.md 實作規則性變調（一、不、三聲連讀）。
// 此模組為語言無關規則的 JavaScript 參考實作，同時供抽取腳本判斷
// 「某詞讀音能否由字本調 + 規則推算」。

// 聲調符號（置於注音字串末尾；一聲無符號）
export const TONE = {
	FIRST: "",
	SECOND: "ˊ",
	THIRD: "ˇ",
	FOURTH: "ˋ",
	NEUTRAL: "˙",
};

const ALL_TONE_MARKS = new Set(["ˊ", "ˇ", "ˋ", "˙"]);

// 數字符號集合：用於偵測「數字串」（逐字唸法，如電話號碼/門牌/樓名）情境，
// 數字串中的「一」保持本調，不套用規則 A（見 RULES.md 規則 A「單念、序數、
// 詞尾、數字串」例外）。例：一〇一（大樓）、二一〇、一一九（純數字唸法）。
// 注意：不含「十百千萬億」等位值單位字——「一千」「一百」是有效數值組合詞
// （1000、100），「一」須正常變調，不屬於逐字唸法（跟「一〇一」不同）。
const DIGIT_CHARS = new Set([
	"〇", "一", "二", "三", "四", "五", "六", "七", "八", "九", "零",
]);

/** 取得注音字串的聲調符號（無號的一聲回傳 ""） */
export function toneOf(zhuyin) {
	if (!zhuyin) return "";
	const last = zhuyin[zhuyin.length - 1];
	return ALL_TONE_MARKS.has(last) ? last : "";
}

/** 取得注音去掉聲調的音節本體 */
export function baseOf(zhuyin) {
	return toneOf(zhuyin) ? zhuyin.slice(0, -1) : zhuyin;
}

/** 以指定聲調符號重組注音 */
export function withTone(zhuyin, toneMark) {
	return baseOf(zhuyin) + toneMark;
}

const isFirst = (z) => toneOf(z) === TONE.FIRST;
const isSecond = (z) => toneOf(z) === TONE.SECOND;
const isThird = (z) => toneOf(z) === TONE.THIRD;
const isFourth = (z) => toneOf(z) === TONE.FOURTH;

/**
 * 對一串音節套用規則性變調。
 *
 * @param {Array<{char:string, zhuyin:string}>} syllables
 *        每個元素的 zhuyin 為「本調」注音字串。
 * @returns {Array} 同結構陣列，zhuyin 已套用變調（不改動傳入陣列）。
 */
export function applySandhi(syllables, { skipThirdTone = false } = {}) {
	// 複製一份，避免改動呼叫端資料
	const s = syllables.map((x) => ({ ...x }));
	applyYiSandhi(s);
	applyBuSandhi(s);
	if (!skipThirdTone) applyThirdToneSandhi(s);
	return s;
}

/** 規則 A：「一」後接四聲變二聲，後接其他聲調變四聲（序數/單念維持一聲由呼叫端另行標示） */
function applyYiSandhi(s) {
	for (let i = 0; i < s.length; i++) {
		if (s[i].char !== "一") continue;
		const next = s[i + 1];
		if (!next) continue; // 詞尾/單念，維持本調
		// 序數語境：「第+一」結構（第一名、第一班、第一次、第一個…），「一」保留本調
		const prev = s[i - 1];
		if (prev && prev.char === "第") continue;
		// 數字串語境：下一字為數字符號（電話號碼/門牌/樓名等逐字唸法，如「一〇一」
		// 「一一九」「三〇一」），「一」保留本調，不套用規則 A。
		// 「十一月」不受影響：「一」下一字是「月」，不在數字符號集合中。
		if (DIGIT_CHARS.has(next.char)) continue;
		if (isFourth(next.zhuyin)) {
			s[i].zhuyin = withTone(s[i].zhuyin, TONE.SECOND);
		} else if (
			isFirst(next.zhuyin) || isSecond(next.zhuyin) || isThird(next.zhuyin)
		) {
			s[i].zhuyin = withTone(s[i].zhuyin, TONE.FOURTH);
		}
	}
}

/** 規則 B：「不」後接四聲變二聲，否則維持四聲 */
function applyBuSandhi(s) {
	for (let i = 0; i < s.length; i++) {
		if (s[i].char !== "不") continue;
		const next = s[i + 1];
		if (next && isFourth(next.zhuyin)) {
			s[i].zhuyin = withTone(s[i].zhuyin, TONE.SECOND);
		}
	}
}

/**
 * 規則 C：三聲連讀變調。詳細見 RULES.md「規則 C」。
 *
 * 行為（兩階段）：
 *   1. 同 wordId 內連續 ≥ 3 個三聲：前 N-1 字全變二、末字維持三。
 *      例「展覽館」三三三 → 二二三；「潛水艇」同此。
 *      （這是「整詞變調域涵蓋整詞」的特例，光靠反掃無法處理——反掃會得到 三二三。）
 *   2. 全串右→左反掃（不分詞邊界）：每個三聲字若右鄰的「最終值」為三聲，則變二聲。
 *      例「你好」33 → 23、「我｜很好」3|33 → 反掃後 三二三（[很好] 內處理完後「我」
 *      看「很」的最終值=二，故不變）、「3333」→ 2323（鏈式效果）。
 *   fromWordStd 的音節兩階段都照樣參與（詞表 std 多為本調）；只有 noSandhi（詞條 sandhi: false）才跳過。
 *
 * 若呼叫端沒有提供 wordId（傳入 syllable 缺 wordId 欄），跳過階段 1、只跑階段 2
 * （等價於早期實作；對單字輸入仍可工作，但無法處理「展覽館」這類詞內 ≥ 3 連續三聲）。
 */
function applyThirdToneSandhi(s) {
	const hasWordId = s.some((x) => x.wordId != null);

	// 階段 1：同 wordId 內連續 ≥ 3 個三聲 → 前 N-1 變二、末字維持。
	// 必須先做（在反掃之前），否則反掃會把這種詞算錯成 三二三。
	if (hasWordId) {
		let i = 0;
		while (i < s.length) {
			if (s[i].noSandhi || !isThird(s[i].zhuyin)) { i++; continue; }
			let j = i;
			while (
				j + 1 < s.length &&
				s[j + 1].wordId === s[i].wordId &&
				!s[j + 1].noSandhi &&
				isThird(s[j + 1].zhuyin)
			) j++;
			if (j - i >= 2) {
				// 連續 ≥ 3 個三聲（i..j 含 ≥ 3 個元素）→ 前 N-1 全變二
				for (let k = i; k < j; k++) s[k].zhuyin = withTone(s[k].zhuyin, TONE.SECOND);
			}
			i = j + 1;
		}
	}

	// 階段 2：全串右→左反掃，補處理「3+3」這種一般情形。
	// 注意：fromWordStd 仍參與——詞表 std 多數是本調（變調靠規則拼出），不該「定案」。
	// noSandhi 旗標的音節（如「喔喲」這類特例）才真正跳過。
	//
	// 詞內擴散原則：當 s[i] 因右鄰三聲而變二，且 s[i] 不是該詞的詞首
	// （s[i-1] 與 s[i] 同 wordId），則同詞前一字也視為「右鄰是三聲」繼續往前變，
	// 直到擴散到詞首為止。語意上：「同一詞範圍內會連續變，而非交錯變」。
	// 例「展覽舉辦」3333 → 辦不變、舉看辦不變、覽看舉變ˊ、展與覽同詞 → 展也變ˊ
	//    → 結果 2234（而非交錯的 3234）。
	for (let i = s.length - 2; i >= 0; i--) {
		if (s[i].noSandhi) continue;
		if (isThird(s[i].zhuyin) && isThird(s[i + 1].zhuyin)) {
			s[i].zhuyin = withTone(s[i].zhuyin, TONE.SECOND);
			// 詞內擴散：往左把同詞且為三聲的字一併變二。
			let k = i - 1;
			while (
				k >= 0 &&
				!s[k].noSandhi &&
				s[k].wordId != null &&
				s[k].wordId === s[i].wordId &&
				isThird(s[k].zhuyin)
			) {
				s[k].zhuyin = withTone(s[k].zhuyin, TONE.SECOND);
				k--;
			}
			i = k + 1; // 外層 for 的 i-- 會繼續往左
		}
	}
}
