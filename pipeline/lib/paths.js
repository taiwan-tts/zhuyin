// 專案中各資料夾的位置（建置管線、測試、工具共用）。結構調整時只改這裡。
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 人工維護的覆寫檔（chars.json、words.json） */
export const ASSETS = join(ROOT, "src", "assets");
/** 建置中間檔（不入 git） */
export const BUILD = join(ROOT, "build");
/** 下載的原始檔（moedict、教育部官方檔；不入 git） */
export const CACHE = join(BUILD, "cache");
/** 對外產物（入 git） */
export const DIST = join(ROOT, "dist");
/** 消費端資料：精簡版 characters.json、words.json */
export const DATA = join(DIST, "data");

export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
export function writeJson(p, obj, indent = "\t") {
	mkdirSync(dirname(p), { recursive: true });
	writeFileSync(p, JSON.stringify(obj, null, indent) + "\n", "utf8");
}
