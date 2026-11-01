# 系統設計規範書：手機端 PWA 3 秒現金盤點與零碎開銷抹平規格 (v2.5)
編碼：UTF-8 with BOM
日期：2026-11-01
狀態：已確認 (Approved)

---

## 1. 需求總結 (Requirements Summary)

* **核心背景與痛點**：
  現金領出後，由於 90% 均為數十元之零碎消費（小吃、手搖飲、停車費、販賣機），在日常生活中極易漏記，導致一兩週後皮夾真實鈔票與系統帳面差額達數百至上千元。若強行逐筆追查會產生巨大記帳倦怠；若將提款全額視為支出，則無法準確反映偶爾發生之數百至千元大額開銷（如聚餐、採買）。
* **建構目標**：
  1. 確立**「大額實記（幾百至上千元正常記分類）＋ 零碎不記（幾十元放過自己，靠盤點吸收）」**之黃金記帳 SOP。
  2. 在手機端 PWA（`mobile/index.html`）快速記帳頁增設「3 秒極速現金盤點」半屏滑出抽屜（Bottom Sheet）。
  3. 實盤現鈔輸入後，系統即時試算差額，支援「一鍵生成差額流水單（記入 `📦 其他支出` 或 `💸 其他收入`）」及「純校準餘額」雙模式。
  4. 本地資產鏡像（Mirror Data）即刻零延遲更新，並自動排入 IndexedDB 出件箱同步至雲端與電腦端。
* **排除範圍 (Non-Goals)**：
  1. 不改變電腦端既有之頂部現金盤點彈窗運作機制。
  2. 不改變核心資產計算與股票 FIFO 結算演算法。

---

## 2. 正式假設 (Formal Assumptions)

1. **差額分類標準化**：產生的差額流水單嚴格遵循全域分類標準模組（`CategoryConstants`），支出少記歸入 `📦 其他支出`，收入少記歸入 `💸 其他收入`，備註標註 `現金盤點差額自動補齊`。
2. **離線容錯性**：盤點操作可在完全離線環境下流暢執行，出件箱待聯網後自動背景同步。
3. **編碼一致性**：所有程式檔案嚴格統一為 `UTF-8 with BOM`。

---

## 3. 完整決策紀錄 (Decision Log)

| 決策點 | 最終選擇 | 考慮過的替代方案 | 採納原因 |
| :--- | :--- | :--- | :--- |
| **記帳管理哲學** | **大額實記 ＋ 零星靠盤點吸收** | 逐筆嚴格記帳、提款即全額費用化 | 兼顧大筆開銷之分類結構分析，又徹底根除瑣碎小額對帳的精神負擔。 |
| **手機端觸發入口** | **快速記帳頁帳戶列旁** | 頂部全域常駐按鈕、資產戰情頁卡片 | 在記帳當下即可立即感知目前現金餘額，並直接點選盤點，動線最短。 |
| **盤點介面形式** | **半屏底部滑出抽屜 (Bottom Sheet)** | 表單內展開卡片 (Accordion)、全屏跳轉 | 符合手機人體工學單手操作，不擠壓下方自訂鍵盤佈局，體驗極佳。 |
| **資料同步架構** | **本地零延遲更新 ＋ 出件箱背景推播** | 等待雲端回應後才更新畫面 | 確保在無網路或網路延遲時仍可瞬間完成盤點，絕無卡頓感。 |

---

## 4. 最終設計方案 (Final Design Specification)

### 4.1 手機端 HTML 結構與觸發邏輯 (`mobile/index.html`)

1. **扣款帳戶旁動態徽章 (`#cashReconPill`)**：
   * 當選取帳戶名稱包含 `現金`、`皮夾`、`零用` 時動態顯現：
   * 標示：`現金餘額 $X` ＋ 點擊按鈕 `[⚖️ 盤點]`。
2. **底部滑出抽屜元件 (`#sheetCashReconcile`)**：
   * 背景遮罩：`.sheet-backdrop`（點擊或 Esc 關閉）。
   * 抽屜本體：`.bottom-sheet`（CSS transform translateY 平滑滑出動畫）。
   * 表頭：`⚖️ 現金皮夾盤點` ＋ 關閉按鈕。
   * 帳面資訊：`系統帳面：$X`。
   * 輸入框：`<input type="tel" id="mobileCashReconActualInput" placeholder="請輸入皮夾目前現鈔">`。
   * 差額指示器：`#mobileCashReconDiffBadge`。
   * 操作按鈕組：
     * 主要：`✨ 補齊差額入帳`
     * 次要：`僅校準餘額`

---

### 4.2 差額入帳與同步運算邏輯

```javascript
// 計算差額 = 實盤現鈔 - 系統帳面
var diff = actualAmount - systemCashBalance;

if (diff < 0) {
    // 支出少記 (最常見情況：買飲料小吃未記帳)
    var diffAbs = Math.abs(diff);
    var entry = {
        id: 'rec_recon_' + Date.now() + '_' + Math.floor(Math.random() * 900 + 100),
        date: getTodayStr(),
        type: 'expense',
        category: '📦 其他支出',
        amount: diffAbs,
        account: cashAccountName,
        note: '現金盤點差額自動補齊'
    };
    OutboxQueue.push(entry);
} else if (diff > 0) {
    // 收入少記 (例如收到找零或零星收入)
    var entry = {
        id: 'rec_recon_' + Date.now() + '_' + Math.floor(Math.random() * 900 + 100),
        date: getTodayStr(),
        type: 'income',
        category: '💸 其他收入',
        amount: diff,
        account: cashAccountName,
        note: '現金盤點差額自動補齊'
    };
    OutboxQueue.push(entry);
}

// 本地鏡像餘額立即更新為實際金額，重算資產卡片
updateLocalCashAccountBalance(cashAccountName, actualAmount);
showToast('⚖️ 現金已校準為 $' + actualAmount.toLocaleString());
```

---

## 5. 測試與驗證計畫

1. **介面互動檢驗**：在快速記帳切換帳戶為「現金」時，盤點按鈕能正確淡入，點擊能流暢喚出底部抽屜。
2. **試算精確性**：測試差額小於 0（少記支出）、大於 0（少記收入）、等於 0（完全吻合）三種情境。
3. **出件箱與本地同步檢驗**：確認差額紀錄成功進入 `OutboxQueue`，本地現鈔數字即刻對齊。
4. **全量單元測試回歸**：全套 19 項金融運算單元測試 100% 綠燈通過。

