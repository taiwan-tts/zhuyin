// 外部來源的鎖定版本。建置的結果只取決於這裡的來源與 src/ 的內容，同一個 git tag 重建出來的資料必定相同。
//
// 升級來源（例如 moedict 有新版）時：改這裡的 commit／網址與 sha256，執行 `pnpm run fetch`，
// 重新建置並比對讀音變化，再依變化大小升版號。

import { join } from "node:path";
import { CACHE } from "./paths.js";

/** g0v/moedict-data 的教育部辭典轉換檔（主要來源，每次建置都需要） */
export const MOEDICT = {
	commit: "0de031569bc2ae1a233785815b2db87528f05d7a", // 2026-05-02「更新.json.xz為2026-03月的字典資料」
	get url() {
		return `https://raw.githubusercontent.com/g0v/moedict-data/${this.commit}/dict-revised.json.xz`;
	},
	sha256: "22110289de69229bf62f767779fb0742a5873863184eae1b1a6a55a25f84df21",
	path: join(CACHE, "dict-revised.json.xz"),
};

/**
 * 教育部《重編國語辭典修訂本》官方原始檔（zip 內含 xlsx）。建置不需要它：
 * 只有重新產生 src/assets/official-primary-hints.json，或使用 tools/official-export/ 時才下載。
 * 公眾授權頁：https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_reviseddict_download.html
 */
export const OFFICIAL = {
	url: "https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/download/dict_revised_2015_20260325.zip",
	/** 解壓出的 xlsx 的 sha256（zip 內檔名為 Big5 會亂碼，改存固定 ASCII 檔名） */
	sha256: "5c8717fd0b071ee835b06f13a56d389fb7eb4993bf41974ab671b894a1956177",
	path: join(CACHE, "dict-revised-official.xlsx"),
};
