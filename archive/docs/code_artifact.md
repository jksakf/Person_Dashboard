# Person Dashboard 系統升級架構規劃書：即時移動採集與流水管理融合

---

## 1. 執行摘要 (Executive Summary)

本專案旨在將現有 `Person_Dashboard` 的核心功能（全域資產管家、台美港股即時投資分析、多銀行現金快照與歷史走勢）與現代化移動端架構進行深度融合。

透過引進 **Progressive Web App (PWA)** 搭配 **Cloud Firestore (Spark 免費方案)** 作為即時雲端中轉管道，取代既有 Google Apps Script (GAS) 請求延遲較高且缺乏即時推播的限制。同時，在視覺與互動層引入現代 Fintech / SaaS 等級的前端設計規範，解決原始參考範例中視覺雜訊過多、單手操作不便等問題，實現「外出秒記帳、離線自動緩存、桌機端無感即時推播、定期本機封存」的高內聚、低耦合架構。

---

## 2. 現況與目標架構對比

### 2.1 現況痛點 (Current State)
* **傳輸瓶頸**：行動端依賴 Google Apps Script (`Code.gs`) 進行 HTTP REST 呼叫，冷啟動延遲普遍為 1.5s ~ 3s，隨手記帳體驗偏重。
* **無主動推播**：桌機端 Workbench 無法即時感知行動端的新增項目，必須手動重新整理或依賴定時輪詢 (Polling)。
* **離線支援弱**：無原生離線事務處理機制，地下室或無訊號環境下送出易失敗。

### 2.2 目標架構 (Target State)
* **雙層分離原則**：
  * **存量層 (Stock / Balance Sheet)**：銀行餘額、股票部位、已實現損益、匯率等維持本機 JSON/CSV 存儲，確保個人財務隱私與自主權。
  * **流量層 (Flow / Journal Entries)**：日常零星開銷、代墊款待結清明細由 Firestore 中轉，支援雙向即時監聽 (`onSnapshot`)。
* **零維護雲端中轉**：利用 Firebase Spark 免費額度（每日 20,000 次寫入、50,000 次讀取），個人使用量僅佔約 1%~3%，無須負擔費用亦不需自建常駐伺服器或設定內網穿透。

---

## 3. 系統架構圖 (System Architecture)

```
┌────────────────────────────────────────────────────────┐
│               行動採集端 (Mobile PWA)                  │
│  - 仿原生 App 底部滑出抽屜 (Bottom Sheet)             │
│  - 單手拇指操作熱區 (大按鍵、常用分類網格)            │
│  - 離線優先 (IndexedDB 本地暫存，聯網自動補送)         │
└───────────────────────────┬────────────────────────────┘
                            │ (4G / 5G / Wi-Fi)
                            ▼
┌────────────────────────────────────────────────────────┐
│         雲端即時中轉層 (Firebase Cloud Firestore)       │
│  - 僅存放日常交易流水與代墊標記 (`ledger_transactions`)│
│  - WebSocket 雙向長連接監聽機制                        │
└───────────────────────────┬────────────────────────────┘
                            │ onSnapshot 即時推播 (<200ms)
                            ▼
┌────────────────────────────────────────────────────────┐
│             桌機端工作台 (Person_Dashboard)            │
│                                                        │
│  ┌───────────────────────┐  ┌────────────────────────┐ │
│  │ 既有資產/投資核心     │  │ 新增即時日常流水模組   │ │
│  │ - 股票市值與損益試算  │  │ - 現代化 Top5 環狀圖   │ │
│  │ - 多銀行資產快照      │  │ - 待核銷/代墊批次看板  │ │
│  └───────────────────────┘  └────────────────────────┘ │
│                             │                          │
│                             ▼ (週期匯總 / 歸檔寫入)    │
│              [本地 assets_data.json / CSV 儲存]        │
└────────────────────────────────────────────────────────┘
```

---

## 4. 資料模型設計 (Data Schema)

日常記帳交易與原資產結構完全解耦，存放於獨立 Collection 或本機獨立檔案中：

### 4.1 Collection: `ledger_transactions`
```json
{
  "id": "tx_20261027_001",
  "date": "2026-10-27",
  "amount": 864,
  "type": "expense",             // expense (支出) | income (收入)
  "category": "dining",          // dining, grocery, baby, transport, shopping, etc.
  "note": "晚餐便當",
  "paymentMethod": "credit_card",// credit_card | cash | bank_transfer
  "isReimbursement": true,       // 是否為他人代墊款
  "claimTarget": "家人A",        // 代墊對象標記
  "claimStatus": "unpaid",       // unpaid (待收/待結算) | paid (已結清)
  "createdAt": "2026-10-27T12:30:00.000Z",
  "settledAt": null
}
```

---

## 5. 前端 UI/UX 升級改造規範

針對原參考範例中的雜訊問題，重構視覺語言與互動體驗：

### 5.1 行動端 (Mobile PWA)
1. **單手操作佈局**：
   * 移除畫面中央浮動按鈕，改為底部操作列或右下角標準 FAB。
   * 輸入表單改為**底部滑出抽屜 (Bottom Sheet Modal)**，拇指無需延伸至頂端即可完成「輸入金額 $\rightarrow$ 點選分類 $\rightarrow$ 勾選代墊 $\rightarrow$ 送出」。
2. **視覺降噪**：
   * 自付項目視為預設，不展示冗餘標籤。
   * 支付方式以向量小圖示（💳 / 💵）替代文字膠囊。
   * 代墊項目以柔和琥珀色小圓點標示（如 `● 待收 $864`），降低視線干擾。
3. **字體與對齊**：
   * 全面開啟等寬數字排版（`font-feature-settings: "tnum"`），避免數字變動造成版面跳動。

### 5.2 桌機端 (Desktop Dashboard)
1. **生活消費圓環圖**：
   * 聚合規則改為 **Top 5 大分類 + 其他 (Others)**，消除切片過多導致的難以辨識問題。
   * 支援圖表切片與右側明細 Hover 雙向聯動反饋。
2. **代墊款核銷看板**：
   * 清除每列重複放置的大按鈕，改為簡潔清爽的核選清單。
   * 支援**「一鍵批次結清」**與平移動畫淡出，提升核銷效率。
3. **色系規範**：
   * 放棄高彩度泛黃米色背景，改用現代石墨灰（Slate Neutral `#F8FAFC`）基底。
   * 採用語義化色彩：翡翠綠（已結清）、琥珀黃（待收）、珊瑚粉（支出開銷）。

---

## 6. 具體檔案修改清單

| 目錄 / 檔案 | 變更性質 | 具體改造內容 |
| :--- | :--- | :--- |
| `mobile/index.html` | **重構** | 移除 GAS 呼叫，引入 Firebase SDK，重製底部抽屜式記帳介面與等寬數字鍵盤。 |
| `mobile/manifest.json` | **新增** | 配置 PWA 元數據（名稱、主題色、`display: standalone`、App 圖示）。 |
| `mobile/sw.js` | **新增** | 註冊 Service Worker 快取靜態資源，確保離線環境秒開。 |
| `js/core/cloud-sync-service.js` | **擴充** | 新增 Firestore 即時監聽函式 (`initRealtimeLedger`) 與本地資料匯出/落地歸檔功能。 |
| `js/views/daily-ledger-view.js` | **升級** | 串接 Firestore 資料流，渲染 Top5 圓環圖、日常流水卡片與代墊批次核銷模組。 |
| `js/views/overview-view.js` | **微調** | 在資產總覽概況中自動讀取當月生活支出總額，作為現金流量參考指標。 |
| `js/views/stock-view.js` 等模組 | **維持不變** | 股票市值、銀行水位與投資損益計算完全隔離，不受日常流水影響。 |

---

## 7. 實施階段規劃 (Implementation Roadmap)

* **Phase 1: 雲端環境與 SDK 準備**
  * 建立 Firebase 專案（Spark Plan），啟用 Cloud Firestore，配置安全性規則並導出 `firebaseConfig`。
* **Phase 2: 桌機端即時中轉層實作**
  * 於 `cloud-sync-service.js` 實現 Firestore 連線與監聽回調，完成基礎資料收發驗證。
* **Phase 3: 行動端 PWA 介面開發**
  * 撰寫 `mobile/index.html` 底部抽屜互動邏輯，加入 PWA Manifest 與 Service Worker，進行跨瀏覽器相容測試。
* **Phase 4: 桌面端視圖整合與本地歸檔**
  * 升級 `daily-ledger-view.js` 圖表與核銷看板，加入當月流水匯出本機 JSON/CSV 備份功能，完成端到端驗收。