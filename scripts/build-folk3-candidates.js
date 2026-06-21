// 從 build/folk3-source.json (2024 調查報告解析結果) 產生第 3 類候選表
// review/folk3-candidates.json,供 review-server 審定。
//
// 與 cat1/cat2 不同點:
//   - 來源是「實際語音調查」、有量化證據(占比 + 樣本數)
//   - 一筆候選 = 一個字 + 該字所有相關報告詞例彙整 + 該字目前主檔/詞庫狀態
//   - 自動分類為 A/B/C/D:
//       A = propagate(字級):所有觀察詞例同方向、可推到該字全部
//       B = propagate + exclude:大多同方向、有少數反向(列入 excludeWords)
//       C = 詞級 word folk:詞例方向不一致、不適合字級
//       D = 跳過:字 primary 已對 / 已有 folk 涵蓋 / 樣本太少
//   - 人工最終決策(於審定 UI)
//
// 用法:`pnpm run folk3-candidates` 或 `node scripts/build-folk3-candidates.js`

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wordOccurrences } from "./word-occurrences.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const SRC = join(ROOT, "build", "folk3-source.json");
const CHARS_FULL = join(ROOT, "build", "characters.full.json");
const WORDS_FULL = join(ROOT, "build", "words.full.json");
const FOLK_OVERRIDES = join(ROOT, "build", "folk-overrides.json");
const MANUAL_CHAR_FOLK = join(ROOT, "source", "manual-char-folk.json");
const MANUAL_WORD_FOLK = join(ROOT, "source", "manual-word-folk.json");
const MANUAL_CHAR_PRIMARY = join(ROOT, "source", "manual-char-primary.json");
const CAT1 = join(ROOT, "review", "folk-candidates.json");
const CAT2 = join(ROOT, "review", "folk2-candidates.json");
const OUT = join(ROOT, "review", "folk3-candidates.json");

// 只考慮樣本數 ≥ MIN_SAMPLE 的詞例(避免噪音)
const MIN_SAMPLE = 15;
// 把樣本數 < MIN_SAMPLE 的詞例放到「樣本少」區、不參與分類判斷
const LOW_SAMPLE_SHOW = 6;

// 自動分類門檻
const A_THRESHOLD = 0.7; // 主流讀音占比 ≥ 70% 才當「強信號」
const A_AGREE = 0.8;     // 字級 A:80% 詞例都指同一個非標準方向

function loadJSON(p) {
	return JSON.parse(readFileSync(p, "utf8"));
}

// 字 primary 與所有 heteronyms
function getCharInfo(characters, ch) {
	const arr = characters[ch];
	if (!arr) return null;
	const primary = arr.find((r) => r.primary) ?? arr[0];
	return {
		primary: primary?.std ?? null,
		heteronyms: arr.map((r) => r.std),
		hasFolk: arr.some((r) => r.folk),
		charFolk: arr.find((r) => r.folk)?.folk ?? null,
	};
}

// 從 build/folk-overrides.json + manual-char-folk + cat1/cat2 蒐集該字所有 char folk 設定。
// folk-overrides 是最權威的「最終 char folk」狀態(已合併所有來源);加上 source 描述。
function getExistingCharFolk(folkOverrides, manualCharFolk, cat1, cat2, ch) {
	const overrideMap = folkOverrides.characters?.[ch];
	if (!overrideMap || Object.keys(overrideMap).length === 0) return null;
	// 主要記錄一筆(若有多個 std→folk 對應,顯示全部)
	const entries = Object.entries(overrideMap).map(([std, folk]) => ({ std, folk }));
	// 來源描述:看 manual / cat1 / cat2 各有沒有
	const sources = [];
	if (manualCharFolk.entries?.some((x) => x.char === ch)) sources.push("manual");
	const c1 = cat1.candidates?.find((x) => x.char === ch);
	if (c1?.decided && !c1.skip) sources.push(`cat1(${c1.decision})`);
	const c2 = cat2.candidates?.find((x) => x.char === ch);
	if (c2?.decided && !c2.skip) sources.push(`cat2(${c2.decision})`);
	// 嘗試取 manual-char-folk 的 propagate / excludeWords 資訊(若有)
	const m = manualCharFolk.entries?.find((x) => x.char === ch);
	return {
		entries,                                // [{std, folk}, …]
		std: entries[0]?.std,
		folk: entries[0]?.folk,
		propagate: m ? !!m.propagateToWords : false,
		excludeWords: m?.excludeWords ?? [],
		sources,                                // [...] 例 ['cat2(accept)']
	};
}

// 從 build/folk-overrides.json 找含該字的詞級 folk(合併 manual / cat2 / cat3 等所有來源後的最終狀態)。
// 同時補上「來源」標記,讓 UI 顯示是 manual 還是審定來的。
function getExistingWordFolks(folkOverrides, manualWordFolk, ch) {
	const out = [];
	const wo = folkOverrides.words ?? {};
	const manualEntries = manualWordFolk.wordEntries ?? manualWordFolk.entries ?? [];
	const manualWords = new Set(manualEntries.map((e) => e.word));
	for (const [word, v] of Object.entries(wo)) {
		if (!word.includes(ch)) continue;
		// folk-overrides 中可能是 [stdArr, folkArr] 舊格式或 {std, folk, sandhi?} 新格式
		let std, folk;
		if (Array.isArray(v)) {
			std = v[0]; folk = v[1];
		} else {
			std = v.std; folk = v.folk;
		}
		// 跳過 std === folk(鎖定詞、實際沒差)
		if (Array.isArray(std) && Array.isArray(folk) &&
			std.length === folk.length && std.every((s, i) => s === folk[i])) continue;
		// 只列「該字位置 std ≠ folk」── 排除 folk 動的是其他字的詞(例如「和尚拖木頭」
		// folk 動的是「頭」而非「和」,不該列在「和」候選的 existingWordFolks)
		if (Array.isArray(std) && Array.isArray(folk) && std.length === folk.length) {
			const chs = [...word];
			let changedAtCh = false;
			for (let i = 0; i < chs.length; i++) {
				if (chs[i] === ch && std[i] !== folk[i]) {
					changedAtCh = true;
					break;
				}
			}
			if (!changedAtCh) continue;
		}
		out.push({
			word,
			std,
			folk,
			source: manualWords.has(word) ? "manual" : "cascade/cat",
		});
	}
	// 按 word 排序,並把該字位置的字 std/folk 也算出來,UI 可以直接顯示
	out.sort((a, b) => a.word.localeCompare(b.word, "zh"));
	return out;
}

// 自動分類:看「實際讀音 ≠ moedict 詞表標的讀音 / 字 primary」的詞例分布
//
// 對每個觀察詞例打投票:
//   PRO:    divergent + 實際讀音占比 ≥ A_THRESHOLD → 該詞例「贊成 dict→actual 方向」
//   ANTI:   非 divergent + 實際讀音 = dictReading + 占比 ≥ A_THRESHOLD → 該詞例「反向」(此字位置該詞維持 dict)
//   ABSTAIN:占比不到 A_THRESHOLD,沒投票
//
// 然後看 PRO 內各個方向有多集中、ANTI 有多少:
//   A = 所有 PRO 同方向、且 ANTI = 0
//   B = 主方向占 PRO ≥ A_AGREE、但有 ANTI(列入 excludeWords)或少數反方向 PRO
//   C = PRO 方向分散 → 詞級
//   D = 沒 PRO(或 char folk 已涵蓋)
// 判定字級 propagate 是否「結構性不可行」:
// 字主檔 heteronyms 不含 fromStr(代表 fromStr 是詞中變調後讀音,如「處」三聲變二聲 ㄔㄨˇ→ㄔㄨˊ),
// build-folk-overrides 會以「不在主檔」為由整字 skip;就算手動改本調,propagateCharFolk 也是
// 用「base[i]=詞變調後 std」去比「字本調 std」,該動的詞不會動、不該動的反而會動。
// 這種情況一律降級成詞級。
function propagateInfeasible(charInfo, fromStr) {
	if (!charInfo || !Array.isArray(charInfo.heteronyms)) return false;
	return !charInfo.heteronyms.includes(fromStr);
}

function classify({ enrichedExamples, charFolk, charInfo }) {
	if (charFolk) {
		return {
			category: "D",
			reason: `已有 char folk: std=${charFolk.std}, folk=${charFolk.folk}${charFolk.propagate ? " (propagate)" : ""}`,
		};
	}

	// 分類用「強信號」的 divergent 詞例;弱信號(占比 < 70%)的詞例顯示星號但不投票
	const pro = enrichedExamples.filter((e) => e.divergent && e.strongSignal);
	const anti = enrichedExamples.filter(
		(e) => !e.divergent && e.strongSignal
	);
	const weakDiverge = enrichedExamples.filter((e) => e.divergent && !e.strongSignal);

	if (pro.length === 0) {
		const reason = weakDiverge.length
			? `沒有強信號 PRO 詞例;${weakDiverge.length} 個弱信號(占比 < 70%)的 diverge 詞例需人工判斷`
			: "沒有實際 ≠ 詞表/字 primary 的高信度詞例";
		return { category: "D", reason };
	}
	// 只有 1 個 PRO 詞例 → 樣本太少,降為 C(詞級處理)而非 A
	// 但仍提供「若要走 propagate」的建議供 UI 顯示
	if (pro.length === 1) {
		const ex = pro[0];
		return {
			category: "C",
			reason: `只有 1 個 PRO 詞例(${ex.word})、樣本不足以做字級判斷;建議先做詞級`,
			suggested: {
				wordFolks: [{ word: ex.word, dictReading: ex.dictReading, folk: ex.actualReading }],
				// 額外提供:若信心夠高、可選 propagate
				ifPropagate: { std: ex.dictReading, folk: ex.actualReading, propagate: true, excludeWords: [] },
			},
		};
	}

	const directionMap = new Map();
	for (const ex of pro) {
		const key = `${ex.dictReading}→${ex.actualReading}`;
		if (!directionMap.has(key)) directionMap.set(key, []);
		directionMap.get(key).push(ex);
	}
	const dirs = [...directionMap.entries()].sort((a, b) => b[1].length - a[1].length);
	const mainDir = dirs[0];
	const mainKey = mainDir[0];
	const mainCount = mainDir[1].length;
	const mainRatio = mainCount / pro.length;
	const [fromStr, toStr] = mainKey.split("→");

	if (mainRatio >= A_AGREE) {
		// 同方向集中 → 本該 A 或 B;但若字級 propagate 結構性不可行
		// (fromStr 不在字 heteronyms,代表那是詞中變調後讀音),強制降級成詞級
		if (propagateInfeasible(charInfo, fromStr)) {
			const mainProExamples = mainDir[1];
			return {
				category: "C",
				reason: `PRO ${mainCount}/${pro.length} 同方向 ${fromStr}→${toStr},但字「${charInfo?.heteronyms?.join("、") ?? "?"}」heteronyms 不含 ${fromStr}(為詞中變調後讀音),字級 propagate 不可行,降級為詞級`,
				suggested: {
					wordFolks: mainProExamples.map((e) => ({
						word: e.word,
						dictReading: e.dictReading,
						folk: e.actualReading,
					})),
				},
			};
		}
		const proExclude = dirs.slice(1).flatMap((d) => d[1]).map((e) => e.word);
		const antiExclude = anti.map((e) => e.word);
		const exclude = [...new Set([...proExclude, ...antiExclude])];
		if (exclude.length === 0) {
			return {
				category: "A",
				reason: `PRO ${pro.length} 詞例全部 ${fromStr}→${toStr},無反例,適合字級 propagate`,
				suggested: { std: fromStr, folk: toStr, propagate: true, excludeWords: [] },
			};
		}
		return {
			category: "B",
			reason: `PRO ${mainCount}/${pro.length} 同方向 ${fromStr}→${toStr};${exclude.length} 詞反例需排除`,
			suggested: { std: fromStr, folk: toStr, propagate: true, excludeWords: exclude },
		};
	}
	return {
		category: "C",
		reason: `PRO 方向分散 (${dirs.map((d) => `${d[0]}×${d[1].length}`).join(", ")});詞級處理較合適`,
		suggested: {
			wordFolks: pro.map((e) => ({
				word: e.word,
				dictReading: e.dictReading,
				folk: e.actualReading,
			})),
		},
	};
}

function main() {
	if (!existsSync(SRC)) {
		console.error(`找不到 ${SRC}。先跑 \`node scripts/parse-folk3-source.js\``);
		process.exit(1);
	}
	const source = loadJSON(SRC);
	const characters = loadJSON(CHARS_FULL);
	const wordsFull = loadJSON(WORDS_FULL);
	const folkOverrides = existsSync(FOLK_OVERRIDES)
		? loadJSON(FOLK_OVERRIDES)
		: { characters: {}, words: {} };
	const manualCharFolk = existsSync(MANUAL_CHAR_FOLK)
		? loadJSON(MANUAL_CHAR_FOLK)
		: { entries: [] };
	const manualWordFolk = existsSync(MANUAL_WORD_FOLK)
		? loadJSON(MANUAL_WORD_FOLK)
		: { wordEntries: [] };
	const manualCharPrimary = existsSync(MANUAL_CHAR_PRIMARY)
		? loadJSON(MANUAL_CHAR_PRIMARY)
		: { entries: [] };
	const cat1 = existsSync(CAT1) ? loadJSON(CAT1) : { candidates: [] };
	const cat2 = existsSync(CAT2) ? loadJSON(CAT2) : { candidates: [] };

	// 保留既有審定狀態:讀取舊的 folk3-candidates.json,把每字的審定欄位(decided / finalAction /
	// skip / decision)記下,新一輪重建時併入新候選。重建只更新「報告詞例 + 分類建議 + 主檔狀態」
	// 等可重算的資訊;審定欄位不重置。
	const previousDecisions = new Map();
	if (existsSync(OUT)) {
		try {
			const prev = loadJSON(OUT);
			for (const c of prev.candidates ?? []) {
				if (c.decided || c.finalAction || c.skip || c.decision) {
					previousDecisions.set(c.char, {
						decided: c.decided ?? false,
						finalAction: c.finalAction ?? null,
						skip: c.skip ?? false,
						decision: c.decision ?? null,
					});
				}
			}
			if (previousDecisions.size) {
				console.log(`保留 ${previousDecisions.size} 筆既有審定狀態`);
			}
		} catch (e) {
			console.warn(`讀取既有 ${OUT} 失敗,審定狀態將從零開始:${e.message}`);
		}
	}

	// 1. 把所有報告詞例按「字」彙整。優先用附錄(最完整),內文表 4-* 作補充。
	//    同字多次出現的同一詞,以「樣本數最大」者為主。
	const charMap = new Map(); // ch → { examples: Map<word, ex> }

	// 先處理附錄(更完整),再處理表 4-*(可能重覆但有分類意義)
	const isAppendix = (t) => t.relevance?.startsWith("appendix-");
	const sortedTables = [...source.tables].sort((a, b) => (isAppendix(b) ? 1 : 0) - (isAppendix(a) ? 1 : 0));

	for (const t of sortedTables) {
		for (const e of t.entries) {
			if (!e.char || !e.word || !e.readings?.length) continue;
			if (!/[一-鿿]/.test(e.char)) continue;
			if (!charMap.has(e.char)) charMap.set(e.char, { examples: new Map(), tableSet: new Set() });
			const entry = charMap.get(e.char);
			entry.tableSet.add(t.tableId);
			const existing = entry.examples.get(e.word);
			if (!existing || (e.totalCount ?? 0) > (existing.totalCount ?? 0)) {
				entry.examples.set(e.word, {
					word: e.word,
					totalCount: e.totalCount,
					readings: e.readings,
					tables: [t.tableId],
				});
			} else if (existing) {
				existing.tables.push(t.tableId);
			}
		}
	}

	// 2. 對每字生候選
	const candidates = [];
	for (const [ch, info] of [...charMap.entries()].sort((a, b) => a[0].localeCompare(b[0], "zh"))) {
		const examples = [...info.examples.values()];
		// 分群:足樣本 vs 樣本少
		const enough = examples.filter((e) => (e.totalCount ?? 0) >= MIN_SAMPLE);
		const low = examples.filter((e) => (e.totalCount ?? 0) >= LOW_SAMPLE_SHOW && (e.totalCount ?? 0) < MIN_SAMPLE);
		// 排序:占比與樣本數
		const sortEx = (a, b) => (b.totalCount ?? 0) - (a.totalCount ?? 0);
		enough.sort(sortEx);
		low.sort(sortEx);

		const charInfo = getCharInfo(characters, ch);
		const charFolk = getExistingCharFolk(folkOverrides, manualCharFolk, cat1, cat2, ch);
		const charPrimary = charInfo?.primary;

		// 每個觀察詞例計算:
		//   actualReading = 該字位置實際主流讀音(報告)
		//   dictReading   = 該字位置 moedict 詞表 std 標的讀音;moedict 沒收則 = char primary
		//   divergent     = actualReading !== dictReading(實際讀音與詞表標的不同,作為「星號」呈現)
		//   strongSignal  = 主流占比 ≥ A_THRESHOLD(70%);分類時要看這個,UI 標星只看 divergent
		// 對「該詞 + 該字 pos」推導字典讀音:模擬引擎最長匹配。
		// 1. 詞本身有 std → 直接取 pos 位
		// 2. 否則對整詞做最長匹配子詞掃描:找含 pos 的最長子詞(有 std)、取對應位
		// 3. 都沒有 → char primary
		// 例:「便宜行事」wordsFull entry 為 {}, 但子詞「便宜」std=ㄆㄧㄢˊ ㄧˊ,
		// 解出「便」位 = ㄆㄧㄢˊ(而非 char primary ㄅㄧㄢˋ),才符合引擎實際行為。
		const resolveDictReading = (word, pos) => {
			const wordEntry = wordsFull[word];
			if (wordEntry?.std && wordEntry.std[pos] != null) return wordEntry.std[pos];
			const chs = [...word];
			// 找含 pos 的最長子詞(有 std);掃描所有 [lo, hi) 範圍
			let best = null;
			for (let lo = 0; lo <= pos; lo++) {
				for (let hi = chs.length; hi > pos; hi--) {
					if (hi - lo < 2) continue;
					const sub = chs.slice(lo, hi).join("");
					const subEntry = wordsFull[sub];
					if (!subEntry?.std) continue;
					const subPos = pos - lo;
					if (subEntry.std[subPos] == null) continue;
					if (!best || (hi - lo) > best.len) {
						best = { len: hi - lo, reading: subEntry.std[subPos] };
					}
				}
			}
			if (best) return best.reading;
			return charPrimary;
		};
		const enrichOne = (e) => {
			const top = e.readings[0];
			const topPct = top?.percent ?? 0;
			const segs = (top?.zhuyin ?? "").split(/\s+/);
			const chars = [...e.word];
			// 找出該字所有出現位置(可能多次,例「纍纍」「日復一日」「漫漫」)
			const positions = [];
			for (let i = 0; i < chars.length; i++) if (chars[i] === ch) positions.push(i);

			// 對每個出現位置算 actualReading / dictReading:
			// - segs.length === chars.length:整詞讀音,直接取 segs[p]
			// - segs.length === positions.length:report 只給該字位置的讀音(例「傷痕纍纍」
			//   report=「ㄌㄟˊ ㄌㄟˇ」、纍出現 2 次),按出現順序對應
			// - 否則退回 top.zhuyin(降級為單一字串)
			const actuals = [], dicts = [];
			for (let k = 0; k < positions.length; k++) {
				const p = positions[k];
				let a;
				if (segs.length === chars.length && segs[p]) a = segs[p];
				else if (segs.length === positions.length && segs[k]) a = segs[k];
				else a = top?.zhuyin;
				actuals.push(a);
				dicts.push(resolveDictReading(e.word, p));
			}

			// divergent:每個出現位置逐一比對,任一不等就 true
			let divergent = false;
			for (let k = 0; k < actuals.length; k++) {
				if (actuals[k] && dicts[k] && actuals[k] !== dicts[k]) {
					divergent = true;
					break;
				}
			}
			// pos / actualReading / dictReading 仍提供「第一個出現」位置(向下相容
			// classify / suggested.wordFolks 等用法);多次出現的完整 actuals/dicts
			// 額外暴露給 UI 渲染。
			const pos = positions[0] ?? -1;
			const actualReading = actuals[0] ?? top?.zhuyin;
			const dictReading = dicts[0] ?? charPrimary;
			const strongSignal = topPct >= A_THRESHOLD * 100;
			return {
				...e, pos, actualReading, dictReading, divergent, strongSignal,
				actuals, dicts, positions,
			};
		};
		const enrichedExamples = enough.map(enrichOne);
		const enrichedLowSample = low.map(enrichOne);

		const primaryCorrection = manualCharPrimary.entries?.find((x) => x.char === ch);
		const classification = classify({ enrichedExamples, charFolk, charInfo });

		// 詞庫中該字的出現
		let dictWords = null;
		try {
			dictWords = wordOccurrences(ch, { limit: 30 });
		} catch (e) {
			dictWords = { total: 0, sample: [] };
		}

		candidates.push({
			char: ch,
			category: classification.category,
			autoReason: classification.reason,
			suggested: classification.suggested ?? null,
			// 觀察詞例(報告 + 富化的 dictReading/actualReading/divergent/strongSignal)
			reportExamples: enrichedExamples.map((e) => ({
				word: e.word,
				totalCount: e.totalCount,
				readings: e.readings.map((r) => ({
					zhuyin: r.zhuyin,
					count: r.count,
					percent: r.percent,
				})),
				tables: e.tables,
				pos: e.pos,
				positions: e.positions,
				actualReading: e.actualReading,
				dictReading: e.dictReading,
				actuals: e.actuals,
				dicts: e.dicts,
				divergent: e.divergent,
				strongSignal: e.strongSignal,
			})),
			reportLowSample: enrichedLowSample.map((e) => ({
				word: e.word,
				totalCount: e.totalCount,
				readings: e.readings.map((r) => ({
					zhuyin: r.zhuyin,
					count: r.count,
					percent: r.percent,
				})),
				tables: e.tables,
				pos: e.pos,
				positions: e.positions,
				actualReading: e.actualReading,
				dictReading: e.dictReading,
				actuals: e.actuals,
				dicts: e.dicts,
				divergent: e.divergent,
				strongSignal: e.strongSignal,
			})),
			// 主檔狀態
			charInfo: {
				primary: charPrimary,
				heteronyms: charInfo?.heteronyms ?? [],
			},
			// 既有 folk / primary 矯正
			existingCharFolk: charFolk,
			existingPrimaryCorrection: primaryCorrection
				? { std: primaryCorrection.std, why: primaryCorrection.why }
				: null,
			existingWordFolks: getExistingWordFolks(folkOverrides, manualWordFolk, ch),
			// 詞庫詞(供判斷)
			dictWords: dictWords?.sample ?? [],
			dictWordTotal: dictWords?.total ?? 0,
			// 審定狀態:從舊版保留(若有);否則初始化為未審
			...(previousDecisions.get(ch) ?? { decided: false }),
		});
	}

	// 警告:有舊審定但新表沒對應字(可能因解析改動消失了)
	const newChars = new Set(candidates.map((c) => c.char));
	const orphans = [...previousDecisions.keys()].filter((ch) => !newChars.has(ch));
	if (orphans.length) {
		console.warn(`警告:${orphans.length} 個字之前已審定但新候選表中沒有 → ${orphans.join("")}`);
		console.warn("       (這些字的審定狀態會被遺失;若是因解析錯誤,請檢查 parse 流程)");
	}

	// 3. 統計
	const byCat = candidates.reduce((m, c) => {
		m[c.category] = (m[c.category] ?? 0) + 1;
		return m;
	}, {});

	const out = {
		_source: "從 2024 常用語音調查報告 + moedict 主檔 + 既有 manual folk/primary 自動彙整",
		_note: "每筆 = 一個字。category 自動分類:A=propagate、B=propagate+exclude、C=詞級、D=跳過。人工最終決策由審定 UI 完成。",
		stats: { total: candidates.length, byCategory: byCat },
		candidates,
	};
	writeFileSync(OUT, JSON.stringify(out, null, "\t") + "\n", "utf8");
	console.log(`已輸出 ${OUT}`);
	console.log(`共 ${candidates.length} 字候選:`);
	for (const [cat, n] of Object.entries(byCat)) console.log(`  ${cat}: ${n}`);
}

main();
