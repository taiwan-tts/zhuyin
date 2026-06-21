// 解析國家教育研究院《一字多音審訂表常用語音調查報告（2024）》PDF 文字版,
// 抽出表 4-1 ~ 4-24 (附錄字詞語音調查結果) 為結構化 JSON 中間檔。
//
// 來源：source/cache/yiziduo-survey-2024.raw.txt
//   （由 `pdftotext -enc UTF-8 -raw source/cache/yiziduo-survey-2024.pdf` 產生）
// 輸出：build/folk3-source.json
//
// 每個表的列結構（在 -raw 輸出中）約為：
//   [序號] [字]              ← 字首詞時有,後續同字省略
//   [詞語例]                 ← 可能跨多行(如「（詞彙音）」「【釋義】」)
//   [讀音(可含空格)] [筆數]
//   [總筆數]
//   [百分比]
//   [讀音 筆數 百分比 V/O V/O]  ← 第二讀音(共用總筆數時不再印)
//   [讀音 筆數 百分比]        ← 第三讀音
//   ...
//
// 並非每筆都完整對齊,我們用「啟發式」逐行掃描:遇到「序號 字」啟新字、
// 遇到「序號 字 詞語例」或單獨詞語例啟新詞、遇到含注音的行歸入當前讀音。
//
// 詞例的所有讀音收齊後,按占比降序排;最高占比讀音 = 「實際主流讀音」。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "source", "cache", "yiziduo-survey-2024.raw.txt");
const OUT = join(ROOT, "build", "folk3-source.json");

// 兩種表:內文表「◼ 表 4-N」,以及附錄「附錄❶」~「附錄❻」
// 注意:目錄頁有「附錄❶ 2021 年語料...」的條目(同行有後續文字),那不算表頭。
// 真正表頭是「附錄❶」單獨成行(後面有換行)。
const TABLE_START = /^(?:◼ 表 (4-\d+) |附錄([❶❷❸❹❺❻])\s*$)/;
// 每個表的結束標記:下一個「◼ 表」、下一個「附錄」(任何形式)、或「第五章」「參考文獻」這類章節邊界。
const TABLE_END = /^(?:◼ 表 |附錄[❶❷❸❹❺❻]|第五章 |參考文獻)/;

// 表 4-N 的「俗讀」相關性(用於分類):
// "diverge"  = 實際 ≠ 審定(直接俗讀候選)
// "agree"    = 實際 = 審定(背景對照)
// "ambiguous"= 主流次流接近、有爭議
// "single"   = 只有一個讀音
const TABLE_RELEVANCE = {
	"4-1": "agree",      // 100+筆、最高=1999
	"4-2": "diverge",    // 100+筆、最高≠1999 ← 重點
	"4-3": "ambiguous",  // 100+筆、主流次流差<誤差
	"4-4": "single",     // 100+筆、僅一種讀音、且≠1999 ← 重點
	"4-5": "agree",      // 50-99筆、最高=1999
	"4-6": "diverge",    // 50-99筆、最高≠1999 ← 重點
	"4-7": "ambiguous",  // 50-99筆、差<誤差
	"4-8": "single",     // 50-99筆、僅一種、≠1999 ← 重點
	"4-9": "agree",      // 30-49筆
	"4-10": "diverge",
	"4-11": "ambiguous",
	"4-12": "single",
	"4-13": "agree",     // 15-29筆
	"4-14": "diverge",
	"4-15": "ambiguous",
	"4-16": "single",
	"4-17": "agree",     // 6-14筆
	"4-18": "diverge",
	"4-19": "ambiguous",
	"4-20": "single",
	"4-21": "agree",     // 0-5筆
	"4-22": "diverge",
	"4-23": "ambiguous",
	"4-24": "single",
};

// 正規化注音:「丨」→「ㄧ」、「一」(U+4E00,夾在注音內時) → 「ㄧ」、輕聲符號前置 → 後置
function normalizeZhuyin(z) {
	if (!z) return z;
	let s = z.replace(/丨/g, "ㄧ").replace(/一/g, "ㄧ");
	// 把每個音節 ˙X → X˙(逐音節處理)
	s = s.split(" ").map((syll) => {
		if (syll.startsWith("˙")) return syll.slice(1) + "˙";
		return syll;
	}).join(" ");
	return s;
}

// 注音正則(含 PDF 內常見誤植「一」「丨」當 ㄧ)
// 用 [ㄅ-ㄩ] 表 ㄅ-ㄩ、[一] 表「一」、丨 = U+4E28
const ZHUYIN_CHARS = "ㄅ-ㄩˇˊˋ˙一丨";

// 判斷一段是否「合法的注音字串」:必須含至少一個注音字母(ㄅ-ㄩ)或注音「ㄧ」(含誤植「一/丨」)
function looksLikeZhuyin(s) {
	// 「一/丨」誤植成 ㄧ:單獨「一」或「丨」+ 聲調符號也算注音(例:「一ˋ」=「ㄧˋ」)
	return /[ㄅ-ㄩ]/.test(s) || /[一丨][ˇˊˋ˙]/.test(s);
}

// 嘗試判斷一行是否「注音 + 數字...」格式
function parseZhuyinRow(line) {
	// 例:「ㄓㄚˋ 97」或「ㄓㄚˊ 4 3.96 V O」或「ㄍㄨˇ ㄊㄡˊ 93」(多字注音)
	// 注音可含空格(多字注音);後續是空格分隔的數字 + 可選 V/O 標記
	const re = new RegExp(`^([${ZHUYIN_CHARS} ]+?)\\s+(\\d+(?:\\.\\d+)?(?:\\s+[\\d.VO]+)*)$`);
	const m = line.match(re);
	if (!m) return null;
	if (!looksLikeZhuyin(m[1])) return null;
	const zhuyin = normalizeZhuyin(m[1].trim());
	const rest = m[2].split(/\s+/);
	return { zhuyin, fields: rest };
}

// 判斷一行是否「純注音(無數字)」── PDF 把多字詞讀音拆成多行時會出現
// 例:多字詞「骨頭」讀音「ㄍㄨˇ ㄊㄡˊ」可能被拆成「ㄍㄨˇ」+「ㄊㄡˊ 93」兩行
function isLonelyZhuyin(line) {
	const re = new RegExp(`^[${ZHUYIN_CHARS} ]+$`);
	if (!re.test(line)) return false;
	if (!looksLikeZhuyin(line)) return false;
	return true;
}

// 附錄分類:每個附錄涵蓋的「2021 語料筆數段」。語意上跟表 4-* 不同 —
// 附錄是「該筆數段所有詞例」、表 4-* 是「該筆數段的特定子集(同/異/曖昧/單)」。
// 兩者重疊,但附錄資訊更完整。
const APPENDIX_RANGE = {
	"❶": "100+",
	"❷": "50-99",
	"❸": "30-49",
	"❹": "15-29",
	"❺": "6-14",
	"❻": "0-5",
};

// 主解析:逐表掃描
function parseTable(lines, startIdx) {
	const header = lines[startIdx];
	const tm = header.match(TABLE_START);
	if (!tm) return null;
	const tableId = tm[1] ?? `附錄${tm[2]}`;
	const isAppendix = !!tm[2];
	const myAppendixSymbol = tm[2]; // ❶ ~ ❻
	const title = header.slice(2).trim();
	const relevance = isAppendix
		? `appendix-${APPENDIX_RANGE[tm[2]]}`
		: (TABLE_RELEVANCE[tableId] ?? "other");

	const entries = []; // { char, word, readings: [{zhuyin, count, percent, marks}], totalCount }
	let currentChar = null;
	let currentWord = null;
	let currentReadings = [];
	let currentTotal = null;
	// 「詞語例」可能跨行(如「酌量」「【斟酌數量（非辭典釋義）】」),
	// 我們用 pending 收集,直到遇到第一個 BOPOMOFO 行為止
	let pendingWordLines = [];
	// 多字注音可能被 PDF 拆成多行,例:「骨頭」讀音「ㄍㄨˇ ㄊㄡˊ」分成「ㄍㄨˇ」+「ㄊㄡˊ 93」
	// 用 zhuyinPrefix 暫存前綴注音、等下一個 parseZhuyinRow 帶 count 時合併
	let zhuyinPrefix = "";
	// 跨頁時頁眉後第一個整數行是頁碼(任意值,可能 100+),要跳過避免被當 totalCount。
	let expectPageNumber = false;
	// 跨頁損毀偵測:當「序號 注音…」開頭出現(本該是「序號 字 詞」),表示字首在跨頁中跑掉,
	// 該序號整段資料已無法重建,進入 corrupted 模式丟棄、直到下次合法字頭才恢復。
	let corrupted = false;

	const flushWord = () => {
		if (!currentChar || !currentWord || currentReadings.length === 0) {
			pendingWordLines = [];
			currentWord = null;
			currentReadings = [];
			currentTotal = null;
			zhuyinPrefix = "";
			return;
		}
		// 計算每個讀音的「該讀音佔比」
		// 若 totalCount 沒抓到,用所有 count 加總
		const sumCount = currentReadings.reduce((s, r) => s + (r.count ?? 0), 0);
		const total = currentTotal ?? sumCount;
		const readings = currentReadings.map((r) => ({
			zhuyin: r.zhuyin,
			count: r.count,
			percent: r.percent ?? (total > 0 ? Math.round((r.count / total) * 10000) / 100 : null),
			marks: r.marks,
		}));
		// 按 percent 降序為主、count 為輔(percent 直接反映主流比例;count 並列時靠 percent 區分)
		readings.sort((a, b) => {
			const dp = (b.percent ?? 0) - (a.percent ?? 0);
			if (dp !== 0) return dp;
			return (b.count ?? 0) - (a.count ?? 0);
		});
		entries.push({
			char: currentChar,
			word: currentWord,
			totalCount: total,
			readings,
		});
		pendingWordLines = [];
		currentWord = null;
		currentReadings = [];
		currentTotal = null;
		zhuyinPrefix = "";
	};

	for (let i = startIdx + 1; i < lines.length; i++) {
		const line = lines[i].trim();
		if (!line) continue;
		// 邊界:
		// (a) 在內文表中:遇到「◼ 表」或「附錄X」就停
		// (b) 在附錄中:只在遇到「下一個不同的附錄」「◼ 表」「第五章」「參考文獻」停;
		//      頁眉重覆出現的「附錄❶」(同符號) 不算邊界
		if (TABLE_END.test(line)) {
			if (isAppendix) {
				// 抽出當前邊界字串裡可能的附錄符號
				const am = line.match(/附錄([❶❷❸❹❺❻])/);
				if (am && am[1] === myAppendixSymbol) {
					// 跨頁重覆的同號頁眉,不停;但要把表頭區跳掉(序、號、國、字、欄位名...)
					continue;
				}
			}
			break;
		}
		// 跳過表頭、頁眉、頁尾、註腳。
		// 表頭關鍵字集合:這些字若整行只由它們組成就跳過(避免跨頁順序亂時遺漏)。
		// 注意:不可包含實際會出現於詞語例的字(避免誤殺真實詞)。
		// 已知白名單字(只在標頭/頁眉/欄位名出現):序、號、國、字、詞、語、例、調、查、讀、音、
		// 筆、數、總、百、分、比、值、誤、差、初、稿、語料、審訂音、何 2008
		const HEADER_CHARS = new Set([
			"序", "號", "國", "詞", "語", "例", "調", "查", "讀", "音",
			"筆", "數", "總", "百", "分", "比", "值", "誤", "差", "初",
			"稿", "料", "審", "訂", "何", "定", "的", "結", "果",
			"最", "高", "次", "合", "計", "增", "加", "之",
		]);
		const isHeaderOnly = (s) => {
			const chars = [...s];
			// 全是漢字(可能還含「2008」「2012」「1999」「2024」「2021」、ASCII 數字),允許,
			// 但每個漢字都必須在 HEADER_CHARS。
			let hanCount = 0;
			for (const ch of chars) {
				if (/[一-鿿]/.test(ch)) {
					hanCount++;
					if (!HEADER_CHARS.has(ch)) return false;
				} else if (/[\s\d\(\)（）]/.test(ch)) {
					// 允許
				} else {
					return false;
				}
			}
			// 至少 2 個漢字才算表頭;「N 結」「N 果」這類單漢字 + 數字格式
			// 應該由 charHeadMatch 優先匹配為字頭,不該被當表頭跳過。
			return hanCount >= 2;
		};
		// 跨頁附錄頁眉/介紹段落 → 之後緊接的整數行是頁碼,要跳過避免被當 totalCount
		if (/^20\d\d\s*年語料/.test(line) ||
			/^共\s*\d+\s*字/.test(line) ||
			/^料的調查結果/.test(line) ||
			/^增加語$/.test(line)
		) {
			expectPageNumber = true;
			continue;
		}
		// 頁眉之後的第一個整數行:當作頁碼跳過(任意值,常見 200+)
		if (expectPageNumber && /^\d+$/.test(line)) {
			expectPageNumber = false;
			continue;
		}
		// 其它非頁眉行不重置(因為頁眉之後緊接著還有「序/號/國/字」等表頭單字,
		// 它們被前面條件跳過、不消費 expectPageNumber)
		if (
			line.startsWith("《國語一字多音審訂表》") ||
			line.startsWith("第四章") ||
			line === "字" ||                  // 單字行常出現於跨頁表頭
			isHeaderOnly(line) ||
			line === "(初" || line === "稿)" ||
			// 頁碼(通常 2 位數,範圍 11-29 簡單篩):只在「完全沒進詞段時」生效,
			// 避免吃掉詞例的 totalCount(例「雞冠」total=26、「聽天由命」total=25)
			(/^\d+$/.test(line) && Number(line) < 30 && Number(line) > 10 && currentReadings.length === 0 && !currentWord && pendingWordLines.length === 0) ||
			// 單漢字行屬表頭關鍵字(序、號、國、詞、語、例、調、查、讀、音、筆、數…):
			// 跨頁時表頭欄位名常被拆成單字行,要全部跳過避免污染 pendingWordLines。
			// 真實字頭格式為「N 漢字」(連在一行)被 charHeadMatch 攔截,不會誤殺。
			(/^[一-鿿]$/.test(line) && HEADER_CHARS.has(line))
		) {
			continue;
		}

		// 「序號 字 [詞語例]」或「序號 字」開頭
		// 例: "1 炸"  /  "4 燥 肉燥"  /  "6 骨 骨頭"
		const charHeadMatch = line.match(/^(\d+)\s+([一-鿿])(?:\s+(.+))?$/);
		// 防護:目標字屬 HEADER_CHARS(語、料、序、號、字…)時,大概率是表頭斷字殘留
		// (例「2021 語料」被 pdftotext 拆成「202 / 1 語 / 料」,「1 語」誤判字頭),不當字頭。
		if (charHeadMatch && HEADER_CHARS.has(charHeadMatch[2])) {
			// 命中表頭字 → 跳過,讓後面的單漢字 skip 規則處理
			continue;
		}
		if (charHeadMatch) {
			flushWord();
			currentChar = charHeadMatch[2];
			if (charHeadMatch[3]) {
				// 同行附詞語例。少數情況讀音也黏同一行(例「49 脯 肉脯 ㄆㄨˇ 3」),
				// 截到第一個注音字之前當詞名,讀音段交給下一輪 zr 處理。
				const rest = charHeadMatch[3];
				const zhuyinIdx = rest.search(new RegExp(`[${ZHUYIN_CHARS.replace(/\s/g, "")}]`));
				if (zhuyinIdx > 0) {
					const wordPart = rest.slice(0, zhuyinIdx).trim();
					const zhuyinPart = rest.slice(zhuyinIdx).trim();
					pendingWordLines = wordPart ? [wordPart] : [];
					// 把讀音段塞回下一行處理:用一個 trick,直接在這裡 inline 解
					const zr = parseZhuyinRow(zhuyinPart);
					if (zr && wordPart) {
						currentWord = wordPart;
						pendingWordLines = [];
						const f = zr.fields;
						let count = null, total = null, percent = null;
						if (f.length === 1) count = Number(f[0]);
						else if (f.length >= 2) {
							count = Number(f[0]);
							if (f[1].includes(".")) percent = Number(f[1]);
							else if (Number(f[1]) >= 70 && Number(f[1]) <= 105) {
								total = Number(f[1]);
								if (f[2]?.includes(".")) percent = Number(f[2]);
							} else percent = Number(f[1]);
						}
						currentReadings.push({ zhuyin: zr.zhuyin, count, percent, marks: [] });
						if (total != null && currentTotal == null) currentTotal = total;
					}
				} else {
					pendingWordLines = [rest];
				}
			} else {
				pendingWordLines = [];
			}
			corrupted = false;
			continue;
		}

		// 跨頁損毀:「序號 注音…」開頭(本該是「序號 字 詞」)── 字首在跨頁中跑掉了。
		// 例:「43 ㄌㄡˋ 78 101 77.23」── 序號 43 字「露」的詞跑到後面去了,
		// 這筆無法重建,進 corrupted 丟棄直到下次合法字頭。
		const corruptedHeadMatch = line.match(/^(\d+)\s+[ㄅ-ㄩˋˊˇˋ˙一丨]/);
		if (corruptedHeadMatch) {
			flushWord();
			currentChar = null;
			pendingWordLines = [];
			corrupted = true;
			continue;
		}

		// corrupted 模式下,所有後續行丟棄,直到下個合法字頭才恢復
		if (corrupted) continue;

		// 跨頁時序號可能掉失,變成「字 詞語例」格式(沒序號)。
		// 例:「削 削弱」── 第一個漢字是字首、空格、後面是詞語例
		// 條件:單漢字 + 空格 + 漢字(可能含括弧/釋義),且該字非表頭字
		const noNumCharHead = line.match(/^([一-鿿])\s+([一-鿿].*)$/);
		if (noNumCharHead && !HEADER_CHARS.has(noNumCharHead[1]) && noNumCharHead[1] !== "字") {
			flushWord();
			currentChar = noNumCharHead[1];
			pendingWordLines = [noNumCharHead[2]];
			corrupted = false;
			continue;
		}

		// 跨頁時序號可能跟字分行(序號獨佔上一頁尾、字獨佔下一頁首)。
		// 若整行就是一個漢字(非表頭字、且 look-ahead 下一行為「序號+字+詞語例」變體
		// 或「詞語例」或「注音 數字」格式),才當字首啟動新詞。
		if (/^[一-鿿]$/.test(line) && !HEADER_CHARS.has(line) && line !== "字") {
			// pendingWordLines 仍有內容、currentReadings 為空 → 表示前面字頭剛設過詞名片段,
			// 還沒收到讀音;這個單字更可能是該詞名的拆字延續(例「72 和 我和 / 他」→「我和他」)。
			if (pendingWordLines.length > 0 && currentReadings.length === 0) {
				pendingWordLines.push(line);
				continue;
			}
			// look-back:若上一個有意義的非空行為「漢字行(2+ 字)」或「整詞延續的累積中」,
			// 這個單字更可能是 PDF 排版斷字的延續(例「流露/出」=「流露出」),不是字首。
			// 例外:若上一行為頁碼/章節標題/表頭字、這時 pendingWordLines 通常已空,可正常當字首。
			let isContinuation = false;
			for (let k = i - 1; k >= Math.max(0, i - 4); k--) {
				const ln = lines[k].trim();
				if (!ln) continue;
				if (TABLE_END.test(ln)) break;
				// 表頭/頁碼/「字」這類已被 skip 的行,繼續往前找
				if (isHeaderOnly(ln) || ln === "字" || ln === "(初" || ln === "稿)" ||
					ln.startsWith("第四章") || ln.startsWith("《國語一字多音審訂表》") ||
					(/^\d+$/.test(ln) && Number(ln) < 300)) continue;
				// 非空非表頭的上一行:漢字行(任長度)且不是注音 → 視為詞名延續
				if (/^[一-鿿]+$/.test(ln) && !parseZhuyinRow(ln) && !isLonelyZhuyin(ln)) {
					isContinuation = true;
				}
				break;
			}
			if (isContinuation && pendingWordLines.length > 0) {
				// 當作詞名第二行,塞進 pendingWordLines(會在下一個注音行被處理)
				pendingWordLines.push(line);
				continue;
			}
			// look-ahead 1~3 行,看是否像「字首後該出現的東西」
			let isCharHead = false;
			for (let k = i + 1; k < Math.min(lines.length, i + 4); k++) {
				const ln = lines[k].trim();
				if (!ln) continue;
				if (TABLE_END.test(ln)) break;
				// 注音行或多字漢字行(詞語例) → 是字首
				if (parseZhuyinRow(ln) || isLonelyZhuyin(ln) || /^[一-鿿]{2,}$/.test(ln)) {
					isCharHead = true;
					break;
				}
				// 數字 / V/O / 表頭字 → 繼續看
				if (/^\d+(\.\d+)?$/.test(ln) || /^[VO\s]+$/.test(ln)) continue;
				// 出現其它任意字符(括弧、註腳)→ 不是字首
				break;
			}
			if (isCharHead) {
				flushWord();
				currentChar = line;
				pendingWordLines = [];
				corrupted = false;
				continue;
			}
		}

		// 純數字/百分比行(可能是 4-28 這類多欄表的多個百分比、或一般表的單獨數字行)
		// 這些行不該被 fallback 當「詞語例延續」吞進 pendingWordLines。
		// 例:「98.45 78.90 45.3」「11.88 V 21.10 V 54.7」
		const isNumericOrMarkLine = /^[\d.VO\s一般專家:：]+$/.test(line);
		// 括號開頭行:跨頁殘留 / 註記(閩) / 詞義註等,常黏接讀音數據(例「(閩) 7 10 70.00 ...」),
		// 也不該被 fallback 當詞名延續。
		const isParenStartLine = /^[（(]/.test(line);
		// 「(閩)」或類似的單獨閩南音標籤行:若 zhuyinPrefix 有累積內容,
		// 表示前面 PDF 拆行的多字注音(例「ㄜˊ ㄚ / ㄗㄧㄢ / (閩)」)走到這裡完成一筆讀音 —
		// 把 zhuyinPrefix 當該筆 zhuyin 收尾、push 空 count/percent 的 reading 等後續行補。
		// 避免下個 zr 觸發時把所有筆的 lonely zhuyin 全黏成一串(蚵仔煎 bug)。
		// 兩種形式都接受:
		//   (a) 「(閩)」單獨行 → 收尾為 reading,後續行補 count/percent
		//   (b) 「(閩) 107 38.36 ...」 → 收尾為 reading,同行 fields 直接補 count/percent
		const minTagMatch = line.match(/^[（(](閩|台|粵)[)）](\s+(.+))?$/);
		if (minTagMatch && zhuyinPrefix) {
			// 第一筆時 currentWord 還沒從 pendingWordLines 設,先設好
			if (!currentWord && pendingWordLines.length > 0) {
				currentWord = pendingWordLines
					.join("")
					.replace(/[（(].*?[)）]/g, "")
					.replace(/[（(][^（()）]*$/, "")
					.replace(/^[^（()）]*[)）]/, "")
					.replace(/【.*?】/g, "")
					.replace(/【[^【】]*$/, "")
					.replace(/^[^【】]*】/, "")
					.trim();
				pendingWordLines = [];
			}
			if (currentWord) {
				let count = null, percent = null, total = null;
				if (minTagMatch[3]) {
					const f = minTagMatch[3].split(/\s+/).filter(Boolean);
					if (f.length >= 1) count = Number(f[0]);
					if (f.length >= 2) {
						if (f[1].includes(".")) percent = Number(f[1]);
						// 第二個欄位整數且 ≥ count → 是 total(常見「count total percent」格式,
						// 例「(閩) 7 10 70.00 ...」count=7 total=10 percent=70);
						// 否則當 percent。額外條件:後面要有小數 percent 才合理當 total
						else if (count != null && Number(f[1]) >= count && Number(f[1]) <= 300 && f[2]?.includes(".")) {
							total = Number(f[1]);
							percent = Number(f[2]);
						} else percent = Number(f[1]);
					}
				}
				currentReadings.push({
					zhuyin: zhuyinPrefix.trim(),
					count, percent, marks: [],
				});
				zhuyinPrefix = "";
				if (total != null && currentTotal == null) currentTotal = total;
				continue;
			}
		}
		// 含括號 + 注音字符的混合行(例「ㄚˋ(閩) 107」「ㄚ(閩) 89 38.36 31」):
		// 這是 PDF 把多字注音(含閩南音註)拆行後的殘留,parseZhuyinRow 不認,但也不該被
		// 當詞名延續吞掉。視為注音雜訊,直接跳過。
		const isZhuyinParenLine = /[（(]/.test(line) && new RegExp(`[${ZHUYIN_CHARS}]`).test(line);

		// 同字內換新詞例:遇到純中文行(非「（詞彙音）」「【釋義】」類註)、
		// 且上一筆已有 readings + total → flush 啟動新詞
		const isCJKOnly = /^[一-鿿]+$/.test(line);
		if (
			isCJKOnly && currentChar && currentReadings.length > 0 &&
			// 條件 (a) 已有 totalCount,或
			// 條件 (b) 最後一筆 reading 的 percent 已設(表示該筆完整,可視為詞段結束的訊號)
			(currentTotal != null || currentReadings[currentReadings.length - 1].percent != null)
		) {
			flushWord();
			pendingWordLines = [line];
			continue;
		}

		// 純注音、無數字單獨行 ── PDF 把多字詞讀音拆成多行的前綴
		// 例:「骨頭」讀音「ㄍㄨˇ ㄊㄡˊ」拆成「ㄍㄨˇ」+「ㄊㄡˊ 93」兩行
		if (isLonelyZhuyin(line)) {
			zhuyinPrefix = (zhuyinPrefix ? zhuyinPrefix + " " : "") + normalizeZhuyin(line);
			continue;
		}

		// 單獨「一」(U+4E00) 或「丨」(U+4E28):視為注音 ㄧ 的拆行誤植,加入 zhuyinPrefix。
		// 例:多字注音「ㄧ ㄐㄧㄣˇ」拆成「一」+「ㄐㄧㄣˇ」兩行。
		// 風險:若該行其實是真實漢字「一」(像「四海一家」的字),會被誤吃,但概率低。
		if (line === "一" || line === "丨") {
			zhuyinPrefix = (zhuyinPrefix ? zhuyinPrefix + " " : "") + "ㄧ";
			continue;
		}

		// 注音行?
		const zr = parseZhuyinRow(line);
		if (zr) {
			// 若 pendingWordLines 有內容、且還沒 set currentWord,則把它拼起來
			if (!currentWord && pendingWordLines.length > 0) {
				// 清除括號內的註記:先清成對的「（…）」與「(…)」,
				// 再清剩下的單邊括號殘體(跨行時可能只剩「（XX」或「YY）」)
				currentWord = pendingWordLines
					.join("")
					.replace(/[（(].*?[)）]/g, "")
					.replace(/[（(][^（()）]*$/, "")     // 結尾的左括號開頭、沒右括號(跨行斷)
					.replace(/^[^（()）]*[)）]/, "")     // 開頭的右括號(跨行前段)
					.replace(/【.*?】/g, "")
					.replace(/【[^【】]*$/, "")
					.replace(/^[^【】]*】/, "")
					.trim();
				pendingWordLines = [];
			}
			// 若有暫存的注音前綴(PDF 拆行),合併到本行讀音前。
			// 例外:若 currentTotal 已設、且 readings 為空,代表前面的 lonely zhuyin
			// 是「第一筆獨立讀音」(像 4-28 表「ㄊㄧㄥ / 25 / 60.00 ... / ㄊㄧㄥˋ ...」),
			// 不該黏進下一筆 zr。先 push 成獨立 reading。
			if (zhuyinPrefix) {
				if (currentTotal != null && currentReadings.length === 0) {
					currentReadings.push({
						zhuyin: zhuyinPrefix.trim(),
						count: null, percent: null, marks: [],
					});
					zhuyinPrefix = "";
				} else {
					zr.zhuyin = zhuyinPrefix + " " + zr.zhuyin;
					zhuyinPrefix = "";
				}
			}
			// 解 fields
			// 兩種可能:
			//   [count]                    ← 後續會有 totalCount/percent 獨立行
			//   [count percent ...]         ← 同行有 percent
			//   [count totalCount percent ...]  ← 全部同行
			const f = zr.fields;
			let count = null, total = null, percent = null, marks = [];
			if (f.length === 1) {
				count = Number(f[0]);
			} else if (f.length >= 2) {
				count = Number(f[0]);
				// 第二個可能是 percent(小數)或 totalCount(整數,但有時 totalCount 也是 100 取整)
				if (f[1].includes(".")) {
					percent = Number(f[1]);
				} else if (Number(f[1]) >= 70 && Number(f[1]) <= 105) {
					// 像總筆數
					total = Number(f[1]);
					if (f[2] && f[2].includes(".")) percent = Number(f[2]);
				} else {
					percent = Number(f[1]);
				}
				// 剩下的是 V/O 標記
				for (let k = 2; k < f.length; k++) {
					if (/^[VO]$/.test(f[k])) marks.push(f[k]);
				}
			}
			currentReadings.push({ zhuyin: zr.zhuyin, count, percent, marks });
			// 若同行有 totalCount,記下
			if (total != null && currentTotal == null) currentTotal = total;
			continue;
		}

		// 數字單獨行
		if (/^\d+$/.test(line)) {
			const n = Number(line);
			// 啟發式判別「總筆數」vs「筆數」:
			//   - 若 currentTotal 還沒設且 currentReadings 為空、且 n 看起來像合理總筆數
			//     (1-300 範圍、且非單純頁碼)→ 當 total
			//   - 若已有 readings 且最後讀音沒 count → 補 count
			if (n >= 0 && n <= 300 && currentTotal == null && currentReadings.length === 0) {
				currentTotal = n;
				continue;
			}
			if (currentReadings.length > 0 && currentReadings[currentReadings.length - 1].count == null) {
				currentReadings[currentReadings.length - 1].count = n;
				continue;
			}
			// 沒 readings 還沒 total:可能是補上的 total(0-300 範圍,0 也是合法值,
			// 例附錄❻ 表 0-5 區段的「尊王攘夷」全 0 數據)
			if (n >= 0 && n <= 300 && currentTotal == null) {
				currentTotal = n;
				continue;
			}
			continue;
		}

		// 小數行(百分比)
		if (/^\d+\.\d+$/.test(line)) {
			const p = Number(line);
			if (currentReadings.length > 0 && currentReadings[currentReadings.length - 1].percent == null) {
				currentReadings[currentReadings.length - 1].percent = p;
			}
			continue;
		}

		// 多數字混合行:「count percent 誤差數」格式(例「20 25.32 10」),
		// 補進 last reading 的 count/percent(常見於閩南音多筆讀音的 PDF 拆行格式)
		const numMix = line.match(/^(\d+)\s+(\d+\.\d+)\s+(\d+)(?:\s+[VO\s]+)?$/);
		if (numMix && currentReadings.length > 0) {
			const last = currentReadings[currentReadings.length - 1];
			if (last.count == null) last.count = Number(numMix[1]);
			if (last.percent == null) last.percent = Number(numMix[2]);
			continue;
		}

		// V/O 行(獨立)
		if (/^[VO\s]+$/.test(line)) {
			const marks = line.split(/\s+/).filter((x) => /^[VO]$/.test(x));
			if (currentReadings.length > 0) {
				currentReadings[currentReadings.length - 1].marks = marks;
			}
			continue;
		}

		// 其它中文行:可能是「詞語例的後續行」(跨行)或註腳
		// 啟發式:若還沒有 currentReadings,當作詞語例的延續
		// 例外:純數字/百分比/V/O/「一般:」「專家:」標籤(4-28 這類多欄表)不該被當詞語例
		if (currentReadings.length === 0 && !isNumericOrMarkLine && !isParenStartLine && !isZhuyinParenLine) {
			pendingWordLines.push(line);
			continue;
		}
		// 否則忽略(可能是註腳或標題)
	}

	flushWord();
	return { tableId, title, relevance, isAppendix, entries };
}

function main() {
	if (!existsSync(SRC)) {
		console.error(`找不到來源:${SRC}`);
		console.error("請先跑:pdftotext -enc UTF-8 -raw source/cache/yiziduo-survey-2024.pdf source/cache/yiziduo-survey-2024.raw.txt");
		process.exit(1);
	}
	const text = readFileSync(SRC, "utf8").replace(/\r/g, "");
	const lines = text.split("\n");
	const tables = [];
	for (let i = 0; i < lines.length; i++) {
		if (TABLE_START.test(lines[i])) {
			const t = parseTable(lines, i);
			if (!t) continue;
			// 表 4-25 ~ 4-36 結構與 4-1 ~ 4-24 不同(多欄比較、跨年研究對照),
			// 我們的單一解析器無法精確處理且會產生雜訊。原則上跳過。
			// 例外:表 4-28(教育部跨年比較 7 詞)含「比比皆是、衣錦還鄉」這 2 個
			// 附錄都沒收的詞,放行讓 parser 至少抽出「字、詞、主流讀音、總筆數」最低資訊;
			// 其它欄(2012、1999、1994 百分比)會被當雜訊讀進來,但分類用得到的只是主流讀音。
			const m = t.tableId.match(/^4-(\d+)$/);
			if (m) {
				const num = Number(m[1]);
				if (num >= 25 && num !== 28) continue;
			}
			tables.push(t);
		}
	}
	const buildDir = join(ROOT, "build");
	if (!existsSync(buildDir)) mkdirSync(buildDir, { recursive: true });
	const out = {
		_source: "國家教育研究院《一字多音審訂表常用語音調查報告（2024）》附錄字詞語音調查結果",
		_note: "由 scripts/parse-folk3-source.js 從 yiziduo-survey-2024.raw.txt 解析。relevance 分類:diverge=實際≠1999 (俗讀候選)、agree=實際=1999、ambiguous=主流次流接近、single=只一種讀音。",
		tables,
	};
	writeFileSync(OUT, JSON.stringify(out, null, "\t") + "\n", "utf8");
	console.log(`已輸出 ${OUT}`);
	console.log(`共 ${tables.length} 個表:`);
	for (const t of tables) {
		console.log(`  ${t.tableId} [${t.relevance}] ${t.entries.length} 詞例 ── ${t.title.slice(0, 40)}…`);
	}
}

main();
