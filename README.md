# TaiwanTTS/zhuyin

台灣繁體中文**注音**資料庫與引擎：斷詞、破音字判讀、台灣俗讀音、一／不／三聲連讀變調。
同一份資料與規則提供 **JavaScript、Python、Kotlin（Android）** 三種實作，三者的輸出由測試保證完全一致。

> 本專案**只處理注音**，不含拼音。用途是「在中文字旁標注注音」與 TTS 的破音字修正，
> 特別著重**破音字**與**台灣標準音／俗讀音**的差異。

```js
import { resolve } from "@taiwan-tts/zhuyin";
resolve("我很好");              // ["ㄨㄛˇ", "ㄏㄣˊ", "ㄏㄠˇ"]
resolve("曲線", { folk: false }); // ["ㄑㄩ", "ㄒㄧㄢˋ"]（教育部標準音）
resolve("曲線");                // ["ㄑㄩˇ", "ㄒㄧㄢˋ"]（台灣俗讀音，預設）
```

## 為什麼做這個

現有的中文注音／拼音函式庫多以簡體語境的字表與詞表為基礎，
對台灣繁體的**教育部標準音**覆蓋不足，也缺少**台灣俗讀音**（正音 vs 俗讀）的區分。
本專案以教育部《重編國語辭典修訂本》為權威來源，建立乾淨、可重建、可擴充的注音資料庫。

**目前涵蓋**：9,917 字、149,046 詞（約 89% 的詞讀音可由字推算、省略 `std`）；
有俗讀音的字 58 個、詞約 2,200 個（含兒化詞的拆開念）。

## 安裝

三種語言都從 GitHub 安裝（不發布到 npm、PyPI、Maven Central）。每個版本的 [GitHub Release](https://github.com/taiwan-tts/zhuyin/releases)
附有 JS 套件、Python wheel 與資料檔，由 CI 從該版本的 git tag 建置。`X.Y.Z` 請換成要使用的版本。

### JavaScript

```bash
pnpm add https://github.com/taiwan-tts/zhuyin/releases/download/vX.Y.Z/taiwan-tts-zhuyin-X.Y.Z.tgz
```

```js
import { resolve, VERSION } from "@taiwan-tts/zhuyin";
resolve(text, { folk: true, sandhi: true }); // 兩個選項預設都是 true
```

資料內建、無外部相依。

### Python

```toml
# pyproject.toml（uv）
[project]
dependencies = ["taiwan-tts-zhuyin"]

[tool.uv.sources]
taiwan-tts-zhuyin = { url = "https://github.com/taiwan-tts/zhuyin/releases/download/vX.Y.Z/taiwan_tts_zhuyin-X.Y.Z-py3-none-any.whl" }
```

```python
from taiwan_tts_zhuyin import resolve, VERSION
resolve(text, sandhi=True, folk=True)
```

### Kotlin（Android AAR，經 JitPack）

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
	repositories {
		google()
		mavenCentral()
		maven("https://jitpack.io")
	}
}

// app/build.gradle.kts
dependencies {
	implementation("com.github.taiwan-tts:zhuyin:vX.Y.Z")
}
```

JitPack 會從 git tag 建置 AAR，並下載該版本 release 附的資料檔一起打包。

```kotlin
import com.abstreamace.zhuyin.ZhuyinDict

val dict = ZhuyinDict.load(context)            // suspend；資料在 AAR 的 assets/zhuyin-data/
dict.resolve(text, folk = true, sandhi = true) // List<String>
dict.annotate(text)                            // List<ZhuyinChar>（附原字，字旁注音用）
ZhuyinDict.VERSION
```

### 開發時改用本機原始碼

修改 zhuyin 時，下游可以暫時改指向本機的 repo，不必每次發版。`dist/` 不進 git，所以本機要先執行 `pnpm run build`：

- **pnpm**：`pnpm add link:../zhuyin`（或在 `pnpm.overrides` 指向本機路徑），改完記得切回 release 網址。
- **uv**：把 `[tool.uv.sources]` 暫時改成 `taiwan-tts-zhuyin = { path = "../zhuyin/dist/python", editable = true }`。
- **Gradle**：在 `settings.gradle.kts` 加上「資料夾存在才替換」的 includeBuild：

  ```kotlin
  val localZhuyin = file("../../TaiwanTTS/zhuyin/src/kotlin")
  if (localZhuyin.exists()) {
  	includeBuild(localZhuyin) {
  		dependencySubstitution {
  			substitute(module("com.github.taiwan-tts:zhuyin")).using(project(":zhuyin"))
  		}
  	}
  }
  ```

## 版本號

以 `package.json` 的 `version` 為唯一來源，建置時寫進三種產物（JS／Python 的 `VERSION`、Kotlin 的 `ZhuyinDict.VERSION`）。
語意化版本的意義：

| 升級 | 代表 |
|---|---|
| major | 資料格式或 API 不相容 |
| minor | 刻意改變規則或判定邏輯，會影響讀音 |
| patch | 資料修正，包括修正錯誤的讀音（即使輸出因此改變） |

## 專案結構

| 資料夾 | 內容 |
|---|---|
| `src/assets/` | 人工維護的覆寫檔：主要讀音、俗讀規則、詞庫的補入與剔除（格式見 [SCHEMA.md](./docs/SCHEMA.md)）；以及教育部主要讀音清單 |
| `src/js/`、`src/python/`、`src/kotlin/` | 三種語言的引擎原始碼（Kotlin 為 Gradle 專案，Android 函式庫） |
| `dist/` | 建置產物（不進 git，由 `pnpm run build` 產生）：`js/` 打包檔、`python/` 可安裝的套件、`data/` 消費端資料 |
| `pipeline/` | 從教育部辭典建置資料的管線；外部來源的版本鎖定在 `lib/sources.js` |
| `.github/` | CI：每次推送建置並測試；推送 `vX.Y.Z` tag 時建立 GitHub Release |
| `tests/` | 三語言共用的測試案例與一致性測試 |
| `tools/` | 稽核工具、官方資料匯出等輔助工具 |
| `docs/` | 資料格式（[SCHEMA.md](./docs/SCHEMA.md)）與變調規則（[RULES.md](./docs/RULES.md)） |
| `build/` | 建置中間檔與下載快取（不進 git，建置時自動產生、缺檔時自動下載） |

## 建置與測試

```bash
pnpm install
pnpm run build           # 建置資料，並產生 JS 與 Python 的打包檔（第一次會自動下載來源辭典）
pnpm test                # JS、Python、Kotlin 三種實作都測（也可 pnpm test js py）
```

`pnpm test` 會先以 JS 引擎為基準產生一致性語料的標準答案（約 18 萬筆 × 3 種模式），
再讓 Python 與 Kotlin 逐筆比對，任何一種實作結果不同就失敗。
Kotlin 測試需要 JDK 17 以上與 Android SDK（在 `src/kotlin/local.properties` 設定 `sdk.dir`）。

### 發版

1. 更新 `package.json` 的 `version`，並在 [CHANGELOG.md](./CHANGELOG.md) 加上該版本的段落。
2. commit 後打 tag `vX.Y.Z` 並推送。
3. CI（`.github/workflows/release.yml`）會建置、測試，並建立 GitHub Release、附上三個附件。
   release 建好之後，JitPack 才能建置這個版本的 Kotlin AAR。

本機可以用 `pnpm run release:package` 產生同樣的附件到 `build/release/`。

開發細節（資料管線、俗讀音審定、踩過的坑）見 [CLAUDE.md](./CLAUDE.md)。

## 授權

- **程式碼**：[PolyForm Noncommercial License 1.0.0](./LICENSES/PolyForm-Noncommercial-1.0.0.md)
- **資料**：本專案的貢獻（俗讀音、primary 矯正、詞庫的選擇與編排等）為
  [CC BY-NC 4.0](./LICENSES/CC-BY-NC-4.0.txt)
- **上游內容**：取自教育部《重編國語辭典修訂本》的內容仍依其原始授權 CC BY-ND 3.0 TW
  （允許商業利用，不受上述非商用限制）；g0v/moedict-data 的轉換為 CC0。

商業使用請另洽著作權人。詳見 [LICENSE](./LICENSE)。
