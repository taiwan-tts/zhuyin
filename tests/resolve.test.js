// JSON 表驅動的「字串 → 注音」整合測試。
//
// 測試案例集中在 tests/fixtures/resolve-cases.json，每筆只需填：
//   input（必填）、folk（必填）、std（選填）、note（選填）
// 新增測試案例 = 編輯 fixtures/resolve-cases.json，不必動程式碼。
//
// 這層測試模擬「實際消費端引擎」的行為（斷詞 + 字音 fallback + 不/一變調 + folk 切換），
// 比單獨測 readChar/readWord 更貼近使用體驗。

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "@rstest/core";
import { resolve } from "./support/resolver.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const words = JSON.parse(readFileSync(join(ROOT, "dist", "data", "words.json"), "utf8"));
const characters = JSON.parse(
	readFileSync(join(ROOT, "dist", "data", "characters.json"), "utf8")
);
const fixtures = JSON.parse(
	readFileSync(join(__dirname, "fixtures", "resolve-cases.json"), "utf8")
);

describe("字串 → 注音 resolve（JSON 表驅動）", () => {
	for (const c of fixtures.cases) {
		const label = c.note ? `${c.input}（${c.note}）` : c.input;

		if (c.std) {
			it(`【${label}】folk off → ${c.std.join(" ")}`, () => {
				expect(resolve(c.input, { words, characters, folk: false })).toEqual(c.std);
			});
		}

		it(`【${label}】folk on → ${c.folk.join(" ")}`, () => {
			expect(resolve(c.input, { words, characters, folk: true })).toEqual(c.folk);
		});
	}
});
