// 把 build/folk-overrides.json（建置中間檔）的俗讀音差異機械式合併進
// build/characters.full.json 與 build/words.full.json 的 folk 欄位。
//
// 設計：完整版主檔（含所有 heteronyms / 完整詞庫）只在建置階段存在，由 build.js
// 從來源重建；俗讀音差異獨立維護於 overrides，合併為冪等操作（可重複執行）。
// 最終消費端用的 data/*.json（精簡版）由 emit-compact.js 從 build/ 派生。

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const BUILD_DIR = join(ROOT, "build");

async function readBuildJson(name) {
	return JSON.parse(await readFile(join(BUILD_DIR, name), "utf8"));
}

async function writeBuildJson(name, obj) {
	await writeFile(
		join(BUILD_DIR, name),
		JSON.stringify(obj, null, "\t") + "\n",
		"utf8"
	);
}

function mergeCharacters(characters, overrides) {
	let applied = 0;
	const warnings = [];

	for (const [ch, map] of Object.entries(overrides)) {
		const readings = characters[ch];
		if (!readings) {
			warnings.push(`字「${ch}」不在 characters.json 中，略過`);
			continue;
		}
		for (const [stdReading, folkReading] of Object.entries(map)) {
			const target = readings.find((r) => r.std === stdReading);
			if (!target) {
				warnings.push(
					`字「${ch}」找不到標準音 ${stdReading}（現有：` +
					`${readings.map((r) => r.std).join("、")}），略過`
				);
				continue;
			}
			if (folkReading === stdReading) {
				// 俗讀等於標準音，無須記錄
				continue;
			}
			target.folk = folkReading;
			applied++;
		}
	}

	return { applied, warnings };
}

function mergeWords(words, overrides) {
	let applied = 0;
	const warnings = [];

	for (const [word, override] of Object.entries(overrides)) {
		const entry = words[word];
		if (!entry) {
			warnings.push(`詞「${word}」不在 words.json 中，略過`);
			continue;
		}
		// 新格式 { std, folk, sandhi? }；舊格式 [stdArr, folkArr] 為相容
		const stdArr = Array.isArray(override) ? override[0] : override.std;
		const folkArr = Array.isArray(override) ? override[1] : override.folk;
		const extraSandhi = !Array.isArray(override) ? override.sandhi : undefined;
		// 若主檔該詞為可推算（無 std），override 必須自帶標準音陣列以供比對
		const baseStd = entry.std ?? stdArr;
		if (!baseStd || !folkArr || baseStd.length !== folkArr.length) {
			warnings.push(`詞「${word}」標準音／俗讀音長度不符，略過`);
			continue;
		}
		// 若主檔原為可推算（{}），override 已審定過該詞讀音，順便補上明確 std
		// （避免消費端僅看到 folk、找不到對照基準）。
		if (entry.std == null && stdArr) entry.std = stdArr;
		// std === folk 的 override 為「鎖定詞」（明文宣告該詞 std/folk 一致，
		// 防止字級 folk 派生），只補 std、不寫 folk（SCHEMA：folk 缺則跟隨 std）。
		const stdJoined = (entry.std ?? stdArr).join("|");
		if (stdJoined !== folkArr.join("|")) entry.folk = folkArr;
		// sandhi: false 旗標（「喔喲」這類詞讀音為實際音、不該再變調）
		if (extraSandhi === false) entry.sandhi = false;
		applied++;
	}

	return { applied, warnings };
}

/**
 * Cascade：對每個有 folk 的詞，找含它作子串的更長詞（且其本身尚無 folk）、
 * 把對應位置的注音同樣換成 folk，自動派生 folk。
 *
 * 為何需要：引擎做最長匹配斷詞時不會「再內部斷詞」遞迴查更短子詞，
 * 例如「殯儀館」會被當作完整一段、不會走到「殯儀」這條 folk。
 * 所以 folk 必須顯式 cascade 到所有包含它的更長詞，folk 才能在實務上生效。
 *
 * 保護：只在「目標詞那段字的 std 等於 source folk 詞的 std」時 cascade，
 * 避免子串字義不同卻誤套（例「克難」若另有動詞讀法的詞不該套）。
 */
function cascadeFolk(words, characters) {
	const primaryOf = (ch) => {
		const r = characters[ch];
		if (!r) return null;
		return (r.find((x) => x.primary) ?? r[0])?.std ?? null;
	};

	// 收集所有「source」folk 詞
	const sources = [];
	for (const [word, entry] of Object.entries(words)) {
		if (entry.folk) sources.push({ word, std: entry.std, folk: entry.folk });
	}

	// 索引:某字 → 含該字的詞清單(用於 cascade 找含 src.word 的詞,
	// 只需查含 src 首字的詞即可,不必掃 148k 全詞庫)
	const wordsByContainedChar = new Map();
	for (const word of Object.keys(words)) {
		const seen = new Set([...word]);
		for (const ch of seen) {
			if (!wordsByContainedChar.has(ch)) wordsByContainedChar.set(ch, []);
			wordsByContainedChar.get(ch).push(word);
		}
	}

	let cascaded = 0;
	const warnings = [];

	for (const src of sources) {
		const srcChars = [...src.word];
		const srcLen = srcChars.length;
		const cands = wordsByContainedChar.get(srcChars[0]) ?? [];

		for (const target of cands) {
			if (target === src.word) continue;
			const entry = words[target];
			if (entry.folk) continue; // 已有 folk 不覆蓋
			if (!target.includes(src.word)) continue;

			const tChars = [...target];
			// 找 src.word 在 target 的起始位置（取第一個出現處）
			let idx = -1;
			for (let i = 0; i <= tChars.length - srcLen; i++) {
				if (tChars.slice(i, i + srcLen).join("") === src.word) {
					idx = i;
					break;
				}
			}
			if (idx < 0) continue;

			// 取目標詞 base std：有 std 用之；否則用字 primary 拼
			const baseStd = entry.std ?? tChars.map(primaryOf);
			if (baseStd.some((z) => z == null)) continue;

			// 保護：目標詞那段字的 base std 必須與 src.std 一致才 cascade
			const segStd = baseStd.slice(idx, idx + srcLen);
			if (segStd.join("|") !== src.std.join("|")) {
				warnings.push(
					`${target} 含「${src.word}」但該段 std=${segStd.join(" ")} 與來源 std=${src.std.join(" ")} 不一致，略過`
				);
				continue;
			}

			// cascade：base 替換對應段為 folk
			const folkArr = [...baseStd];
			for (let i = 0; i < srcLen; i++) folkArr[idx + i] = src.folk[i];

			// 若主檔原為 {}，順手補 std（同 mergeWords 邏輯）
			if (entry.std == null) entry.std = baseStd;
			entry.folk = folkArr;
			cascaded++;
		}
	}

	return { cascaded, warnings };
}

async function main() {
	const characters = await readBuildJson("characters.full.json");
	const words = await readBuildJson("words.full.json");
	const overrides = await readBuildJson("folk-overrides.json");

	const charResult = mergeCharacters(characters, overrides.characters ?? {});
	const wordResult = mergeWords(words, overrides.words ?? {});
	const cascadeResult = cascadeFolk(words, characters);

	await writeBuildJson("characters.full.json", characters);
	await writeBuildJson("words.full.json", words);

	console.log(`字檔：套用 ${charResult.applied} 筆俗讀音`);
	console.log(`詞檔：套用 ${wordResult.applied} 筆俗讀音`);
	console.log(`詞檔 cascade：派生 ${cascadeResult.cascaded} 筆更長詞 folk`);

	const warnings = [
		...charResult.warnings,
		...wordResult.warnings,
		...cascadeResult.warnings,
	];
	if (warnings.length > 0) {
		console.log(`\n警告（${warnings.length}）：`);
		for (const w of warnings) console.log(`  - ${w}`);
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
