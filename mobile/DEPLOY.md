# 🚀 Google 雲端手機連動戰情室部署指引 (Mobile Cloud Sync Deploy Guide)

本系統與 **[Pass 密碼庫](file:///c:/person/Me/Pass)** 採用相同的 **Google Apps Script (GAS) ＋ Google 試算表** 無伺服器架構，天然具備 Google 原生 HTTPS 網址，免主機費用，手機與電腦隨時連線！

---

## 🛠️ 三步驟極速部署流程

### 第一步：建立 Google 試算表
1. 開啟 [Google 雲端硬碟 (Google Drive)](https://drive.google.com/)。
2. 點選左上角【新增】 $\rightarrow$ 【Google 試算表】。
3. 將試算表命名為：`個人資產戰情室`（或您自訂的名稱）。

---

## 第二步：貼上專案程式碼
1. 在剛建立的 Google 試算表中，點選上方選單：
   👉 **【擴充功能】(Extensions)** $\rightarrow$ **【Apps Script】**。
2. 畫面會開啟程式編輯器分頁，只需設定以下 **2 個檔案**（已將樣式與腳本完整整合於 `index.html` 內，絕不再有找不到檔案的報錯）：

| 檔案名稱 | 檔案類型 | 操作方式與來源 |
| :--- | :--- | :--- |
| **`Code.gs`** (或 `程式碼.gs`) | 指令碼 | 將原本內容全部清空，複製本專案的 [`Code.gs`](file:///c:/person/Me/Money/person_dashboard/mobile/Code.gs) 內容貼上。 |
| **`index.html`** | HTML | 點擊左側檔案清單旁的 **【＋】** $\rightarrow$ 選擇 **HTML**，檔名輸入 `index`，貼上 [`index.html`](file:///c:/person/Me/Money/person_dashboard/mobile/index.html) 內容。 |

> 💡 **防呆貼心設計**：已將 `css` 與 `js` 完整內嵌至 `index.html`，您**不需要**另外新增 `css` 或 `js` 檔案，只需這 2 個檔案即可 100% 完美運行！

3. 點選上方的 💾 **【儲存專案】** 按鈕（或按 Ctrl + S）。

---

## 第三步：發布為手機專用 Web App 網址
1. 點擊編輯器右上角的藍色按鈕 **【部署】(Deploy)** $\rightarrow$ 選擇 **【新增部署作業】(New deployment)**。
2. 點擊左側「選取類型」齒輪圖示 ⚙️ $\rightarrow$ 選擇 **【網路應用程式】(Web app)**。
3. 填寫以下設定：
   - **說明**：`手機戰情室正式版`
   - **執行身分**：選擇 **【我 (您的帳號)】** *(Me)*
   - **誰可以存取**：選擇 **【所有人】** *(Anyone)*  
     *(說明：選擇所有人可讓手機瀏覽器直接開啟網址，網頁內已由我們獨立設計的 6 位數 PIN 碼與 FaceID 進行安全把關)*
4. 點擊 **【部署】**。
5. **初次授權**：點擊「審查授權」並選擇您的 Google 帳號 $\rightarrow$ 點擊【進階】 $\rightarrow$ 【前往「個人資產戰情室」(不安全)】 $\rightarrow$ 點擊【允許】。
6. 部署完成後，複製畫面上產生的 **網頁應用程式網址 (Web App URL)**（格式如：`https://script.google.com/macros/s/.../exec`）。

---

## 📱 手機端使用秘訣 (體驗如原生 App)

1. 將取得的網址傳送至手機以瀏覽器開啟（iPhone 請用 Safari，Android 請用 Chrome）。
2. **加入手機主畫面**：
   - **iPhone (Safari)**：點擊底部分享按鈕（向上箭頭 ⎋） $\rightarrow$ 選擇 **「加入主畫面」**。
   - **Android (Chrome)**：點擊右上角三點選單 $\rightarrow$ 選擇 **「加到主螢幕」**。
3. 手機桌面就會出現專屬圖示，點擊即可一秒開啟！
4. **預設 PIN 碼**：`888888`。首次登入後，系統將主動提示您將密碼儲存至 iCloud 鑰匙圈 / Google 密碼庫，爾後直接使用 **FaceID / 指紋辨識** 極速解鎖。

---

## 💻 電腦地端雙向同調設定

1. 在電腦開啟 [person_dashboard](file:///c:/person/Me/Money/person_dashboard) 工作台。
2. 點擊頂部導覽列的 **「☁️ 雲端同步」** 按鈕。
3. 貼上您的 **Web App URL** 與 **Sync Token** (預設為 `money_sync_secret_token`，可在 Google 試算表選單中查看或自訂)。
4. 點擊「立即同步」即可將手機上的隨手記帳自動收錄入地端，並將最新結算損益推送回手機！
