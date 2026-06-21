# zhuyin-tw-data

台灣繁體中文**注音**資料庫——語言無關（language-agnostic）的字音與詞彙注音資料，
設計成可被機械式編譯成任何程式語言的套件。

> 本資料庫**只處理注音**，不含拼音。專為「在中文字旁標注注音」這類需求而生，
> 並特別著重**破音字**與**台灣標準音 / 俗讀音**的差異。

## 為什麼做這個

現有的中文注音 / 拼音函式庫多以簡體語境的字表與詞表為基礎，
對台灣繁體的**教育部標準音**覆蓋不足，也缺少**台灣俗讀音**（正音 vs 俗讀）的區分。
本專案以教育部《重編國語辭典修訂本》為權威來源，建立乾淨、可重建、可擴充的注音資料庫。

## 最終產物（消費端只需要這兩個檔）

| 檔案 | 內容 |
|------|------|
| `data/characters.json` | 每個繁體單字的讀音（破音字含多筆），含標準音 `std` 與選填俗讀音 `folk` |
| `data/words.json` | 詞彙的逐字讀音；可推算的詞以 `{}` 表示（消費端用字本調 + 變調規則自行算） |

每筆讀音都有 `std`（教育部標準音），可選填 `folk`（台灣俗讀音）；
缺 `folk` 時消費端視為等於 `std`。完整格式見 [SCHEMA.md](./SCHEMA.md)、
變調規則見 [RULES.md](./RULES.md)。

**目前涵蓋**：9,911 字、148,870 詞（其中約 73% 詞讀音可推算、省略 `std`），
含 27 字 + 46 詞的 folk 俗讀音差異。

## 建置流程

```bash
pnpm install
pnpm run fetch                  # 下載 moedict-data 主檔 + 教育部官方檔
pnpm run build                  # 從 moedict 抽取，產生 data/characters.json / words.json
pnpm run build-folk-overrides   # 由已審定的 review/*.json 產生 build/folk-overrides.json
pnpm run merge-folk             # 合併俗讀音差異進主檔 data/
```

主檔可隨時由 `build` 從來源乾淨重建；folk 是獨立維護、最後疊加的一層。
`build/folk-overrides.json` 是建置中間檔（已 gitignore），消費端用不到。

若要從零重新審定俗讀音，跑 `pnpm run folk-candidates` / `pnpm run folk2-candidates`
重生候選表，再用 `pnpm run review` 啟動審核網頁。詳見 [CLAUDE.md](./CLAUDE.md)。

## 資料來源與授權

- **字音來源**：[g0v/moedict-data](https://github.com/g0v/moedict-data)
  與教育部官方《重編國語辭典修訂本》原始檔。教育部明示其授權**允許「格式轉換及後續應用」**，
  g0v 的編輯著作以 CC0 釋出。
- 本專案產出的資料庫以 **CC BY 4.0** 釋出，使用時請標示來源（教育部辭典與本專案）。
- 俗讀音差異與詞彙連讀為本專案另行整理。

詳見 [LICENSE](./LICENSE)。
