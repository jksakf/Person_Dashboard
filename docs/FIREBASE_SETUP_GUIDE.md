# 🔥 Firebase 雲端中轉與託管建立指南 (Firebase Setup Guide)

> **適用版本**：v2.0.0  
> **編碼標準**：UTF-8 with BOM  
> **更新日期**：2026-10-27  

本指南協助您在 5 分鐘內建立專屬的 **免費 Firebase 專案**，作為個人日常記帳的雲端暫存中轉站 (Rolling Buffer) 與行動端 PWA 免費託管空間。

---

## 📌 免費額度說明 (Spark Plan 永久免費)
- **Cloud Firestore**：每日 **50,000 次讀取**、**20,000 次寫入**、**1 GB 儲存**。
- **Firebase Hosting**：**10 GB 儲存**、每日 **360 MB 傳輸量**、免費自動核發 SSL 憑證 (HTTPS)。
- **個人日常用量**：每日記帳約 5 ~ 20 筆，額度消耗率 **$< 0.1\%$**，終生零帳單、零維護成本。

---

## 🚀 步驟 1：建立 Firebase 專案

1. 開啟瀏覽器登入 [Firebase Console](https://console.firebase.google.com/)。
2. 點擊 **「新增專案」**（Add Project）。
3. 輸入專案名稱（例如：`person-ledger-app`）。
4. 「是否啟用 Google Analytics」可選擇 **關閉**（純記帳無需數據分析，能讓架構更極簡），點選 **「建立專案」**。

---

## 🗄️ 步驟 2：啟用 Cloud Firestore 資料庫

1. 在左側選單點選 **「建構 (Build)」 ➔ 「Firestore Database」**。
2. 點擊 **「建立資料庫 (Create database)」**。
3. **資料庫 ID**：保持預設 `(default)`。
4. **位置 (Location)**：建議選擇 `asia-east1` (台灣) 或鄰近之亞洲區域。
5. **安全規則**：選擇「以測試模式啟動」或「以正式版模式啟動」皆可，下一步我們將套用自訂規則。
6. 點擊 **「啟用」**。

---

## 🛡️ 步驟 3：套用安全規則 (Security Rules)

1. 在 Firestore 頁面頂部點選 **「規則 (Rules)」** 標籤頁。
2. 將專案根目錄下的 [`firestore.rules`](file:///c:/person/Me/Money/person_dashboard/firestore.rules) 內容完整複製貼入編輯器中：
   ```javascript
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /ledger_transactions/{transactionId} {
         allow read: if true;
         allow create: if request.resource.data.secretToken == 'money_sync_secret_token';
         allow update: if request.resource.data.secretToken == 'money_sync_secret_token';
         allow delete: if true;
       }
       match /{document=**} {
         allow read, write: if false;
       }
     }
   }
   ```
3. 點擊右上角 **「發布 (Publish)」**。

---

## 🔑 步驟 4：取得 `firebaseConfig` 連線金鑰

1. 點擊左上角「專案總覽」旁邊的 **⚙️「專案設定 (Project settings)」**。
2. 滑動到頁面最下方的「您的應用程式 (Your apps)」，點選 **網頁「`</>`」圖示**。
3. 輸入 App 暱稱（例如：`Mobile-PWA`），並勾選 **「同時為這個應用程式設定 Firebase Hosting」**。
4. 點擊「註冊應用程式」，畫面將會顯示一組 SDK 設定物件，類似如下：
   ```javascript
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "person-ledger-app.firebaseapp.com",
     projectId: "person-ledger-app",
     storageBucket: "person-ledger-app.firebasestorage.app",
     messagingSenderId: "123456789...",
     appId: "1:123456789:web:abcdef..."
   };
   ```
5. 將這些鍵值對填入本地的 [`cloud_sync_config.json`](file:///c:/person/Me/Money/person_dashboard/cloud_sync_config.json) 中。

---

## 📱 步驟 5：一鍵部署 PWA 至 Hosting (後續步驟完成後執行)

當行動端介面實作完成後，只需在終端機執行：
```bash
deploy-pwa.bat
```
即可自動部署至 `https://<您的專案ID>.web.app`，用手機 Safari/Chrome 打開並「加入主畫面」即可隨手記帳！
