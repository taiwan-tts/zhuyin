// 把「人工審定後」的兩份候選表轉成 build/folk-overrides.json（建置中間檔）。
//
// 流程定位：
//   build-folk-candidates.js   → review/folk-candidates.json   （第1類：語音/讀音）
//   build-folk2-candidates.js  → review/folk2-candidates.json  （第2類：正音/俗讀）
//        →（人工審定）→ 本腳本 → build/folk-overrides.json →（merge-folk）→ 主檔
//
// 落地規則：
//   characters 區塊（字級俗讀）：
//     - 第1類：suggestedStd≠suggestedFolk → characters.<字> = { <std>: <folk> }
//     - 第2類 decision=accept 且字級（kind=char）：同上
//   words 區塊（詞級俗讀）：
//     - 第2類 decision=word-only：對 folkWords 每個詞，產生逐字 [std陣列, folk陣列]
//       （詞原逐字 std 取自 words.json；目標字該格換成俗讀 folk）
//     - 第2類詞級條目（kind=word，如「用處」）：直接用其 suggestedStd / suggestedFolk 陣列
//   不寫入：no-folk、skip、std===folk、第1類的 only-yu/only-du（同音）。
//
// 注意：本腳本只產生 folk 欄位差異，不改變 primary。

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CAT1 = join(ROOT, "review", "folk-candidates.json");
const CAT2 = join(ROOT, "review", "folk2-candidates.json");
const CAT3 = join(ROOT, "review", "folk3-candidates.json");
const MANUAL_CHAR = join(ROOT, "source", "manual-char-folk.json");
const MANUAL_WORD = join(ROOT, "source", "manual-word-folk.json");
const CHARACTERS = join(ROOT, "build", "characters.full.json");
const WORDS = join(ROOT, "build", "words.full.json");
const OUTPUT = join(ROOT, "build", "folk-overrides.json");

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

const warnings = [];
const characters = readJson(CHARACTERS);
const words = readJson(WORDS);

const stdsOf = (ch) => (characters[ch] ?? []).map((r) => r.std);
const primaryOf = (ch) => {
	const r = characters[ch];
	if (!r) return null;
	return (r.find((x) => x.primary) ?? r[0])?.std ?? null;
};

// 取詞的逐字本調 std：words.json 有 std 用之；{} 可推算則用各字 primary。
function wordBaseStd(word) {
	const arr = [...word];
	const entry = words[word];
	if (entry?.std && entry.std.length === arr.length) return [...entry.std];
	// 可推算或不在詞庫：以各字 primary 組
	const base = arr.map((ch) => primaryOf(ch));
	if (base.some((z) => z == null)) return null;
	return base;
}

// 累積結果
const characterOverrides = {}; // 字 → { std: folk }
const wordOverrides = {}; // 詞 → [stdArr, folkArr]
const stat = { charWritten: 0, wordWritten: 0, skipped: 0, identical: 0, noFolk: 0 };

// 寫入一筆字級俗讀
function addCharOverride(ch, std, folk) {
	if (!std || !folk) {
		warnings.push(`字「${ch}」缺 std 或 folk，略過`);
		return;
	}
	if (std === folk) {
		stat.identical++;
		return;
	}
	if (!stdsOf(ch).includes(std)) {
		warnings.push(
			`字「${ch}」std ${std} 不在主檔（${stdsOf(ch).join("、") || "無此字"}），略過`
		);
		return;
	}
	if (!stdsOf(ch).includes(folk)) {
		warnings.push(`字「${ch}」folk ${folk} 非主檔既有讀音（仍寫入，供確認）`);
	}
	characterOverrides[ch] = { [std]: folk };
	stat.charWritten++;
}

// 寫入一筆詞級俗讀（folkArr 與 stdArr 長度需相符）
// extra：選填的額外欄位（如 sandhi: false），會傳到 folk-overrides.json 並由 merge-folk 寫進主檔。
function addWordOverride(word, stdArr, folkArr, extra = null) {
	if (!stdArr || !folkArr || stdArr.length !== folkArr.length) {
		warnings.push(`詞「${word}」std/folk 長度不符，略過`);
		return;
	}
	if (stdArr.join("|") === folkArr.join("|") && !extra) {
		stat.identical++;
		return;
	}
	wordOverrides[word] = { std: stdArr, folk: folkArr, ...(extra ?? {}) };
	stat.wordWritten++;
}

// 由「詞 + 目標字 + 該字俗讀」產生詞級 [std, folk]：把目標字那格換成俗讀。
function wordOverrideFromChar(word, ch, folkReading) {
	const base = wordBaseStd(word);
	if (!base) {
		warnings.push(`詞「${word}」無法取得逐字本調，略過`);
		return;
	}
	const arr = [...word];
	const folkArr = [...base];
	let replaced = 0;
	for (let i = 0; i < arr.length; i++) {
		if (arr[i] === ch) {
			folkArr[i] = folkReading;
			replaced++;
		}
	}
	if (replaced === 0) {
		warnings.push(`詞「${word}」找不到字「${ch}」，略過`);
		return;
	}
	addWordOverride(word, base, folkArr);
}

// ---- 處理第 1 類（語音/讀音）----
function processCat1() {
	const review = readJson(CAT1);
	for (const c of review.candidates ?? []) {
		if (c.skip) {
			stat.skipped++;
			continue;
		}
		addCharOverride(c.char, c.suggestedStd, c.suggestedFolk);
	}
}

// ---- 處理第 2 類（正音/俗讀）----
function processCat2() {
	if (!existsSync(CAT2)) return;
	const review = readJson(CAT2);
	for (const c of review.candidates ?? []) {
		if (c.skip) {
			stat.skipped++;
			continue;
		}
		if (c.decision === "no-folk") {
			stat.noFolk++;
			continue;
		}
		if (c.kind === "word") {
			// 詞級條目（如用處）：accept→收；no-folk 已上面攔掉
			if (c.decision === "accept") {
				addWordOverride(c.word, c.suggestedStd, c.suggestedFolk);
			}
			continue;
		}
		// 字級
		if (c.decision === "accept") {
			addCharOverride(c.char, c.suggestedStd, c.suggestedFolk);
		} else if (c.decision === "word-only") {
			const folkWords = c.folkWords ?? c.sourceWords ?? [];
			if (!folkWords.length) {
				warnings.push(`字「${c.char}」word-only 但無 folkWords，略過`);
				continue;
			}
			for (const w of folkWords) {
				wordOverrideFromChar(w, c.char, c.suggestedFolk);
			}
		}
		// 其餘 decision（如未審或其他）不處理
	}
}

// ---- 共用:對單一字 propagate 字級 std → folk(含 excludeWords 鎖定)----
function propagateCharFolk(char, std, folk, excludeWords) {
	const excluded = new Set(excludeWords ?? []);
	let count = 0;
	let lockedCount = 0;
	let manualPreserved = 0;
	const charFolkOf = (ch, st) => characterOverrides[ch]?.[st] ?? null;
	for (const word of Object.keys(words)) {
		if (!word.includes(char)) continue;
		const base = wordBaseStd(word);
		if (!base) continue;
		const arr = [...word];
		let touched = false;
		// 若已有 word override 來自其他 propagate,以它的 folk 為基準疊加;
		// 否則以 base(原 std) 為基準。
		const existing = wordOverrides[word];
		const existingFromPropagate = existing?._propagated;
		const startFolk = existing && existingFromPropagate ? [...existing.folk] : [...base];
		const folkArr = startFolk;
		for (let i = 0; i < arr.length; i++) {
			if (arr[i] === char && base[i] === std) {
				folkArr[i] = folk;
				touched = true;
			} else if (!existingFromPropagate) {
				const cf = charFolkOf(arr[i], base[i]);
				if (cf) folkArr[i] = cf;
			}
		}
		if (!touched) continue;
		if (excluded.has(word)) {
			wordOverrides[word] = { std: base, folk: [...base] };
			stat.wordWritten++;
			lockedCount++;
		} else if (existing && !existingFromPropagate) {
			// 已有 manual / cat1 / cat2 寫入的詞級覆寫 → 例外覆蓋通則,不動。
			manualPreserved++;
		} else {
			// 沒有既有 override,或既有是其他 propagate 生成的 → 可疊加
			addWordOverride(word, base, folkArr);
			// 標記為 propagate 來源,讓後續 propagate 可繼續疊加
			if (wordOverrides[word]) wordOverrides[word]._propagated = true;
			count++;
		}
	}
	const noteParts = [];
	if (excluded.size) noteParts.push(`排除 ${excluded.size}`);
	if (lockedCount) noteParts.push(`鎖定 ${lockedCount}`);
	if (manualPreserved) noteParts.push(`保留既有 ${manualPreserved}`);
	const note = noteParts.length ? `（${noteParts.join("、")}）` : "";
	console.log(`  propagate「${char}」${std}→${folk}:派生 ${count} 詞${note}`);
	return { count, lockedCount, manualPreserved };
}

// ---- 處理人工字級 folk 清單（source/manual-char-folk.json）----
function processManualCharFolk() {
	if (!existsSync(MANUAL_CHAR)) return;
	const manual = readJson(MANUAL_CHAR);
	for (const e of manual.entries ?? []) {
		addCharOverride(e.char, e.std, e.folk);
		if (e.propagateToWords) {
			// 掃 words.json，對所有「該字位置 std === e.std」的詞，產生詞級 folk。
			// 派生時其他位置也考慮「該字若已有字級 folk → 該位置也套」（例「骨頭」folk
			// 不只把『頭』改 ㄊㄡˊ、也把『骨』ㄍㄨˊ→ㄍㄨˇ 一併納入）。
			// excludeWords 為白名單排除（非方言用法等不該 propagate 的詞）。
			propagateCharFolk(e.char, e.std, e.folk, e.excludeWords);
		}
	}
}

// ---- 處理第 3 類審定（review/folk3-candidates.json）----
// 已決策的 candidate 帶 finalAction = { kind, ... }:
//   kind=propagate : 字級 propagate(std → folk,可含 excludeWords)
//   kind=words     : 一組 wordFolks(每筆 word + std + folk)
//   kind=skip      : 跳過
//
// 順序原則:在 manual-char-folk / manual-word-folk 之後跑,但**不覆蓋**已存在的 manual 設定。
// 字級 propagate 前檢查該字是否已在 characterOverrides 有對應 std→folk;有就跳過。
// 詞級 word folk 前檢查該詞是否已在 wordOverrides;有就跳過。
function processCat3() {
	if (!existsSync(CAT3)) return;
	const review = readJson(CAT3);
	let propCount = 0;
	let wordCount = 0;
	let charSkipped = 0;
	let wordSkipped = 0;
	for (const c of review.candidates ?? []) {
		const fa = c.finalAction;
		if (!fa || fa.kind === "skip") continue;
		if (fa.kind === "propagate") {
			if (!fa.std || !fa.folk) {
				warnings.push(`cat3「${c.char}」propagate 缺 std/folk,略過`);
				continue;
			}
			// 已有手動字級 folk 對應 → 不覆蓋
			if (characterOverrides[c.char]?.[fa.std]) {
				charSkipped++;
				continue;
			}
			addCharOverride(c.char, fa.std, fa.folk);
			propagateCharFolk(c.char, fa.std, fa.folk, fa.excludeWords ?? []);
			propCount++;
		} else if (fa.kind === "words") {
			for (const w of fa.wordFolks ?? []) {
				if (!w.word || !w.folk) continue;
				// 已有 manual word folk → 不覆蓋
				if (wordOverrides[w.word]) {
					wordSkipped++;
					continue;
				}
				// std 沒給 → 用主檔該詞 base
				const baseStd = Array.isArray(w.std) ? w.std : wordBaseStd(w.word);
				if (!baseStd) {
					warnings.push(`cat3「${c.char}」詞「${w.word}」找不到 base std,略過`);
					continue;
				}
				// folk 可能是注音字串(該字位置)、或整詞陣列
				let folkArr;
				if (Array.isArray(w.folk)) {
					folkArr = w.folk;
				} else {
					// 逐字 folk:只把該字位置改成 w.folk,其餘維持 base
					folkArr = [...baseStd];
					const chars = [...w.word];
					const pos = chars.indexOf(c.char);
					if (pos >= 0) folkArr[pos] = w.folk;
				}
				if (folkArr.length !== baseStd.length) {
					warnings.push(`cat3「${w.word}」folk 長度與 std 不符,略過`);
					continue;
				}
				addWordOverride(w.word, baseStd, folkArr);
				wordCount++;
			}
		}
	}
	if (propCount || wordCount || charSkipped || wordSkipped) {
		const skipNote = (charSkipped || wordSkipped)
			? `(已跳過:${charSkipped} 字、${wordSkipped} 詞 — 已被 manual 設定)`
			: "";
		console.log(`  cat3:${propCount} 字級 propagate、${wordCount} 詞級 word folk ${skipNote}`);
	}
}

// ---- 處理人工詞級 folk 清單（source/manual-word-folk.json）----
// 跳過 review/folk2-candidates 的審定流程，直接落地（這個清單本來就是人工最終決定）。
function processManualWordFolk() {
	if (!existsSync(MANUAL_WORD)) return;
	const manual = readJson(MANUAL_WORD);
	let count = 0;
	for (const w of manual.wordEntries ?? []) {
		if (!w.word || !Array.isArray(w.std) || !Array.isArray(w.folk)) continue;
		if (w.std.length !== w.folk.length || w.std.length !== [...w.word].length) {
			warnings.push(`詞「${w.word}」std/folk 長度與字數不符，略過`);
			continue;
		}
		const extra = (w.sandhi === false) ? { sandhi: false } : null;
		addWordOverride(w.word, w.std, w.folk, extra);
		count++;
	}
	if (count) console.log(`  manual-word-folk：${count} 詞`);
}

function main() {
	processCat1();
	processCat2();
	processManualCharFolk();
	processManualWordFolk();
	processCat3();

	const out = {
		_comment:
			"俗讀音差異種子檔。characters 的鍵為標準音、值為台灣俗讀音；words 為 [標準音陣列, 俗讀音陣列] 配對。" +
			"由 merge-folk.js 機械合併進主檔的 folk 欄位。標準音須與 characters.json 內既有的 std 相符才會套用。",
		_source:
			"由 scripts/build-folk-overrides.js 從審定後的 review/folk-candidates.json（第1類：語音/讀音）" +
			"與 review/folk2-candidates.json（第2類：正音/俗讀）自動產生。",
		characters: Object.fromEntries(
			Object.keys(characterOverrides)
				.sort((a, b) => a.localeCompare(b, "zh"))
				.map((k) => [k, characterOverrides[k]])
		),
		words: Object.fromEntries(
			Object.keys(wordOverrides)
				.sort((a, b) => a.localeCompare(b, "zh"))
				.map((k) => {
					// 去除內部追蹤旗標 _propagated(不該流入 build/folk-overrides.json)
					const { _propagated, ...rest } = wordOverrides[k];
					return [k, rest];
				})
		),
	};
	mkdirSync(dirname(OUTPUT), { recursive: true });
	writeFileSync(OUTPUT, JSON.stringify(out, null, "\t") + "\n", "utf8");

	console.log("已產生 build/folk-overrides.json");
	console.log(
		`  characters：${stat.charWritten} 字　words：${stat.wordWritten} 詞`
	);
	console.log(
		`  （無此俗讀 ${stat.noFolk}、同音略過 ${stat.identical}、skip ${stat.skipped}）`
	);
	if (warnings.length) {
		console.log(`\n警告（${warnings.length}）：`);
		for (const w of warnings) console.log(`  - ${w}`);
	}
}

main();
