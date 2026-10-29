# 個人資產一體化工作台 (Personal Asset Workbench)

[![Version](https://img.shields.io/badge/version-v2.1.0-blue.svg)](file:///c:/person/Me/Money/person_dashboard/design_spec.md)
[![Test Passing](https://img.shields.io/badge/core__tests-15%2F15%20passed-success.svg)](file:///c:/person/Me/Money/person_dashboard/tests/test_workbench_engine.js)
[![Encoding](https://img.shields.io/badge/encoding-UTF--8%20with%20BOM-orange.svg)](#8-開發與編碼規範-development-guidelines)
[![License](https://img.shields.io/badge/license-Private%20Personal-lightgrey.svg)]()

> **專業級地端個人資產管理終端 ＋ 手機雲端雙向戰情室**：結合金融級 FIFO 會計庫存沖銷引擎、現代化極簡暗黑玻璃擬態單頁應用 (SPA)、地端原生 Node.js 微服務，以及基於 Google Apps Script (GAS) 的手機端無伺服器雙向同步中繼站。在 100% 保留地端磁碟最高隱私與券商對帳單級演算法的同時，讓您外出隨時用手機查看最新總資產損益，並隨手記錄日常生活收支。

---

## 📑 目錄

0. [🚀 v2.1 系統升級與模組化演進規劃書 (Roadmap)](docs/SYSTEM_UPGRADE_ROADMAP_V2.1.md)
1. [專案簡介與核心價值](#1-專案簡介與核心價值)
2. [系統架構與運作原理](#2-系統架構與運作原理)
3. [六大業務視圖與手機端戰情室](#3-六大業務視圖與手機端戰情室)
4. [金融計算引擎規格 (Financial Engine Spec)](#4-金融計算引擎規格-financial-engine-spec)
5. [目錄結構說明 (Repository Structure)](#5-目錄結構說明-repository-structure)
6. [快速啟動指南 (Quick Start)](#6-快速啟動指南-quick-start)
7. [測試與品質保證 (Quality Assurance)](#7-測試與品質保證-quality-assurance)
8. [開發與編碼規範 (Development Guidelines)](#8-開發與編碼規範-development-guidelines)

---

## 1. 專案簡介與核心價值

在傳統個人財務管理中，常見的痛點包括：

- 依靠零散 Excel / CSV 試算表，缺乏先進先出 (FIFO) 庫存批次追蹤，歷史賣出真實獲利難以回溯。
- 銀行帳戶、即期信用卡負債、日常生活開銷與股票現值彼此割裂，無法掌握真正的「流動性防守縱深」。
- 市面記帳軟體多需上傳雲端，涉及高度隱私的個人資產數據有外洩風險，且無法精準對齊證券對帳單。
- 在外臨時消費想記帳，但又不想將完整的交易隱私全盤託管在第三方雲端平台。

**個人資產一體化工作台**徹底解決了上述問題：

* 🛡️ **100% 離線隱私優先**：財務核心資料均儲存在本地端檔案 (`assets_data.json`)，無任何第三方商業資料庫帳號或月租訂閱費。
* 📱 **手機雲端雙向同調 (v2.1 新增)**：透過 Google Apps Script 建立專屬私有中繼站，外出手機一秒開網址查資產（支援 FaceID/指紋解鎖），隨手記帳自動暫存，電腦啟動/存檔時全自動雙向拉取與回推！
* ⚡ **極致輕量與流暢體驗**：基於 Vanilla HTML5 + CSS3 + 原生 JavaScript 打造，解耦為 7 大視圖類別，無重型框架負擔，一秒瞬間啟動。
* 📈 **券商對帳單級精度**：內建台股標準手續費低消折讓、證交稅試算、零股手續費整數分攤演算法（如訊芯-KY 測試案例），損益試算與真實券商 APP 100% 一致。
* 🔄 **股票與銀行雙向一體化連動**：買賣交割款自動扣入指定交割銀行戶，現金股利自動入帳，天天記帳動態增減存款餘額。
* 🌐 **智慧行情整合**：地端微服務無縫介接台灣證券交易所 (TWSE) 公開行情，隨時一鍵更新最新未實現損益。

---

## 2. 系統架構與運作原理

本系統採用標準的**「三層解耦 ＋ 雲端佇列中繼」混合架構 (Hybrid Decoupled Queue Architecture)**：

```text
┌────────────────────────────────────────────────────────────────────────┐
│                   【展示與互動層】 Presentation Tier                     │
│  workbench.html ＋ workbench-app.js ＋ js/views/*.js (6 大獨立視圖 SPA)  │
│  ├─ 總覽戰情 (OverviewView)           ├─ 股票持倉 (HoldingsView)        │
│  ├─ 交易紀錄 (HistoryView)            ├─ 銀行資產 (BankView)            │
│  ├─ 已實現損益 (PnLView)              ├─ 天天記帳 (DailyLedgerView)     │
│  └─ 全功能多模態抽屜 (DrawerView)     └─ [☁️ 手機同步] 雙向同調視窗     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ 事件驅動 / DOM 雙向渲染
┌───────────────────────────────────▼────────────────────────────────────┐
│                 【金融計算核心引擎層】 Core Engine Tier                   │
│  workbench-engine.js (無 DOM 純邏輯運算 / 15 大單元測試 100% 覆蓋)        │
│  ├─ FIFO 先進先出庫存沖銷與損益撮合     ├─ 券商標準整數分攤 (低消/稅率/零股) │
│  ├─ 歷史任意基準日月末估值回溯推算     ├─ 實質流動性防守縱深與破防警戒運算   │
│  ├─ 銀行專款排除 (includeInTotal)      ├─ 股票買賣/反向沖銷/股息自動扣入帳   │
│  └─ 週期性固定收支自動排程試算         └─ 最新手機鏡像封裝 (Mirror Builder)  │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ 300ms 本地防抖 ＋ 1.5s 背景自動雲端推播
┌───────────────────────────────────▼────────────────────────────────────┐
│                    【資料與持久化層】 Data & Service Tier                 │
│  1. 地端 IndexedDB 快取 (AssetWorkbenchDB) ──> 支援離線極速秒開          │
│  2. 原生 Node.js 微服務 (server.js:8080)                                │
│     ├─ TWSE 證交所即時現價與歷史收盤價 API 轉接                         │
│     ├─ POST /api/save-all-data ──> 原子化寫入磁碟 (含 .backup.json)     │
│     ├─ GET /api/snapshots/list & detail ──> 時光機歷史快照查閱與還原    │
│     ├─ POST /api/cloud-sync/execute ──> 雙向拉取記帳並回推最新鏡像      │
│     └─ 30 分鐘無心跳網頁閒置自動休眠防護                                │
│  3. 單一真理來源 (Single Source of Truth): assets_data.json (UTF-8 BOM)│
└───────────────────────────────────▲────────────────────────────────────┘
                                    │ HTTPS 雙向佇列 API (Sync Token 防護)
┌───────────────────────────────────▼────────────────────────────────────┐
│           ☁️ 手機雲端中繼站 (Google Apps Script + Google Sheets)        │
│  1. 分頁 [DashboardMirror] ──> 儲存最新總資產、各銀行餘額與股票持倉快照 │
│  2. 分頁 [LedgerInbox]     ──> 暫存手機隨手記帳 (待電腦同調佇列)        │
│  3. 手機 Web App (mobile/index.html) ──> FaceID/PIN 解鎖，秒查戰情與記帳│
└────────────────────────────────────────────────────────────────────────┘
```

### 核心運作機制解密

1. **單一資料來源 ＋ 雙重持久化 (Dual Persistence Sync)**：
   - 應用程式啟動時，優先由 IndexedDB 讀取快取迅速呈現介面，背景同步獲取伺服器端 [assets_data.json](file:///c:/person/Me/Money/person_dashboard/assets_data.json) 最新快照進行校準。
   - 使用者編輯帳戶、記帳或新增交易時，前端觸發 300ms 自動防抖存檔至 IndexedDB，並透過後端 `/api/save-all-data` 端點，採用 `.tmp` 暫存檔與原子性替換寫入實體磁碟，同時自動生成 `assets_data.backup.json` 備份檔。
2. **存檔自動防抖背景推播 (Debounced Auto Push)**：
   - 當電腦端有任何資料變更（買賣股票、記帳、修改銀行存款或更新現價），後端微服務在 1.5 秒防抖後**全自動在背景推送最新鏡像至 Google 試算表**，使用者完全不需手動點擊同步。
3. **純粹的計算解耦 (Decoupled Engine)**：
   - [workbench-engine.js](file:///c:/person/Me/Money/person_dashboard/js/core/workbench-engine.js) 為純 JavaScript 類別，不依賴任何瀏覽器 DOM 物件或第三方套件，兼具極高的運算效能與 15 項自動化單元測試覆蓋能力。
4. **手機離線容錯與防衝突 (Conflict-Free Inbox Queue)**：
   - 手機記帳寫入獨立的 `LedgerInbox` 佇列，電腦拉取時依唯一的 UUID 逐筆核對並寫入本地流水帳，徹底杜絕分散式環境中的資料覆蓋衝突。

---

## 3. 六大業務視圖與手機端戰情室

工作台採用現代化全寬度單頁應用 (SPA) 佈局，頂部導航列提供 6 大專業視圖一鍵切換，並附帶手機專屬戰情室：

### 1️⃣ 總覽儀表板 (`#view-overview`)
* **淨資產圓環看板**：採用 Chart.js 甜甜圈圖，中心清晰呈現「總資產淨值」，並外環動態展現「純存款」與「股票持股市值」配比。
* **🛡️ 財務安全防守線（水庫防守覆蓋模型）**：
  - 揭露「實質可用流動現金」、「信用卡應繳負債」與「流動負債比率」。
  - **正常充足時**：藍色條顯示扣除即期負債後的實質安全厚度，紅色條顯示負債侵蝕率。
  - **超額負債赤字時**：藍色水位自動歸零 (`0.0% 防線遭擊穿`)，整條滿載深紅警戒條 (`100.0% 超額負債`)，並觸發動態破防警戒評語。
* **⚔️ 年度戰果看板**：
  - 支援智慧年份動態錨定與隨時切換（如切換 2025、2026 年度）。
  - 精準彙總當年度「淨資產增長」、「已實現平倉獲利」與「平倉戰績勝率（幾勝幾負）」。
* **月度結算時序膠囊總表**：
  - 支援 6M / 1Y / 3Y / ALL 歷史區間快速切換。
  - 自動依歷史基準日推算 FIFO 庫存市值，支援手動覆寫 (`isManualOverride`) 與優先保護機制。

### 2️⃣ 股票持倉頁面 (`#view-stock`)
* **3 大持倉核心 KPI**：即時呈現「持股市值」、「投入總成本」與「帳面未實現損益」（遵循台灣證券習慣：**紅色獲利賺、綠色虧損賠**）。
* **雙直欄獨立排版**：明細表獨立呈現「成本均價 / 最新現價」與「投入總成本 / 持股市值」，排版緊湊大氣。
* **雙維度對稱排序**：
  - 金額維度：📈 未實現損益 (由大到小) ｜ 📉 未實現損益 (由小到大)
  - 投報效率：🚀 報酬率 (由高到低) ｜ 🪂 報酬率 (由低到高)
* **⚡ 一鍵更新現價**：透過地端微服務向證交所 API 批次抓取最新成交市價，重新計算未實現損益。

### 3️⃣ 交易紀錄頁面 (`#view-history`)
* **金流摩擦成本看板**：彙整累計買入、累計賣出、手續費總和、證交稅總和與總摩擦成本率。
* **標籤與按鈕規範**：
  - 買賣方向標籤：**🔴 買入 (紅底)**、**🟢 賣出 (綠底)**。
  - 操作列絕對齊平：`🗑️ 刪除` 與 `✏️ 編輯` 垂直方向 100% 絕對齊平，徹底消除視覺鋸齒感。
  - 快速直達穿透：賣出單提供 `🔍 查平倉`，買入在庫單提供 `📦 庫存` 跳轉。

### 4️⃣ 銀行資產頁面 (`#view-bank`)
* **流動資金監控**：即時彙總各銀行帳戶、外幣帳戶與信用卡負債餘額。
* **專款帳戶排除 (includeInTotal)**：支援將保險金、專款備用金標記為不計入流動總額，全域精確聯動排除。

### 5️⃣ 已實現損益頁面 (`#view-pnl`)
* **券商級歷史平倉回溯**：每一筆平倉均詳載賣出單號、對應買入批次、持有天數與真實淨獲利。
* **個股獲利貢獻分佈**：圓餅圖視覺化展現各標的之累積已實現損益比重。

### 6️⃣ 天天記帳頁面 (`#view-daily`)
* **日常生活收支流水**：分類記錄每日餐飲、交通、居家等開銷，支援帳戶互轉。
* **固定收支自動排程**：週期性房租、薪資、保險費自動提醒與入帳。

### 📱 手機雲端戰情室 (`mobile/`)
* **原生級 PWA 體驗**：支援 iOS Safari「加入主畫面」與 Android Chrome「加到主螢幕」，全螢幕無框開啟。
* **安全生物辨識**：支援 iOS FaceID / Android 指紋辨識鑰匙圈與 6 位數 PIN 碼，免繁瑣輸入。
* **防窺遮罩模式**：右上角一鍵隱藏敏感金額 (`NT$ ******`)，通勤場合防窺首選。
* **浮動隨手記帳 (FAB ➕)**：大按鈕觸控彈窗，10 秒內快速記錄支出、選擇扣款銀行並送入待同調收件匣。

---

## 4. 金融計算引擎規格 (Financial Engine Spec)

詳細會計演算法與業務邊界規範，請參閱：  
👉 **[完整系統設計規格書 (design_spec.md)](file:///c:/person/Me/Money/person_dashboard/design_spec.md)**  
👉 **[手機雲端雙向同調架構規範 (docs/CLOUD_SYNC_DESIGN.md)](file:///c:/person/Me/Money/person_dashboard/docs/CLOUD_SYNC_DESIGN.md)**

---

## 5. 目錄結構說明 (Repository Structure)

```text
person_dashboard/
├── .gitignore                  # Git 忽略規則 (排除暫存、日誌與編輯器設定)
├── README.md                   # 專案總說明文件 (v2.1.0)
├── design_spec.md              # 系統架構規格書與完整決策紀錄
├── assets_data.json            # 核心資料庫 (單一真理來源，UTF-8 with BOM)
├── assets_data.backup.json     # 原子儲存安全自動備份檔
├── cloud_sync_config.json      # 手機雲端同步金鑰與網址組態
├── account_list.txt            # 銀行帳戶預設種子名單
├── stock_list.txt              # 股票標的預設種子名單
├── Start-Workbench.exe         # 原生極簡微型啟動器 (100% 零黑視窗背景載入)
├── Start-Workbench.cs          # 啟動器 C# 原始碼 (開源安全透明)
├── build-launcher.ps1          # 啟動器一鍵編譯腳本 (使用 Windows 內建 csc.exe)
├── Start-Workbench.bat         # 備用命令列啟動批次檔
├── Stop-Workbench.bat          # 一鍵停止背景服務釋放 Port 8080
├── server.js                   # 原生 Node.js 地端微服務 (含自動雲端推播與 5 分鐘心跳休眠)
├── workbench.html              # 主工作台單頁應用 (SPA 骨架佈局，含手機同步彈窗)
│
├── mobile/                     # 📱 手機雲端中繼套件 (Google Apps Script 無伺服器端)
│   ├── Code.gs                 # GAS 核心後端 (雙向佇列、PIN 驗證與 REST API)
│   ├── index.html              # 手機戰情室一體化前端 (已內嵌 CSS/JS，防呆免拆檔)
│   ├── preview.html            # 本機單檔極速體驗版 (雙擊瀏覽器直接免部署預覽)
│   ├── DEPLOY.md               # 兩步驟極速部署指南
│   ├── css.html                # 模組化樣式原始碼 (暗黑玻璃擬態)
│   └── js.html                 # 模組化邏輯原始碼 (生物辨識與記帳佇列)
│
├── css/
│   └── workbench.css           # 現代暗黑玻璃擬態設計系統 (CSS 變數、Flexbox、Grid)
│
├── js/
│   ├── workbench-app.js        # 前端主控制器 (資料載入、視圖分發、雲端同步控制)
│   ├── core/
│   │   ├── workbench-engine.js # 純金融核心計算引擎 (FIFO、稅費、歷史回溯、鏡像打包)
│   │   ├── cloud-sync-service.js # 雲端手機雙向同步核心服務 (防重入鎖、HTTPS 302 跟隨)
│   │   ├── storage-service.js  # 本地 IndexedDB 快取與持久化服務
│   │   └── data-converter.js   # 歷史 CSV 與資料模型轉換工具
│   └── views/
│       ├── overview-view.js    # 視圖 1: 總覽戰情、水庫模型、月度結算總表
│       ├── holdings-view.js    # 視圖 2: 股票在庫持倉、未實現損益、即時行情
│       ├── history-view.js     # 視圖 3: 歷史交易明細、金流摩擦成本
│       ├── bank-view.js        # 視圖 4: 銀行資產配置、專款帳戶管理
│       ├── pnl-view.js         # 視圖 5: 已實現平倉損益大表、獲利貢獻圓餅圖
│       ├── daily-ledger-view.js# 視圖 6: 天天日常收支記帳、週期排程
│       └── drawer-view.js      # 全域模態滑出抽屜、自選池、常用清單管理
│
├── docs/                       # 專案規範與架構文檔
│   ├── CLOUD_SYNC_DESIGN.md    # 手機雲端雙向同步系統設計規範 (雙工作表佇列模式)
│   └── SYSTEM_OPTIMIZATION_ROADMAP.md # 系統完備度評估與未來優化藍圖
│
├── tests/                      # 自動化測試套件 (15 項 100% 通過)
│   ├── test_workbench_engine.js# 14 大金融運算核心自動化單元測試
│   └── test_cloud_sync.js      # 雲端手機雙向同調單元測試
│
└── archive/                    # 歷史舊系統與舊藍圖封存歸檔
    └── legacy_system/          # 舊版 PowerShell 模組、早期優化藍圖與舊選單
```

---

## 6. 快速啟動指南 (Quick Start)

### 環境需求

* **作業系統**：Windows 10 / 11（繁體中文環境）
* **執行環境**：Node.js v16.0.0 以上

### 一鍵啟動電腦端工作台

* **🚀 日常極簡無痕啟動（推薦）**：
  直接雙擊專案根目錄的 **`Start-Workbench.exe`**。完全不彈出黑底命令提示字元視窗，純背景喚醒 Node.js 並自動開啟預設瀏覽器（若需重新編譯可執行 `build-launcher.ps1`）。
* **⚡ 備用命令列啟動**：
  雙擊 **`Start-Workbench.bat`**。
* **🛑 自動優雅休眠與手動停止**：
  * **自動休眠**：關閉所有工作台網頁分頁後，背景伺服器若超過 **5 分鐘**未收到前端心跳續約，將自動釋放 Port 8080 並安全退出。
  * **手動停止**：隨時點擊 **`Stop-Workbench.bat`** 立即強制關閉。

瀏覽器預設訪問位址：  
👉 **`http://127.0.0.1:8080/workbench.html`**

### 手機端戰情室啟用

1. **本機單檔免部署體驗**：
   直接以瀏覽器開啟 [`mobile/preview.html`](file:///c:/person/Me/Money/person_dashboard/mobile/preview.html)，預設 PIN 碼 `888888` 即可進入體驗。
2. **正式發布至手機**：
   請依照 [`mobile/DEPLOY.md`](file:///c:/person/Me/Money/person_dashboard/mobile/DEPLOY.md) 的兩步驟，將 `Code.gs` 與 `index.html` 貼入 Google 試算表的 Apps Script 並發布為 Web App（誰可以存取設定為「所有人」）。
3. **建立雙向連線**：
   在電腦端工作台導覽列點擊 **「☁️ 手機同步」**，貼上 Web App 網址後點擊「立即雙向同步」。此後電腦有任何存檔，系統將全自動背景推播至手機！

---

## 7. 測試與品質保證 (Quality Assurance)

本系統具備完備的自動化金融與同調單元測試，執行方式：

```bash
# 執行金融核心 14 項測試
node tests/test_workbench_engine.js

# 執行雲端手機雙向同步測試
node tests/test_cloud_sync.js
```

測試涵蓋 **15 大關鍵金融、資料模型與分散式同步場景**（全數 100% 通過）：

- ✅ [測試 1] 手續費低消 ($20) 與證交稅 ($0.3\%$) 試算
- ✅ [測試 2] FIFO 先進先出批次庫存與平倉損益精準撮合
- ✅ [測試 3] 超賣防護 (Oversell Prevention) 例外攔截
- ✅ [測試 4] assets_data.json 結構與聚合計標一致性驗證
- ✅ [測試 5] 歷史基準日持股回溯與月末市值推算
- ✅ [測試 6] 實際交割扣款金額手動覆寫防錯機制
- ✅ [測試 7] 外幣股票匯率折算與歷史月末估值
- ✅ [測試 8] 月度資產結算總表與手動微調 (`isManualOverride`) 優先權保護
- ✅ [測試 9] 結算時序膠囊切片 (6M / 1Y / 3Y / ALL) 與動態成長試算
- ✅ [測試 10] 券商對帳單標準整數分攤模式（訊芯-KY 零股尾數結轉對齊）
- ✅ [測試 11] 銀行專款與不計入總額帳戶排除驗證 (`includeInTotal: false`)
- ✅ [測試 12] 週期性固定收支排程與月度預算試算邏輯
- ✅ [測試 13] 資料庫時光機快照引擎、防護還原與自動滾動清理驗證
- ✅ [測試 14] 股票交易交割扣款、反向沖銷與現金股利模組驗證
- ✅ [測試 15] 雲端手機雙向同步引擎、鏡像數據結構與原子寫入驗證

---

## 8. 開發與編碼規範 (Development Guidelines)

參與維護與修改本系統時，必須嚴格遵守以下開發守則：

1. **檔案編碼強制規範**：
   - 所有的 `.html`、`.js`、`.json`、`.md`、`.ps1` 檔案**強制採用 UTF-8 with BOM (Byte Order Mark)** 編碼儲存。
   - 【絕對禁止】使用無 BOM 的 UTF-8，以防止 Windows PowerShell 5.1 解析繁體中文字串時發生語法報錯或亂碼。
2. **版本控制規範**：
   - Git 提交訊息（Commit Message）一律統一使用清楚明瞭的**繁體中文**描述變更目的（例如：`feat: 新增手機雲端雙向同步功能`、`文檔: 更新 README.md 至 v2.1.0`）。
3. **純粹無外部框架原則**：
   - 前端堅持使用原生 Vanilla HTML/CSS/JS，保持輕盈秒開特性。
   - 第三方視覺庫僅採用已地端化的 [Chart.js](https://www.chartjs.org/)，不任意引進龐大套件袱包。
4. **金融資料修改三不原則**：
   - 嚴禁直接在 UI 層計算複雜損益，所有商業會計邏輯必須收斂於 `WorkbenchEngine`。
   - 任何改動不得破壞歷史快照與 15 大單元測試套件的正確性。
