// TaiwanTTS/zhuyin
// Copyright (c) 2026 Mu-Tsun Tsai
// 程式碼：PolyForm Noncommercial License 1.0.0；內建資料授權見
// https://github.com/taiwan-tts/zhuyin/blob/main/LICENSE
package com.abstreamace.zhuyin

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** 單一中文字及其注音；非中文字的 [zhuyin] 為空字串 */
data class ZhuyinChar(val char: String, val zhuyin: String)

/**
 * 注音引擎：斷詞 + 查表 + 變調。移植自本專案 js/src/engine.js，行為與 JS、Python 版相同
 * （由 tests/fixtures/resolve-cases.json 與一致性語料共同驗證）。
 *
 * 資料為消費端精簡版（data/characters.json、data/words.json），打包在 AAR 的
 * assets/zhuyin-data/；格式見 SCHEMA.md：
 * - characters.json：字 → {std, folk?}（只含 primary 讀音）
 * - words.json：詞 → {} 或 {std?, folk?, sandhi?}（空物件表讀音可由字本調 + 規則推算）
 */
class ZhuyinDict private constructor(
	private val characters: Map<String, CharEntry>,
	private val words: Map<String, WordEntry>,
	private val maxWordLen: Int,
) {
	/** 字條：std 為標準音，folk 為台灣俗讀（選填，無則跟隨 std） */
	private class CharEntry(val std: String, val folk: String?)

	/**
	 * 詞條：std/folk 為逐字注音陣列；皆為 null 代表「讀音可由字本調 + 規則推算」。
	 * sandhi=false 表示此詞的讀音為「實際音」，不再參與三聲連讀變調（如「喔喲」ㄛˇㄧㄡˇ）。
	 */
	private class WordEntry(val std: List<String>?, val folk: List<String>?, val sandhi: Boolean)

	/**
	 * 把中文字串解析成逐字注音（與 JS 的 resolve(text, { folk, sandhi }) 相同）。
	 * @param folk 是否優先採用台灣俗讀音（folk），缺則退回標準音（std）。
	 * @param sandhi 是否套用三聲連讀變調；「一」「不」變調永遠套用。
	 * @return 與 text 各字（以 code point 計）一一對應的注音；非中文字為空字串。
	 */
	fun resolve(text: String, folk: Boolean = true, sandhi: Boolean = true): List<String> =
		resolveSyllables(text, folk, sandhi).map { it.zhuyin }

	/**
	 * 計算一段文字的逐字注音，附帶原字（字旁注音顯示用）。
	 * @param preferFolk 是否優先使用台灣俗讀音（folk），缺則退回標準音（std）。
	 * @param sandhi 是否套用三聲連讀變調；「一」「不」變調永遠套用。
	 */
	fun annotate(text: String, preferFolk: Boolean = true, sandhi: Boolean = true): List<ZhuyinChar> =
		resolveSyllables(text, preferFolk, sandhi).map { ZhuyinChar(it.char, it.zhuyin) }

	private fun resolveSyllables(text: String, folk: Boolean, sandhi: Boolean): List<Sandhi.Syllable> {
		if (text.isEmpty()) return emptyList()
		val chars = toCharList(text)

		// 1) 全段最長詞優先斷詞：對整段掃描所有可能詞、選最長者鎖定，
		//    鎖定段左右兩側分別遞迴。同長時取最左。
		//    例「這條子午線」會切成「這|條|子午線」而不是「這|條子|午|線」。
		class Segment(val start: Int, val len: Int, val entry: WordEntry?)
		val segments = ArrayList<Segment>()
		fun segment(lo: Int, hi: Int) {
			if (lo >= hi) return
			var bestStart = -1
			var bestLen = 0
			var bestEntry: WordEntry? = null
			for (s in lo until hi) {
				val maxLen = minOf(maxWordLen, hi - s)
				for (eLen in maxLen downTo 2) {
					if (eLen <= bestLen) break
					val entry = words[join(chars, s, s + eLen)] ?: continue
					bestStart = s
					bestLen = eLen
					bestEntry = entry
					break // 此起點已找到最長，不必再縮
				}
			}
			if (bestStart < 0) {
				for (p in lo until hi) segments.add(Segment(p, 1, null))
				return
			}
			segment(lo, bestStart)
			segments.add(Segment(bestStart, bestLen, bestEntry))
			segment(bestStart + bestLen, hi)
		}
		segment(0, chars.size)

		// 2) 攤平為逐字本調音節（含 wordId / fromWordStd / noSandhi 標記）
		val syllables = ArrayList<Sandhi.Syllable>(chars.size)
		var nextWordId = 0
		for (seg in segments) {
			val wid = nextWordId++
			val entry = seg.entry
			if (entry == null) {
				val ch = chars[seg.start]
				syllables.add(Sandhi.Syllable(ch, charReading(ch, folk), wid, false, false))
				continue
			}
			val segChars = chars.subList(seg.start, seg.start + seg.len)
			val noSandhi = !entry.sandhi
			// 與 JS 相同：folk 模式且詞有 folk 用 folk，否則用 std
			val reading = if (folk && entry.folk != null) entry.folk else entry.std
			if (reading != null && reading.size == seg.len) {
				for (k in 0 until seg.len) {
					syllables.add(Sandhi.Syllable(segChars[k], reading[k], wid, true, noSandhi))
				}
			} else {
				// {} 詞：先找子詞讀音、再退回各字本調（子詞讀音不視為定案，仍參與變調）
				val inferred = inferableReadings(segChars, folk)
				for (k in 0 until seg.len) {
					syllables.add(Sandhi.Syllable(segChars[k], inferred[k], wid, false, noSandhi))
				}
			}
		}

		// 3) 套規則性變調（詞邊界決定三聲連讀作用域；noSandhi 音節跳過）
		return Sandhi.apply(syllables, skipThirdTone = !sandhi)
	}

	/**
	 * 空物件 {} 詞的逐字讀音：每個位置先找「含該位置的最長子詞」的 std/folk，沒有才退回字本調。
	 * 掃描順序與 JS 版相同：起點 s 由左到右，終點由長到短（不含整詞本身），每個起點只取最長的一個子詞，
	 * 已經填過的位置不覆蓋。子詞讀音：folk 模式且子詞有 folk 用 folk，否則 std；
	 * 長度不符或沒有讀音的子詞略過。
	 * 例：「一團和氣」的「和」取子詞「和氣」的 ㄏㄜˊ，而不是字 primary ㄏㄢˋ。
	 */
	private fun inferableReadings(segChars: List<String>, folk: Boolean): List<String> {
		val n = segChars.size
		val seg = arrayOfNulls<String>(n)
		for (s in 0 until n) {
			for (l in n downTo s + 2) {
				if (l - s == n) continue // 整詞本身（就是目前這個 {}）跳過
				val subEntry = words[join(segChars, s, l)] ?: continue
				val subReading = if (folk && subEntry.folk != null) subEntry.folk else subEntry.std
				if (subReading == null || subReading.size != l - s) continue
				for (k in s until l) if (seg[k] == null) seg[k] = subReading[k - s]
				break // 此起點已找到最長，不必再縮
			}
		}
		return (0 until n).map { seg[it] ?: charReading(segChars[it], folk) }
	}

	/** 取單字的讀音；folk 模式下若有 folk 欄則用 folk、否則 std。非中文字回傳空字串。 */
	private fun charReading(ch: String, folk: Boolean): String {
		val e = characters[ch] ?: return ""
		return if (folk && e.folk != null) e.folk else e.std
	}

	companion object {
		/** 套件版本（與 package.json、JS、Python 版相同） */
		const val VERSION: String = ZhuyinVersion.VERSION

		/** AAR 內建資料在 assets 中的路徑 */
		private const val ASSET_DIR = "zhuyin-data"

		/** 從 assets 載入內建資料庫（IO 執行緒） */
		suspend fun load(context: Context): ZhuyinDict = withContext(Dispatchers.IO) {
			val am = context.applicationContext.assets
			val charsJson = am.open("$ASSET_DIR/characters.json").bufferedReader().use { it.readText() }
			val wordsJson = am.open("$ASSET_DIR/words.json").bufferedReader().use { it.readText() }
			fromJson(charsJson, wordsJson)
		}

		/** 由 characters.json 與 words.json 的內容建立引擎（不依賴 Android，可在 JVM 測試中使用） */
		fun fromJson(charactersJson: String, wordsJson: String): ZhuyinDict {
			val characters = parseCharacters(JSONObject(charactersJson))
			val (words, maxLen) = parseWords(JSONObject(wordsJson))
			return ZhuyinDict(characters, words, maxLen)
		}

		private fun parseCharacters(obj: JSONObject): Map<String, CharEntry> {
			val map = HashMap<String, CharEntry>(obj.length())
			val keys = obj.keys()
			while (keys.hasNext()) {
				val k = keys.next()
				val o = obj.getJSONObject(k)
				map[k] = CharEntry(
					std = o.getString("std"),
					folk = if (o.has("folk")) o.getString("folk") else null,
				)
			}
			return map
		}

		private fun parseWords(obj: JSONObject): Pair<Map<String, WordEntry>, Int> {
			val map = HashMap<String, WordEntry>(obj.length())
			var maxLen = 2
			val keys = obj.keys()
			while (keys.hasNext()) {
				val k = keys.next()
				val o = obj.getJSONObject(k)
				map[k] = WordEntry(
					std = if (o.has("std")) toStringList(o.getJSONArray("std")) else null,
					folk = if (o.has("folk")) toStringList(o.getJSONArray("folk")) else null,
					sandhi = if (o.has("sandhi")) o.getBoolean("sandhi") else true,
				)
				val len = toCharList(k).size
				if (len > maxLen) maxLen = len
			}
			return map to maxLen
		}

		private fun toStringList(arr: JSONArray): List<String> =
			(0 until arr.length()).map { arr.getString(it) }

		private fun join(chars: List<String>, from: Int, to: Int): String =
			buildString { for (k in from until to) append(chars[k]) }

		/** 以 code point 切分（與 JS 的 [...text]、Python 的 list(text) 相同），正確處理罕用字的 surrogate pair */
		private fun toCharList(s: String): List<String> {
			val out = ArrayList<String>(s.length)
			var i = 0
			while (i < s.length) {
				val cp = s.codePointAt(i)
				val count = Character.charCount(cp)
				out.add(s.substring(i, i + count))
				i += count
			}
			return out
		}
	}
}
