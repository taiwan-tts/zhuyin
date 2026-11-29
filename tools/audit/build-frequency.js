// 解析教育部「字頻總表」（BIAU1.TXT，Big5 編碼）→ 產出 data/frequency.json。
//
// 來源：教育部國語推行委員會〈《國語辭典簡編本》編輯資料字頻統計報告〉表一。
//   樣本：民國 81-82 年報刊雜誌、暢銷書、國中小國文課本（隨機抽樣）。
//   規模：5,731 字，總頻次 1,982,882。
//   字形依教育部《國字標準字體表》正字，異體字已歸併。
//
// 為什麼選這份：4808 字常用字表是「規範字集」（已棄選），這份才是「真實字頻」並含
// 累積百分比，能直接切「最高頻 N 字」分級。樣本年代偏舊（1990 年代初），但高頻字
// 長尾穩定，影響有限。
//
// 輸出：data/frequency.json
//   {
//     _meta: { source, total, sumFreq, sampledAt, ... },
//     entries: [ { rank, char, freq, cumFreq, cumPct }, ... ]   // 已按 rank 升冪
//   }
// 分級（top-300 / top-1000 等）消費端自取 entries.slice(0, N) 即可，不另出檔。

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "build", "cache", "biau1.big5.txt");
const OUT = join(ROOT, "build", "audit", "frequency.json");

if (!existsSync(SRC)) {
	console.error(`找不到原始檔：${SRC}`);
	console.error("請把教育部 BIAU1.TXT 放到該路徑（Big5 編碼）。");
	process.exit(1);
}

const buf = readFileSync(SRC);
const text = new TextDecoder("big5").decode(buf);
const lines = text.split(/\r?\n/);

const entries = [];
let prevCumFreq = 0;
for (const line of lines) {
	// 資料列形如：║ rank │ 字 │ 部首 │ 筆畫 ║ freq │ cumFreq │ cumPct ║
	// 用 ║ 與 │ 切欄；首尾各會有一個空字串
	if (!/^\s*║\s*\d+/.test(line)) continue;
	const segs = line.split(/[║│]/).map((s) => s.trim());
	// segs: ["", "rank", "char", "radical", "strokes", "freq", "cumFreq", "cumPct", ""]
	if (segs.length < 9) continue;
	const rank = Number(segs[1]);
	const char = segs[2];
	const freq = Number(segs[5]);
	const cumFreq = Number(segs[6]);
	const cumPct = Number(segs[7]);
	if (!Number.isFinite(rank) || !char || ![...char].length === 1) continue;
	if (!Number.isFinite(freq) || !Number.isFinite(cumFreq)) continue;
	// 一致性檢查：cumFreq 應該單調遞增
	if (cumFreq < prevCumFreq) {
		console.warn(`⚠ 第 ${rank} 筆 cumFreq=${cumFreq} 小於前一筆 ${prevCumFreq}，仍納入`);
	}
	prevCumFreq = cumFreq;
	entries.push({ rank, char, freq, cumFreq, cumPct });
}

if (entries.length === 0) {
	console.error("沒解析到任何資料列，請檢查原始檔格式。");
	process.exit(1);
}

// 排序保險（理論上原檔已按 rank 升冪）
entries.sort((a, b) => a.rank - b.rank);

const sumFreq = entries.reduce((s, e) => s + e.freq, 0);
const last = entries[entries.length - 1];

// 標出可疑字元（Big5 私用區 U+E000–U+F8FF 與非 CJK 統一漢字）
const suspicious = entries.filter((e) => {
	const cp = e.char.codePointAt(0);
	const inCJK = (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf);
	return !inCJK;
});

const out = {
	_meta: {
		source:
			"教育部國語推行委員會《國語辭典簡編本》編輯資料字詞頻統計報告表一（字頻總表）",
		sourceUrl:
			"https://language.moe.gov.tw/001/Upload/files/SITE_CONTENT/M0001/BIAU1.zip",
		sampleNote:
			"民國 81-82 年報刊雜誌、暢銷書、國中小國文課本（隨機抽樣）；字形依教育部《國字標準字體表》正字",
		license: "教育部公開資料，標示來源後可轉換格式與再利用（依《國語辭典簡編本》系列授權）",
		total: entries.length,
		sumFreq,
		officialSumFreq: 1982882,
		lastCumPct: last.cumPct,
		// 常用切點（消費端可自取，這裡列出參考用累積覆蓋）
		tiers: [100, 300, 500, 1000, 1500, 2000, 3000].map((n) => {
			const e = entries[n - 1];
			return e ? { topN: n, cumPct: e.cumPct } : null;
		}).filter(Boolean),
		// 可疑字元：Big5 私用區（U+E000–U+F8FF）的字元無 Unicode 對應、
		// 以及非 CJK 統一漢字（如 ○ U+25CB）。多落在罕用尾段，消費端可視需要過濾。
		suspicious: suspicious.map((e) => ({
			rank: e.rank,
			char: e.char,
			codepoint: "U+" + e.char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0"),
			freq: e.freq,
		})),
	},
	entries,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, "\t") + "\n", "utf8");

console.log(`已產生 ${OUT}`);
console.log(`  字數：${entries.length}`);
console.log(`  累積百分比（前 N 字）：`);
for (const t of out._meta.tiers) {
	console.log(`    top-${String(t.topN).padStart(4)}：${t.cumPct.toFixed(3)}%`);
}
console.log(`  最後一字 rank=${last.rank} char=${JSON.stringify(last.char)} cum=${last.cumPct}%`);
if (suspicious.length) {
	console.log(`  可疑字元（Big5 PUA / 非 CJK）：${suspicious.length} 筆`);
	for (const e of suspicious) {
		const cp = "U+" + e.char.codePointAt(0).toString(16).toUpperCase();
		console.log(`    rank ${e.rank} ${JSON.stringify(e.char)} ${cp} freq=${e.freq}`);
	}
}
