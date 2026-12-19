// 過渡期工具：把建置產物複製到各下游專案。下游改成以 git tag 依賴本專案後即移除。
//   - kid-choice、melo-test（Android app）：dist/data/ 的精簡版主檔 → assets/zhuyin-data/
//   - melo-train（TTS 訓練）：dist/python/taiwan_tts_zhuyin.py → melo_tw/zhuyin_tw/zhuyin_tw_data.py
//     （沿用舊檔名，melo-train 的程式以 zhuyin_tw_data 匯入）
//
// 下游路徑以「本專案所在的 Projects 資料夾」為基準的相對路徑，換電腦也能用；找不到的下游會略過。
// 純複製動作；不會自動建置。請先跑 `pnpm run build`。

import { copyFileSync, statSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
/** Projects 資料夾（本專案位於 Projects/TaiwanTTS/zhuyin） */
const PROJECTS = join(ROOT, "..", "..");

const APP_FILES = [
	["dist/data/characters.json", "characters.json"],
	["dist/data/words.json", "words.json"],
];

// 每個目標：project 為下游專案資料夾（存在才同步），dir 為其中的目的資料夾，files 為 [來源, 目的檔名]
const TARGETS = [
	{ project: "TotSide/kid-choice", dir: "app/src/main/assets/zhuyin-data", files: APP_FILES },
	{ project: "Android/melo-test", dir: "app/src/main/assets/zhuyin-data", files: APP_FILES },
	{
		project: "TaiwanTTS/melo-train",
		dir: "melo_tw/zhuyin_tw",
		files: [["dist/python/taiwan_tts_zhuyin.py", "zhuyin_tw_data.py"]],
	},
];

function fmtSize(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

for (const [src] of TARGETS.flatMap((t) => t.files)) {
	if (!existsSync(join(ROOT, src))) {
		console.error(`✗ 找不到 ${src}，請先執行 pnpm run build`);
		process.exit(1);
	}
}

for (const { project, dir, files } of TARGETS) {
	const projectDir = join(PROJECTS, project);
	const targetDir = join(projectDir, dir);
	if (!existsSync(targetDir)) {
		console.log(`略過：${project}（找不到 ${targetDir}）`);
		continue;
	}
	console.log(`同步到：${targetDir}`);
	for (const [src, name] of files) {
		const dst = join(targetDir, name);
		copyFileSync(join(ROOT, src), dst);
		console.log(`  ✓ ${name}（${fmtSize(statSync(dst).size)}）`);
	}
}
console.log("完成。");
