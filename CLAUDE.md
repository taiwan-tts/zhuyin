# CLAUDE.md — TaiwanTTS/zhuyin 專案指引

本檔給接手本專案的 AI agent。請先讀完再動手。全專案以**台灣正體中文**撰寫。

## 專案目標

建立**台灣繁體中文注音資料庫**與引擎，並提供 **JavaScript、Python、Kotlin（Android AAR）** 三種實作。
**只處理注音，不含拼音。** 用途是「在中文字旁標注注音」與 TTS 破音字修正，
特別著重**破音字**與**台灣標準音／俗讀音**的區分。

本專案是下游各專案的**單一來源**：kid-choice、melo-test（App 與網頁）、melo-train、desktop-tts
都使用這裡的資料與引擎。下游正在從「複製檔案／自己移植引擎」遷移到「以 git tag 依賴本專案」。

## 專案結構

| 資料夾 | 內容 | git |
|---|---|---|
| `src/assets/` | **人工維護的覆寫檔** `chars.json`、`words.json`：主要讀音、俗讀規則、詞庫的補入／剔除／保留。**修改讀音一律改這裡**，格式見 [docs/SCHEMA.md](./docs/SCHEMA.md) 第 3 節。另有 `official-primary-hints.json`（教育部 po=1 主要讀音，由 `tools/official-export/build-official-hints.js` 產生） | 入 |
| `src/js/` | JS 引擎：[engine.js](./src/js/engine.js)（`resolve`）、[sandhi.js](./src/js/sandhi.js)（變調規則的**參考實作**，建置管線也用它）、手寫的型別宣告 `index.d.ts` | 入 |
| `src/python/` | Python 引擎原始碼（engine.py、sandhi.py，移植自 JS）與套件設定範本 `pyproject.toml` | 入 |
| `src/kotlin/` | Kotlin 引擎（Gradle 專案，模組 `:zhuyin`，套件 `com.abstreamace.zhuyin`）；建置時把 `dist/data/` 打包進 AAR 的 `assets/zhuyin-data/` | 入 |
| `dist/js/` | JS 打包檔（ESM／CJS／d.ts，內建資料） | 不入 |
| `dist/python/` | 可安裝的 Python 套件：產生的單檔模組 `taiwan_tts_zhuyin.py` 與 `pyproject.toml` | 不入 |
| `dist/data/` | 消費端資料（精簡版 `characters.json`、`words.json`），三種實作共用 | 不入 |
| `pipeline/` | 建置管線；`lib/` 為判定邏輯、路徑設定（`paths.js`）、外部來源的版本鎖定（`sources.js`）與共用中繼資訊（`meta.js`：版本號、授權檔頭） | 入 |
| `.github/` | CI：`ci.yml` 每次推送建置並測試；`release.yml` 在推送 tag 時建立 GitHub Release | 入 |
| `tests/` | `fixtures/resolve-cases.json`（三語言共用案例）、`*.test.js`（rstest）、`test_python.py`、`gen-parity.js`、`run.js`；`support/resolver.js` 為測試用的最簡引擎模擬（刻意關閉三聲連讀） | 入 |
| `tools/` | 稽核工具 `audit/`、官方資料匯出 `official-export/`、過渡期的 `sync-app.js` | 入 |
| `docs/` | [SCHEMA.md](./docs/SCHEMA.md)（資料格式）、[RULES.md](./docs/RULES.md)（變調規則）。**動手前必讀這兩份。** | 入 |
| `build/` | 建置中間檔與下載快取（見下方「建置流程」） | 不入 |

`dist/` 不入 git：建置結果只取決於 `src/` 與 `pipeline/lib/sources.js` 鎖定的外部來源，同一個 tag 必定重建出相同的結果；
發布時由 CI 建置並附在 GitHub Release（見「版本號與發布」）。

### 套件名稱與 API

| 語言 | 套件 | 匯入 | API |
|---|---|---|---|
| JS | `@taiwan-tts/zhuyin` | `import { resolve, VERSION } from "@taiwan-tts/zhuyin"` | `resolve(text, { folk = true, sandhi = true })` |
| Python | `taiwan-tts-zhuyin` | `from taiwan_tts_zhuyin import resolve, VERSION` | `resolve(text, sandhi=True, folk=True)` |
| Kotlin | `com.github.taiwan-tts:zhuyin`（JitPack） | `com.abstreamace.zhuyin.ZhuyinDict` | `ZhuyinDict.load(context)`、`resolve(text, folk, sandhi)`、`annotate(text)`、`ZhuyinDict.VERSION` |

### 三語言實作的一致性

- **JS 是基準**：規則改動先改 `src/js/`，再同步移植到 `src/python/` 與 `src/kotlin/`。
- `pnpm test`（[tests/run.js](./tests/run.js)）依序：以 JS 引擎產生一致性語料的標準答案
  `build/parity/golden.json`（fixtures 輸入＋精簡詞庫全部詞＋相鄰詞串接，約 18 萬筆 × 3 種模式）
  → rstest → Python → Kotlin。Python 與 Kotlin 逐筆比對標準答案，任何一項不同就失敗。也可只跑部分：`pnpm test js py`。
- `resolve-cases.json` 的預期值**不含三聲連讀**，三種引擎以 `sandhi=false` 跑同一份表。新增測試案例直接加進這個檔。
- 一致性測試抓過的真實錯誤：Python 用 `or` 判斷子詞讀音，把兒化詞「兒」位置的空字串當成沒有讀音。
  **移植時空字串與 null／None 要分清楚**（JS 用 `??`）。
- Kotlin 測試把 repo 的 `dist/data/`、`tests/fixtures/`、`build/parity/golden.json` 宣告為 Gradle 測試輸入；
  少了這個宣告，資料改了 Gradle 仍會沿用快取的測試結果。
- Kotlin 測試需要 Android SDK：`src/kotlin/local.properties`（不入 git）設 `sdk.dir`。

### 版本號與發布

- **唯一來源是 `package.json` 的 `version`**。`build:dist-js`、`build:dist-py` 寫進 JS／Python 產物（也改寫
  `dist/python/pyproject.toml`）；Kotlin 由 `src/kotlin/zhuyin/build.gradle.kts` 讀 package.json 產生 `ZhuyinVersion.kt`。
- semver：major＝資料格式或 API 不相容；minor＝刻意改變規則或判定邏輯、會影響讀音；patch＝資料修正，包括修正錯誤的讀音（即使輸出因此改變）。變更記在 [CHANGELOG.md](./CHANGELOG.md)。
- **只走 GitHub，不發布到 npm、PyPI、Maven Central**。推送 `vX.Y.Z` tag 後，`.github/workflows/release.yml` 建置、測試，
  建立 GitHub Release 並附上 `taiwan-tts-zhuyin-X.Y.Z.tgz`（JS）、`taiwan_tts_zhuyin-X.Y.Z-py3-none-any.whl`（Python）、
  `zhuyin-data-X.Y.Z.zip`（資料）。附件由 `pnpm run release:package` 產生，本機也能跑。
- Kotlin 由 JitPack 從 tag 建置（[jitpack.yml](./jitpack.yml)）：建置前下載同一版本 release 的資料檔，所以**要等 release 建好**，
  下游才第一次向 JitPack 要這個版本。tag 必須等於 package.json 的版本，否則 CI 與 JitPack 都會失敗。
- 下游的安裝方式與開發時切成本機路徑的方法見 [README.md](./README.md)（本機路徑要先 `pnpm run build`）。
- **外部來源鎖定在 [pipeline/lib/sources.js](./pipeline/lib/sources.js)**（moedict 的 commit 與 sha256）。
  升級來源會改變資料：改 sources.js、`pnpm run fetch`、重新建置並比對讀音變化，再依變化升版號。
  教育部官方原始檔不在建置流程裡，只在更新 `src/assets/official-primary-hints.json` 時用（`pnpm run official-hints`）。

## 建置流程

```bash
pnpm install
pnpm run build   # 完整建置（第一次會自動下載來源辭典）
pnpm test        # 三語言測試
pnpm run fetch   # （選）下載鎖定版本的 moedict；平常不必手動執行，建置會自動補
pnpm run release:package  # （選）產生 release 附件到 build/release/（CI 發版時用）
pnpm run sync-app  # （過渡期）複製到 kid-choice、melo-test、melo-train；下游改用 git tag 後移除
```

`pnpm run build` 依序執行下列步驟（也可單獨執行）。**每一步只讀前一步的產物、寫出新檔，不原地改寫**：

| 步驟 | 腳本 | 讀取 | 寫出 |
|---|---|---|---|
| `build:prepare` | [prepare.js](./pipeline/prepare.js) | `pipeline/lib/sources.js` | 確保 `build/cache/` 的 moedict 是鎖定的版本（核對 sha256），缺少或不符時下載 |
| `build:base` | [build-base.js](./pipeline/build-base.js) | moedict、`src/assets/`（`add`、`primary`、`exclude`、教育部 po=1 清單） | `build/base.characters.json`、`base.words.json`：標準音層（不含俗讀），每個詞記下辭典讀音；兒化詞在這一步校正對位 |
| `build:folk` | [build-folk.js](./pipeline/build-folk.js) | base、`src/assets/`（俗讀規則、詞級設定） | `build/characters.full.json`、`words.full.json`、`trace.json`（每個俗讀的來源）、`expected-std.json` |
| `build:compact` | [emit-compact.js](./pipeline/emit-compact.js) ＋ [compact-fix.js](./pipeline/compact-fix.js) | full | `dist/data/`；安全網用引擎逐詞比對，精簡後讀音走樣的詞放回 |
| `build:verify` | [verify.js](./pipeline/verify.js) | full、`dist/data/` | 用引擎念每個詞：完整版要等於預期、精簡版要等於完整版。**任何不符就讓建置失敗** |
| `build:dist-js`、`build:dist-py` | [build-dist-js.js](./pipeline/build-dist-js.js)、[build-dist-py.js](./pipeline/build-dist-py.js) | `src/js/`、`src/python/`、`dist/data/` | `dist/js/`、`dist/python/` |

`build:folk` 的兩個核心：

- **逐字決定俗讀**，順序固定、與資料寫在哪裡無關：該詞自己的設定 → 兒化拆開念 → 所含較短詞的設定 →
  字級規則 → `standalone` 規則在詞內鎖定（詳見 SCHEMA.md 第 3 節）。
- **用真正的引擎決定存法**：由短到長處理每個詞，先試著存成 `{}`、用 `src/js/engine.js` 實際念一次，
  標準音與所有有指定的俗讀位置都等於預期才存 `{}`，否則存明確的 `std`／`folk`。

**產出**（v0.3.1）：9,917 字、149,046 詞（約 89% 詞讀音可推算、省略 `std`）；消費端精簡版 138,449 詞。
有俗讀音的字 58 個、詞約 2,200 個（含兒化詞的拆開念）。

## 修改讀音的方式

直接編修 `src/assets/chars.json`、`src/assets/words.json`，再跑 `pnpm run build` 與 `pnpm test`。格式見 SCHEMA.md 第 3 節。

- **任何讀音都必須有可查證的依據，絕對不要憑記憶填注音。** 標準音以教育部為準（`build/official/` 有官方原始檔的匯出，
  見 `tools/official-export/`）；俗讀以使用者的判斷為準，不確定就問。
- 新增俗讀時想清楚範圍：整個字通用（字級規則 `scope: "all"`，有例外就列 `exclude`）、只限某些詞（詞級 `folk`），
  還是只在詞庫外單獨出現時（`standalone`）。
- `from`、`why` 欄位只是紀錄，但請照實填寫：`from` 寫來源（`manual`、`review-日期` 等），`why` 寫理由。
- 改完若想知道影響範圍，比對改動前後的 `dist/data/`（用引擎念同一批詞），不要只看資料檔的差異。

## 授權

程式碼 PolyForm Noncommercial 1.0.0；本專案的資料貢獻 CC BY-NC 4.0；取自教育部辭典的內容仍依 CC BY-ND 3.0 TW
（允許商用，禁止轉授權者附加限制，所以非商用條款不及於這些內容）。`src/assets/` 中來源為第 2 類（`from: cat2`）的
部分俗讀條目源自維基詞典《台灣常見誤讀字列表》，依 CC BY-SA。各語言產物的檔頭由 [pipeline/lib/meta.js](./pipeline/lib/meta.js)
統一產生。詳見 [LICENSE](./LICENSE)。

## 俗讀音的來源（歷史紀錄）

`src/assets/` 中 `from` 為 `cat1`、`cat2`、`cat3` 的條目，來自早期三輪「程式整理候選、使用者逐筆審定」的結果。
產生候選表的腳本、審定網頁與審定表本身已移除（2026-11-29），審定結果都已併入 `src/assets/`；需要舊工具可查 git 歷史。

- **第 1 類 `cat1`：語音／讀音**。教育部官方原始檔標有「語音」「讀音」的 98 字。方向：語音＝std、讀音＝folk。
  也決定了這些字的 primary。
- **第 2 類 `cat2`：正音 vs 約定俗成的俗讀**。來源為維基詞典《台灣常見誤讀字列表》，以官方檔的「又音」交叉參照，46 筆。
- **第 3 類 `cat3`：國家教育研究院 2024《一字多音審訂表常用語音調查報告》**。依實際調查的讀音占比整理，260 字。
- **`review-2026-11-29`**：流程重構時的五批審查（primary、字級規則、詞級俗讀、標準音存法、兒化）。

**任何 folk 來源都只能產候選、不能機械定案**：來源「收錄」≠ 台灣主流念法（又音多為冷僻；維基表也會掛錯詞，
例如原本的「處理 ㄔㄨˋ」是錯的，真正的俗讀是「用處」念四聲）。一律經人工判斷後才寫進 `src/assets/`。

## primary 的選擇原則：選「最難覆蓋」的讀音，不是「最常見」的（核心設計）

引擎的 resolve 流程是「詞庫最長匹配 → 未命中字用 primary」。所以 primary 的真正角色是**兜底**：詞庫沒收的組合會用它。
判斷標準應該倒過來：哪個讀音的用法**最開放、最難窮舉**？那個就該當 primary，剩下的封閉用法靠詞庫補。

具體例子（皆已寫在 `src/assets/chars.json` 的 `primary`）：
- **「了」** primary=ㄌㄜ˙：句尾語助詞（吃了、來了、走了…）開放；ㄌㄧㄠˇ（了解、了當）封閉可詞庫補。教育部 po=1 為 ㄌㄧㄠˇ。
- **「為」** primary=ㄨㄟˋ：口語介詞用法（為了、為何、為愛…）後接任何詞；ㄨㄟˊ（作為、認為、行為）多可詞庫收。
- **「還」** primary=ㄏㄞˊ、**「更」** primary=ㄍㄥˋ：副詞用法開放；動詞義封閉。
- **「崗」** primary=ㄍㄤ：**地名也算開放用法**（山崗、景陽崗、XX崗），應優先；ㄍㄤˇ（崗位、站崗）是固定詞。

實際做法：
- 新增 primary 前，自問：「這個讀音的用法能列出來嗎？」能列盡 → **不該**當 primary；列不盡 → **該**當 primary。
- 若字可能單獨出現（短答、單字強調），primary 必須是單獨使用時的讀音。
- 「教育部 po=1」「moedict 第一筆」「使用頻率」都不是最終標準。
- 優先序：`src/assets/chars.json` 的 `primary` > 教育部 po=1（`src/assets/official-primary-hints.json`）> moedict 第一筆。
- 改 primary 後，建置會自動重新判定每個詞的存法；只是新的開放用法若被既有詞搶斷，要在 `words.json` 補 `add`。

## 關鍵設計決策與踩過的坑（務必理解，勿重蹈）

1. **三聲連讀變調兩階段（見 docs/RULES.md 規則 C）**：
   - **階段 1**：同 wordId 內 ≥ 3 連續三聲 → 前 N-1 全變二、末字維持（例「展覽館」三三三 → 二二三）。
   - **階段 2**：全串右→左反掃（不分詞邊界），處理一般「3+3」。跨詞處因右鄰已變二而中斷鏈：
     「我｜很好」→ **ㄨㄛˇㄏㄣˊㄏㄠˇ**、跨詞 [甲乙]|[丙丁]=33|33 → **2323**。
   - 錯誤的單階段做法：「除末字外全變二」會誤判我很好；「同詞才反掃」會誤判你好；只做階段 1 會漏處理一般 3+3。
2. **整詞變調域涵蓋整詞的詞（≥ 3 字皆三聲且屬同詞），moedict 未收的需補進詞庫**（`words.json` 的 `add`，寫本調 std），
   例「展覽館」。引擎命中後同 wordId 由階段 1 算出實際音。
3. **標準音的預期值＝辭典對這個詞本身的讀音**，不是「引擎對子詞的推算」。
   引擎對 `{}` 詞只認得有存 std 的子詞，會挑到跨在中間的錯誤子詞（「主觀主義」的「主觀」沒存 std 被跳過，
   反而挑中「觀主」ㄍㄨㄢˋ）。所以建置用引擎實測：推算不出辭典讀音的詞一律存明確的 std。
   判斷新舊讀音誰對時，**拿教育部官方原始檔比對**（2026-11-29 的重構中，我曾憑印象判斷「一巴掌」的子詞推算才對，結果官方正好相反）。
4. **輕聲符號 `˙`**：moedict 置於音節**前**（˙ㄉㄜ），本資料庫規範置於**末尾**（ㄉㄜ˙），抽取時已正規化。
5. **兒化**：moedict 把兒化的空格一律放在陣列最後，逐字對應會錯位（「今兒個」的「兒」被標成 ㄍㄜ˙），`build:base` 已校正。
   台灣口語不做兒化併音：標準音保留教育部寫法，俗讀拆開念、「兒」念 ㄦ˙（`erhua` 規則）；詞庫外單獨的「兒」也念 ㄦ˙，
   詞內的「兒」（兒童、女兒）維持 ㄦˊ。
6. **斷詞是「全段最長詞優先、同長取最左」**：兩個等長的候選詞，左邊的會贏。
   - 冷僻古義詞搶斷常見句構時（「了當」搶「擺滿了｜當季」），用 `exclude` 剔除；含它的長詞（直截了當）各自保有 std。
   - 但剔除前要想想剔除後會怎麼切：「不便宜」剔除後會變成「不便＋宜」，所以改用 `add` 直接指定讀音。
7. **`{}` 的語義**：「讀音可由引擎推算」。引擎命中 `{}` 後，對每個字位置先找含該位置最長、有 std 的子詞，
   沒有才退到字 primary。這個退回**只影響注音值，不影響詞邊界**：整個 `{}` 詞仍是單一 wordId。
8. **`std` 是教育部標準音、不該被人為改動**：俗讀差異一律放 `folk`。曾誤設計過把整批詞的 std 改寫成俗讀的機制，已撤銷。
   使用者要求某個讀音時，若與教育部不同，放在俗讀（例「校尉」俗讀 ㄒㄧㄠˋ、標準音維持 ㄐㄧㄠˋ）。
9. **`sandhi: false`**：少數詞（如「喔喲」folk=ㄛˇㄧㄡˇ）的讀音是實際音，不再套三聲連讀；寫在 `words.json` 的 `folk.sandhi`，
   這類詞一律存明確條目、精簡時也不會刪掉。
10. **fromWordStd 仍參與變調**：moedict 詞 std 多為本調（如「就得」std=ㄐㄧㄡˋ ㄉㄟˇ），「你就得走」的「得」仍要變二聲。
    只有 `noSandhi`（`sandhi: false`）才真正跳過。
11. **舊流程（2026-11-29 前）的教訓**：詞級俗讀整筆覆蓋、處理順序影響結果、審定表兼任 primary 來源、原地改寫中間檔、
    判斷存法時用的切詞方式與引擎不同。新流程的設計就是為了根除這些問題：逐字決定、不原地改寫、用引擎實測、最後驗證。
    **不要為了方便重新引入這些捷徑。**

## 程式風格（沿用使用者全域偏好）

- ESM 語法、PNPM 套件管理。
- 字串用雙引號 `"`、每行結尾保留 `;`。
- 縮排用 **tab**（JSON 輸出也用 tab，見現有腳本的 `JSON.stringify(obj, null, "\t")`）。
- 註解用中文。
- 第三方套件 / 新 Web API 的型別盡量用現成的，勿自行宣告。
