package com.abstreamace.zhuyin

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/** 測試共用：repo 根目錄與內建資料 */
internal object TestData {
	/** zhuyin repo 根目錄（由 build.gradle.kts 以 system property 傳入） */
	val root: File = File(
		System.getProperty("zhuyin.root") ?: error("缺少 system property zhuyin.root（請用 Gradle 執行測試）"),
	)

	val dict: ZhuyinDict by lazy {
		ZhuyinDict.fromJson(
			root.resolve("dist/data/characters.json").readText(),
			root.resolve("dist/data/words.json").readText(),
		)
	}

	fun toList(arr: JSONArray): List<String> = (0 until arr.length()).map { arr.getString(it) }
}

/**
 * 跑 tests/fixtures/resolve-cases.json（與 JS、Python 版相同的案例表）。
 * 案例表的預期值不含三聲連讀變調，故以 sandhi=false 比對；folk 與 std（若有）兩種模式都驗。
 */
class ResolveCasesTest {
	@Test
	fun fixtures() {
		val cases = JSONObject(TestData.root.resolve("tests/fixtures/resolve-cases.json").readText())
			.getJSONArray("cases")
		val failures = ArrayList<String>()
		var checks = 0
		for (i in 0 until cases.length()) {
			val c = cases.getJSONObject(i)
			val input = c.getString("input")
			for ((mode, folk) in listOf("folk" to true, "std" to false)) {
				if (!c.has(mode)) continue
				checks++
				val expected = TestData.toList(c.getJSONArray(mode))
				val actual = TestData.dict.resolve(input, folk = folk, sandhi = false)
				if (actual != expected) failures.add("$input [$mode]：預期 $expected，實際 $actual")
			}
		}
		assertTrue("沒有讀到任何案例", checks > 0)
		if (failures.isNotEmpty()) fail("${failures.size} / $checks 項不符：\n" + failures.joinToString("\n"))
	}

	@Test
	fun annotateKeepsOriginalChars() {
		val chars = TestData.dict.annotate("你好A")
		assertEquals(listOf("你", "好", "A"), chars.map { it.char })
		assertEquals(listOf("ㄋㄧˊ", "ㄏㄠˇ", ""), chars.map { it.zhuyin })
	}

	@Test
	fun versionMatchesPackageJson() {
		val pkg = JSONObject(TestData.root.resolve("package.json").readText())
		assertEquals(pkg.getString("version"), ZhuyinDict.VERSION)
	}
}
