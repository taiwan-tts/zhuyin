// zhuyin-tw-data 單檔打包版本的型別宣告。
// 對應 dist/index.js（ESM）與 dist/index.cjs（CJS）的對外 API。

/** 套件版本（與 package.json、Python、Kotlin 版相同）。 */
export const VERSION: string;

/** resolve() 的選項（characters 與 words 已內建於打包檔，無需傳入）。 */
export interface ResolveOptions {
	/** 是否優先採用台灣俗讀音。預設 true。 */
	folk?: boolean;
	/** 是否套用三聲連讀變調（一、不變調永遠套用）。預設 true。 */
	sandhi?: boolean;
}

/**
 * 把中文字串標注注音。
 *
 * @param text 輸入字串（純漢字或混雜標點皆可；非漢字位置回傳空字串）。
 * @param options 選項，見 {@link ResolveOptions}。
 * @returns 與 text 各字一一對應的注音陣列。
 */
export function resolve(text: string, options?: ResolveOptions): string[];
