# 個人資產一體化工作台 (Personal Asset Workbench)

[![Version](https://img.shields.io/badge/version-v2.5.0-blue.svg)](docs/SYSTEM_DESIGN_SPEC_V2.5_MOBILE_CASH_RECONCILE.md)
[![Test Passing](https://img.shields.io/badge/core__tests-20%2F20%20passed-success.svg)](tests/test_workbench_engine.js)
[![Encoding](https://img.shields.io/badge/encoding-UTF--8%20with%20BOM-orange.svg)](#8-開發與編碼規範-development-guidelines)
[![License](https://img.shields.io/badge/license-Private%20Personal-lightgrey.svg)]()

> **專業級地端個人資產管理終端 ＋ 手機雲端雙向戰情室**：結合金融級 FIFO 會計庫存沖銷引擎、現代化極簡暗黑玻璃擬態單頁應用 (SPA)、地端原生 Node.js 微服務，以及基於 Firebase Firestore ＋ IndexedDB 離線出件箱的手機端雙向同步中繼站。在 100% 保留地端磁碟最高隱私與券商對帳單級演算法的同時，外出隨時以手機查看最新資產損益、隨手記帳，並透過 3 秒極速現金盤點自動抹平零碎雜支差額。

---

## 📑 目錄

0. [🚀 系統升級規格書總覽 (Roadmap & Specifications)](#0-系統升級規格書總覽)
1. [專案簡介與核心價值](#1-專案簡介與核心價值)
2. [系統架構與運作原理](#2-系統架構與運作原理)
3. [核心視圖與手機端 PWA 戰情室](#3-核心視圖與手機端-pwa-戰情室)
4. [全域標準分類體系 (CategoryConstants)](#4-全域標準分類體系-categoryconstants)
5. [現金管理哲學與 3 秒盤點 SOP](#5-現金管理哲學與-3-秒盤點-sop)
6. [金融計算引擎規格 (Financial Engine 20 大測試)](#6-金融計算引擎規格-financial-engine-20-大測試)
7. [目錄結構說明 (Repository Structure)](#7-目錄結構說明-repository-structure)
8. [快速啟動指南 (Quick Start)](#8-快速啟動指南-quick-start)
9. [開發與編碼規範 (Development Guidelines)](#9-開發與編碼規範-development-guidelines)

---

## 0. 系統升級規格書總覽

本系統歷經多次重大演進，所有架構設計均完整持久化收錄於 `docs/`：

* 📘 [**v2.1 系統升級藍圖 (Roadmap)**](docs/SYSTEM_UPGRADE_ROADMAP_V2.1.md)：介面淨化、手機雙向撤回同調與信用卡分期雙軌隔離。
* 📘 [**v2.2 資產核心戰情室 (Asset-Centric)**](docs/SYSTEM_DESIGN_SPEC_V2.2_ASSET_CENTRIC.md)：流動性水位防禦、持股佔比重構與天天記帳互動穿透。
* 📘 [**v2.3 信用卡分期備忘錄 (Installment Pool)**](docs/SYSTEM_DESIGN_SPEC_V2.3_DAILY_LEDGER_AND_INSTALLMENT.md)：3 籃帳單切分、分期期數追蹤與防跳票警示。
* 📘 [**v2.4 全域標準分類體系 (Category Unification)**](docs/SYSTEM_DESIGN_SPEC_V2.4_CATEGORY_UNIFICATION.md)：手機與電腦 4 字標準統一、新增運動健身、既有資料平滑映射。
* 📘 [**v2.5 手機端 PWA 現金快速盤點 (Mobile Cash Reconcile)**](docs/SYSTEM_DESIGN_SPEC_V2.5_MOBILE_CASH_RECONCILE.md)：半屏滑出抽屜、零延遲鏡像校準、自動平衡零碎開銷。

---

## 1. 專案簡介與核心價值

在傳統個人財務管理中，常見的痛點包括：

- 依靠零散 Excel / CSV 試算表，缺乏先進先出 (FIFO) 庫存批次追蹤，歷史賣出真實獲利難以回溯。
- 銀行帳戶、即期信用卡負債、日常生活開銷與股票現值彼此割裂，無法掌握真正的「流動性防守縱深」。
- 市面記帳軟體多需上傳雲端，涉及高度隱私的個人資產數據有外洩風險，且無法精準對齊證券對帳單。
- 現金領出後，因大量 30~50 元零星消費（飲料、小吃、停車）漏記，導致後期帳面嚴重失真、心力交瘁。

**個人資產一體化工作台**徹底解決了上述問題：

* 🛡️ **100% 離線隱私優先**：財務核心資料均儲存在本地端檔案 (`assets_data.json`)，無任何第三方商業資料庫帳號或月租訂閱費。
* 📱 **手機 PWA 雲端雙向同調**：外出手機一秒開網址查資產（支援 FaceID/指紋解鎖），隨手記帳自動暫存，電腦啟動/存檔時全自動雙向拉取與回推！
* ⚡ **極致輕量與流暢體驗**：基於 Vanilla HTML5 + CSS3 + 原生 JavaScript 打造，解耦為 7 大視圖模組，無重型框架負擔，一秒瞬間啟動。
* 📈 **券商對帳單級精度**：內建台股標準手續費低消折讓、證交稅試算、零股手續費整數分攤演算法（如訊芯-KY 測試案例），損益試算與真實券商 APP 100% 一致。
* 🔄 **股票與銀行雙向一體化連動**：買賣交割款自動扣入指定交割銀行戶，現金股利自動入帳，天天記帳動態增減存款餘額。
* ⚖️ **手機端 3 秒現金皮夾快速盤點**：出門在外翻開皮夾輸入現鈔，一鍵自動將零錢差額補齊抹平，數字永遠精準對齊。

---

## 2. 系統架構與運作原理

本系統採用標準的**「三層解耦 ＋ 雲端佇列中繼」混合架構 (Hybrid Decoupled Queue Architecture)**：

```text
┌────────────────────────────────────────────────────────────────────────┐
│                   【展示與互動層】 Presentation Tier                     │
│  workbench.html ＋ workbench-app.js ＋ js/views/*.js (7 大獨立視圖 SPA)  │
│  ├─ 總覽戰情 (OverviewView)           ├─ 股票持倉 (HoldingsView)        │
│  ├─ 交易紀錄 (HistoryView)            ├─ 銀行資產 (BankView)            │
│  ├─ 已實現損益 (PnLView)              ├─ 天天記帳 (DailyLedgerView)     │
│  └─ 全功能多模態抽屜 (DrawerView)     └─ [☁️ 手機同步] 雙向同調視窗     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ 事件驅動 / DOM 雙向渲染
┌───────────────────────────────────▼────────────────────────────────────┐
│                 【金融計算核心引擎層】 Core Engine Tier                   │
│  category-constants.js ＋ workbench-engine.js (20 大單元測試 100% 通過)│
│  ├─ 全域收支與轉帳標準分類定義         ├─ 歷史舊資料自動平滑遷移映射     │
│  ├─ FIFO 先進先出庫存沖銷與損益撮合     ├─ 券商標準整數分攤 (低消/稅率/零股) │
│  ├─ 歷史任意基準日月末估值回溯推算     ├─ 實質流動性防守縱深與破防警戒運算   │
│  ├─ 銀行專款排除 (includeInTotal)      ├─ 股票買賣/反向沖銷/股息自動扣入帳   │
│  ├─ 信用卡分期備忘錄雙軌隔離池         ├─ 週期性固定收支自動排程試算         │
│  └─ 現金盤點差額試算與自動平衡記帳     └─ 最新手機鏡像封裝 (Mirror Builder)  │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ 300ms 本地防抖 ＋ 1.5s 背景自動雲端推播
┌───────────────────────────────────▼────────────────────────────────────┐
│                    【資料與持久化層】 Data & Service Tier                 │
│  1. 地端 IndexedDB 快取 (AssetWorkbenchDB) ──> 支援離線極速秒開          │
│  2. 原生 Node.js 微服務 (server.js:8080)                                │
│     ├─ TWSE 證交所即時現價 API 轉接                                     │
│     ├─ POST /api/save-all-data ──> 原子化寫入磁碟 (含 UTF-8 with BOM)   │
│     ├─ GET /api/snapshots/list & detail ──> 時光機歷史快照查閱與還原    │
│     ├─ POST /api/cloud-sync/execute ──> 雙向拉取記帳並回推最新鏡像      │
│     └─ 30 分鐘無心跳網頁閒置自動休眠防護                                │
│  3. 單一真理來源 (Single Source of Truth): assets_data.json (UTF-8 BOM)│
└───────────────────────────────────▲────────────────────────────────────┘
                                    │ Firebase Firestore 即時雙向佇列 (Sync Token)
┌───────────────────────────────────┴────────────────────────────────────┐
│                【手機端行動戰情室】 Mobile PWA Tier (v2.5)              │
│  mobile/index.html (Vanilla SPA ＋ PWA 離線支援 ＋ FaceID/PIN 鎖定)     │
│  ├─ 快速記帳 (含時段智慧推薦)          ├─ 3 秒現金皮夾快速盤點           │
│  ├─ 當月流水即時查閱與撤回             ├─ 個人總資產/持股市值隨身戰情   │
│  └─ IndexedDB Outbox 離線出件箱        └─ 零延遲本地鏡像餘額即刻校準     │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 核心視圖與手機端 PWA 戰情室

### 1. 總覽戰情室 (OverviewView)
* **核心 KPI 看板**：總資產淨值、實質純存款、持股市值、未實現總損益。
* **資產配置比例**：動態甜甜圈圓餅圖（存款 vs 股票市值）。
* **全幅資產趨勢曲線**：支援 6M / 1Y / 3Y / ALL 時序膠囊切換。
* **月度資產結算總表**：月末基準日資產快照，支援手動覆寫校準與歷史展開。

### 2. 銀行資產庫 (BankView)
* **帳戶分類**：活存、證券交割戶、外幣存款、信用卡即期負債。
* **專款排除 (includeInTotal)**：支援設定不計入總額之特定專戶。
* **防跳票安全水位警示**：動態預測信用卡扣款後的流動性防守縱深。

### 3. 股票持倉庫 (HoldingsView)
* **FIFO 先進先出沖銷**：批次買進成本精準追蹤，支援折溢價試算。
* **即時現價更新**：一鍵向證交所 API 抓取成交現價，更新損益與報酬率。
* **持股佔比圖**：市值權重排行榜與各標的分佈。

### 4. 交易紀錄庫 (HistoryView)
* **完整交易日誌**：買入、賣出、現金股利，支援多條件搜尋與市場類別過濾。
* **摩擦成本分析**：券商手續費、證券交易稅與摩擦佔比統計。

### 5. 已實現損益庫 (PnLView)
* **平倉戰績回顧**：歷史平倉獲利/虧損標的分析、勝率戰績、盈虧比圖表。

### 6. 天天記帳終端 (DailyLedgerView v2.4)
* **頂部 FinTech 指揮艙**：月份步進器、現金盤點、分期/卡費、週期排程工作鈕、5 欄滿版對稱指標帶。
* **月度日曆熱力盤**：視覺化收支熱力格子（綠色收入/紅色支出/綠點無消費日）。
* **雙行結構化時間軸明細**：徹底根除文字垂直擠壓跑版，第一行備註與代墊標籤，第二行日期與帳戶。
* **幽靈微動效圖示按鈕**：✏️ 編輯、🗑️ 刪除按鈕平時低調融入背景，Hover 時優雅發光。
* **當月支出結構排行卡**：結構化漸層進度條，點選任一分類上方時間軸**即時穿透篩選下鑽**。

### 7. 手機端 PWA 行動戰情室 (Mobile Quick Ledger v2.5)
* **極速記帳**：自訂大字鍵盤、橫向滑動分類標籤條、早午晚餐/通勤/休閒智慧時段推薦。
* **3 秒現金皮夾快速盤點**：快速記帳頁選中現金時，直接滑出半屏盤點抽屜，輸入實數現鈔一鍵自動補齊差額。
* **離線與安全**：支援 FaceID / 6 位數 PIN 碼、離線 IndexedDB 佇列，隨開隨記。

---

## 4. 全域標準分類體系 (CategoryConstants)

為消除兩端標籤不一致，全系統由 [`js/core/category-constants.js`](js/core/category-constants.js) 統一定義 4 字精確命名與圖示：

| 收支類型 | 項目數 | 標準分類項目清單 |
| :--- | :---: | :--- |
| **💸 生活支出** | **11 項** | `🍜 飲食日常`、`🚗 交通通勤`、`🛍️ 購物消費`、`☕ 飲品點心`、`🏋️ 運動健身` (新增)、`🏠 居住水電`、`🎬 休閒娛樂`、`💊 醫療保健`、`📚 學習教育`、`📱 通信網路`、`📦 其他支出` |
| **💰 日常收入** | **6 項** | `💼 薪資收入`、`📈 投資理財`、`🎁 獎金紅利`、`🤝 兼職外快`、`🧧 禮金紅包`、`💸 其他收入` |
| **🔄 帳戶轉帳** | **4 項** | `🔄 帳戶互轉`、`💳 信用卡繳款`、`📉 證券交割`、`💰 提領現金` |

* 內建向後相容映射表（`CATEGORY_MIGRATION_MAP`），自動將歷史紀錄中的舊格式（如 `🚌 交通`、`🩺 醫療`、`💵 其他收入`）平滑升級，歷史報表 100% 完美歸戶。

---

## 5. 現金管理哲學與 3 秒盤點 SOP

### 核心管理哲學：「大額實記 ＋ 零星靠盤點吸收」

```
┌────────────────────────────────────────────────────────┐
│ 1. ATM 提領現金 $3,000                                 │
│    ➔ 記【🔄 帳戶轉帳】：銀行 ➔ 現金 (分類: 💰 提領現金)   │
│    （淨資產完全不變，皮夾帳面增加 $3,000）              │
└────────────────────────────────────────────────────────┘
                           │
       ┌───────────────────┴───────────────────┐
       ▼                                       ▼
【幾百元 ~ 一千多元的大額開銷】         【幾十元的飲料、小吃、停車費】
例如：朋友聚餐 $1,200                   例如：手搖飲 $45、茶葉蛋 $15
➔ 隨手拿出手機記一筆                     ➔ 【完全不用記！放過自己！】
   分類選「🍜 飲食日常」                  （零心理負擔，不用邊走邊記）
   扣款選「現金」
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│ 2. 週末或外出想起來時（只要 3 秒鐘）                  │
│    ➔ 打開皮夾數一下現鈔（例如剩下 $1,400）               │
│    ➔ 手機點擊【⚖️ 盤點】（或電腦頂部【⚖️ 現金盤點】）     │
│    ➔ 系統自動計算差額（-$400），一鍵生成：             │
│       【📦 其他支出 -$400】（備註：現金盤點差額補齊）    │
│    （皮夾現鈔與系統帳面瞬間 100% 完美對齊！）          │
└────────────────────────────────────────────────────────┘
```

---

## 6. 金融計算引擎規格 (Financial Engine 20 大測試)

核心純邏輯計算引擎位於 [`js/core/workbench-engine.js`](js/core/workbench-engine.js) 與 [`tests/test_workbench_engine.js`](tests/test_workbench_engine.js)，100% 覆蓋以下 20 大測試場景：

* **[測試 1]** 手續費低消與證交稅試算
* **[測試 2]** FIFO 先進先出批次庫存與平倉損益撮合
* **[測試 3]** 超賣防護 (Oversell Prevention) 捕捉驗證
* **[測試 4]** assets_data.json 資料庫結構與聚合指標驗證
* **[測試 5]** 歷史基準日持股回溯與月末市值推算驗證
* **[測試 6]** 實際交割扣款金額手動覆寫防錯機制
* **[測試 7]** 外幣股票匯率折算與歷史月末估值驗證
* **[測試 8]** 月度資產結算總表與手動微調優先權驗證
* **[測試 9]** 結算時序膠囊切片 (6M / 1Y / 3Y / ALL) 與動態成長試算
* **[測試 10]** 券商對帳單標準整數分攤模式驗證 (訊芯-KY 損益精準對齊)
* **[測試 11]** 銀行專款與不計入總額帳戶排除驗證 (includeInTotal: false)
* **[測試 12]** 週期性固定收支排程與月度預算試算邏輯驗證
* **[測試 13]** 資料庫時光機快照引擎、防護還原與自動滾動清理驗證
* **[測試 14]** 股票交易交割扣款、反向沖銷與現金股利模組驗證
* **[測試 15]** 代墊款 (Reimbursable Expense) 個人真實生活支出扣除演算法
* **[測試 16]** aggregateAccountLedger 單一帳戶月度收支轉帳與結餘滾算
* **[測試 17]** 全量前端視圖模組與主調度控制器 JavaScript 語法健全度防呆
* **[測試 18]** 代墊款收回 (Reimbursement Recovery) 個人生活總收入排除演算法
* **[測試 19]** 收支與轉帳全域標準分類常數 (CategoryConstants) 與平滑遷移映射
* **[測試 20]** 3 秒現金盤點差額試算與自動平衡記帳演算法

執行測試指令：
```powershell
node tests/test_workbench_engine.js
```

---

## 7. 目錄結構說明 (Repository Structure)

```text
person_dashboard/
├── .firebaserc                       # Firebase 專案設定檔
├── .gitignore                        # Git 忽略清單 (保護真實資產、快照與報告)
├── account_list.txt                  # 常用帳戶快選字典清單
├── stock_list.txt                    # 常用持股快選字典清單
├── assets_data.json                  # 【個人真實資產資料庫】(Single Source of Truth, 本地儲存)
├── assets_data.template.json         # 資料庫結構範本 (供新環境初始化使用)
├── cloud_sync_config.json            # 雲端同步私密設定 (Firebase/GAS Token)
├── cloud_sync_config.template.json   # 雲端同步設定範本
├── deploy-pwa.bat                    # 一鍵部署 PWA 至 Firebase Hosting (捷徑調用 scripts/deploy-pwa.ps1)
├── firebase.json                     # Firebase 部署規則與託管配置
├── firestore.rules                   # Firestore 雲端資料庫安全存取規則
├── README.md                         # 專案總體說明與技術規格書 (本檔案)
├── server.js                         # 原生 Node.js 本地微服務 (TWSE現價轉接/自動存檔)
├── Start-Workbench.exe               # 【一鍵啟動】原生 Windows 桌面捷徑啟動器 (無黑窗靜默)
├── Stop-Workbench.bat                # 【一鍵停止】關閉地端工作台後台服務腳本
├── workbench.html                    # 【主應用程式】個人資產一體化工作台 SPA
│
├── css/
│   └── workbench.css                 # 暗黑玻璃擬態全域樣式表 (FinTech Dark Slate Glow)
│
├── docs/                             # 系統架構演進規格書目錄
│   ├── DAILY_LEDGER_INTERACTIVE_CHART_SPEC.md
│   ├── SYSTEM_COMPREHENSIVE_AUDIT_PROMPT.md
│   ├── SYSTEM_DESIGN_SPEC_V2.2_ASSET_CENTRIC.md
│   ├── SYSTEM_DESIGN_SPEC_V2.3_DAILY_LEDGER_AND_INSTALLMENT.md
│   ├── SYSTEM_DESIGN_SPEC_V2.4_CATEGORY_UNIFICATION.md
│   ├── SYSTEM_DESIGN_SPEC_V2.5_MOBILE_CASH_RECONCILE.md
│   └── SYSTEM_UPGRADE_ROADMAP_V2.1.md
│
├── js/                               # 核心業務邏輯模組
│   ├── core/
│   │   ├── category-constants.js     # 全域標準分類模組 (11支出/6收入/4轉帳/平滑映射)
│   │   ├── cloud-sync-service.js     # 雲端手機雙向同步中繼服務
│   │   ├── data-converter.js         # CSV / JSON / TXT 多格式轉換匯入匯出
│   │   ├── storage-service.js        # IndexedDB 與磁碟資料持久化
│   │   └── workbench-engine.js       # 金融計算核心引擎 (FIFO/整數分攤/月末估值)
│   ├── views/
│   │   ├── bank-view.js              # 🏦 銀行資產頁面視圖 (含扣款安全水位預警)
│   │   ├── daily-ledger-view.js      # 📅 天天記帳終端視圖 (指揮艙/熱力日曆/分類排行)
│   │   ├── drawer-view.js            # 📑 滑出抽屜表單與字典管理模組
│   │   ├── history-view.js           # 📜 交易紀錄庫視圖
│   │   ├── overview-view.js          # 📊 總覽戰情室視圖 (資產配置/趨勢曲線)
│   │   ├── pnl-view.js               # 💸 已實現損益頁面視圖
│   │   └── stock-view.js             # 📦 股票持倉庫視圖
│   └── workbench-app.js              # 主調度控制器 (SPA View Router & Event Bus)
│
├── mobile/                           # 行動端 PWA 戰情室
│   └── index.html                    # 手機端獨立單頁應用 (含 FaceID/PIN/3秒現金盤點)
│
├── scripts/                          # 幕後建置與自動化工具庫
│   ├── build-launcher.ps1            # C# 啟動器編譯建置腳本 (調用 csc.exe)
│   ├── deploy-pwa.ps1                # Firebase Hosting 部署核心腳本
│   ├── Start-Workbench.bat           # 終端機備用命令列啟動腳本
│   └── Start-Workbench.cs            # 原生 C# 輕量無黑窗背景啟動程式原始碼
│
├── snapshots/                        # 時光機歷史快照池 (自動產生，安全留底)
│
├── tests/                            # 單元測試套件
│   └── test_workbench_engine.js      # 20 大金融引擎自動化驗證腳本
│
└── archive/                          # 舊系統歷史封存目錄 (v1.0 時代存檔)
```

---

## 8. 快速啟動指南 (Quick Start)

### 1. 啟動地端工作台 (電腦端)
直接雙擊執行根目錄的 **`Start-Workbench.exe`**（或執行 `scripts/Start-Workbench.bat`）：
1. 自動於背景啟動 Node.js 微服務 (`http://127.0.0.1:8080`)。
2. 自動呼叫預設瀏覽器開啟 `workbench.html`。
3. 關閉時可雙擊 `Stop-Workbench.bat` 終止服務，或閒置 30 分鐘自動休眠。

### 2. 開啟手機端 PWA (外出隨身查閱與記帳)
1. 確保已執行 `deploy-pwa.bat` 將 `mobile/` 部署至您的私有 Firebase Hosting。
2. 以手機瀏覽器開啟專屬網址，並點擊「加入主畫面 (Add to Home Screen)」。
3. 外出即可享受原生 App 般的離線記帳與 3 秒現金盤點！

---

## 9. 開發與編碼規範 (Development Guidelines)

依據專案核心規則，所有參與本專案之程式開發均強制遵循以下標準：

* **檔案編碼**：全專案原始碼（`.js`, `.html`, `.css`, `.md`, `.json`, `.ps1`）**強制統一採用 UTF-8 with BOM (`0xEF, 0xBB, 0xBF`)**，嚴禁使用無 BOM 的 UTF-8，以確保在繁體中文 Windows PowerShell 5.1 環境中執行中文完全不亂碼。
* **語言風格**：所有註解與說明文件一律採用**繁體中文**。
* **命名慣例**：物件、變數、函數一律採用 **Camel Case**（駝峰式命名），名詞保持**單數**。
* **程式關鍵字**：程式語言關鍵字一律維持**小寫**（lowercase）。
* **可重複執行性與資料安全**：重大結構遷移前必須自動留底快照（Safety Snapshot），所有核心演算法變更必須通過 `tests/test_workbench_engine.js` 驗證。
