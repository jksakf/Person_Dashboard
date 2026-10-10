/**
 * @file Code.gs
 * @description 個人資產一體化工作台 - 手機雲端中繼站 (GAS 核心引擎)
 * @author Antigravity
 * @version 1.0.0
 */

// ==========================================
// 1. 常數與初始化設定
// ==========================================
var DEFAULT_PIN = '888888';
var DEFAULT_SYNC_TOKEN = 'money_sync_secret_token';
var SHEET_MIRROR = 'DashboardMirror';
var SHEET_INBOX = 'LedgerInbox';

/**
 * Web App 進入點 (GET)
 */
function doGet(e) {
  ensureDatabaseReady();

  // 若帶有 API 參數，以 JSON 格式回應 (支援外部 API 讀取)
  if (e && e.parameter && e.parameter.api === 'mirror') {
    var token = e.parameter.token || '';
    if (!verifySyncToken(token)) {
      return createJsonResponse({ success: false, message: '授權失敗：Token 不正確' }, 401);
    }
    var mirror = getMirrorDataFromSheet();
    return createJsonResponse({ success: true, data: mirror });
  }

  // 預設渲染手機 Web App 畫面
  var template = HtmlService.createTemplateFromFile('index');
  var output = template.evaluate()
    .setTitle('個人資產戰情室 - 手機連動端')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);

  return output;
}

/**
 * Web App 外部 POST API 進入點 (供電腦端 Node.js 同步呼叫)
 */
function doPost(e) {
  ensureDatabaseReady();

  try {
    var raw = e.postData ? e.postData.contents : '';
    var payload = JSON.parse(raw || '{}');
    var action = payload.action;
    var token = payload.token || '';

    if (!verifySyncToken(token)) {
      return createJsonResponse({ success: false, message: '授權失敗：Sync Token 不正確' });
    }

    if (action === 'desktop_sync') {
      // 1. 取得記帳紀錄 (支援 forceAll 全量歷史補拉或僅未同步紀錄)
      var records = payload.forceAll ? getAllLedgerRecords(200) : getPendingLedgerRecords();

      // 2. 若有傳入先前已落盤之確認清單 (ackIds)，先進行標記
      if (Array.isArray(payload.ackIds) && payload.ackIds.length > 0) {
        markLedgerRecordsAsSynced(payload.ackIds);
      }

      // 3. 若電腦有提供最新資產鏡像數據，更新鏡像區
      if (payload.mirrorData) {
        saveMirrorDataToSheet(payload.mirrorData);
      }

      return createJsonResponse({
        success: true,
        message: '拉取完成 (待地端落盤後 ACK)',
        syncedRecords: records,
        syncedCount: records.length,
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'desktop_ack') {
      // 兩階段確認：地端確認已原子化落盤，通知 GAS 標記 synced = true
      var ackIds = Array.isArray(payload.ackIds) ? payload.ackIds : [];
      if (ackIds.length > 0) {
        markLedgerRecordsAsSynced(ackIds);
      }

      return createJsonResponse({
        success: true,
        message: '已成功確認同調 ' + ackIds.length + ' 筆記帳',
        ackedCount: ackIds.length,
        serverTime: new Date().toISOString()
      });
    }

    return createJsonResponse({ success: false, message: '未知操作：' + action });
  } catch (err) {
    return createJsonResponse({ success: false, message: '處理失敗：' + err.toString() });
  }
}

/**
 * index.html 引入模組用 (具備防呆與容錯備援)
 */
function include(filename) {
  try {
    return HtmlService.createHtmlOutputFromFile(filename).getContent();
  } catch (e1) {
    try {
      return HtmlService.createHtmlOutputFromFile(filename + '.html').getContent();
    } catch (e2) {
      return '';
    }
  }
}

// ==========================================
// 2. Client-Side RPC (供手機端瀏覽器呼叫)
// ==========================================

/**
 * 驗證手機端 PIN 碼
 */
function verifyMobilePin(pin) {
  var savedPin = getStoredPin();
  if (pin === savedPin) {
    return { success: true };
  }
  return { success: false, message: 'PIN 碼錯誤，請重新輸入' };
}

/**
 * 取得手機端戰情數據 (含鏡像與今日待同步記帳)
 */
function getMobileDashboard(pin) {
  var auth = verifyMobilePin(pin);
  if (!auth.success) return auth;

  var mirror = getMirrorDataFromSheet();
  var recentInbox = getRecentInboxRecords(15);

  return {
    success: true,
    data: {
      mirror: mirror,
      recentInbox: recentInbox
    }
  };
}

/**
 * 手機端提交一筆天天記帳
 */
function submitMobileLedger(pin, record) {
  var auth = verifyMobilePin(pin);
  if (!auth.success) return auth;

  if (!record || !record.amount || !record.account) {
    return { success: false, message: '記帳資料不完整，請填寫金額與帳戶' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INBOX);
  if (!sheet) {
    ensureDatabaseReady();
    sheet = ss.getSheetByName(SHEET_INBOX);
  }

  var id = record.id || ('rec_' + new Date().getTime() + '_' + Math.floor(Math.random() * 1000));
  var dateStr = record.date || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd');
  var nowIso = new Date().toISOString();

  // 寫入列: [ID, 日期, 類型, 分類, 金額, 帳戶, 轉入帳戶, 備註, 建立時間, 已同步]
  sheet.appendRow([
    id,
    dateStr,
    record.type || 'expense',
    record.category || '🍜 飲食',
    Number(record.amount) || 0,
    record.account || '現金',
    record.toAccount || '',
    record.note || '',
    nowIso,
    false // synced
  ]);

  return {
    success: true,
    message: '記帳成功！待電腦端連線時自動同調',
    recordId: id
  };
}

/**
 * 修改手機 PIN 碼
 */
function updateMobilePin(oldPin, newPin) {
  var auth = verifyMobilePin(oldPin);
  if (!auth.success) return auth;

  if (!newPin || newPin.length < 4) {
    return { success: false, message: '新 PIN 碼長度至少需 4 碼' };
  }

  var props = PropertiesService.getScriptProperties();
  props.setProperty('MOBILE_PIN', newPin.trim());
  return { success: true, message: 'PIN 碼已成功修改' };
}

// ==========================================
// 3. 資料表與鏡像管理核心
// ==========================================

/**
 * 確保必要工作表已存在
 */
function ensureDatabaseReady() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var mirrorSheet = ss.getSheetByName(SHEET_MIRROR);
  if (!mirrorSheet) {
    mirrorSheet = ss.insertSheet(SHEET_MIRROR);
    mirrorSheet.getRange('A1:B1').setValues([['鏡像配置項 (Key)', 'JSON 資料值 (Value)']]);
    mirrorSheet.getRange('A1:B1').setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');

    // 建立預設初始鏡像
    var defaultMirror = {
      updatedAt: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss'),
      totalNetWorth: 0,
      totalStockValue: 0,
      unrealizedPnL: 0,
      unrealizedPnLPercent: 0,
      totalBankCash: 0,
      bankAccounts: [
        { name: '現金', balance: 0, type: '活存' },
        { name: '富邦', balance: 0, type: '活存' },
        { name: '國泰證券交割戶', balance: 0, type: '活存' }
      ],
      stockHoldings: [],
      expenseCategories: ['🍜 飲食', '🚌 交通', '🛍️ 購物', '🏠 居家', '🎮 娛樂', '📈 投資收益', '💼 薪資', '🔄 帳戶互轉']
    };
    mirrorSheet.getRange('A2:B2').setValues([['LATEST_MIRROR', JSON.stringify(defaultMirror)]]);
    mirrorSheet.autoResizeColumns(1, 2);
  }

  var inboxSheet = ss.getSheetByName(SHEET_INBOX);
  if (!inboxSheet) {
    inboxSheet = ss.insertSheet(SHEET_INBOX);
    inboxSheet.getRange('A1:J1').setValues([[
      'ID (唯一碼)', '記帳日期', '類型', '分類', '金額', '扣款帳戶', '轉入帳戶', '備註', '手機建立時間', '已同步至電腦'
    ]]);
    inboxSheet.getRange('A1:J1').setFontWeight('bold').setBackground('#0f766e').setFontColor('#ffffff');
    inboxSheet.setFrozenRows(1);
    inboxSheet.autoResizeColumns(1, 10);
  }
}

/**
 * 取得最新鏡像資料
 */
function getMirrorDataFromSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_MIRROR);
  if (!sheet) return null;

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === 'LATEST_MIRROR') {
      try {
        return JSON.parse(data[i][1]);
      } catch (e) {
        return null;
      }
    }
  }
  return null;
}

/**
 * 儲存最新鏡像資料
 */
function saveMirrorDataToSheet(mirrorObj) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_MIRROR);
  if (!sheet) {
    ensureDatabaseReady();
    sheet = ss.getSheetByName(SHEET_MIRROR);
  }

  var data = sheet.getDataRange().getValues();
  var foundRow = -1;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === 'LATEST_MIRROR') {
      foundRow = i + 1;
      break;
    }
  }

  mirrorObj.updatedAt = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
  var jsonStr = JSON.stringify(mirrorObj);

  if (foundRow > 0) {
    sheet.getRange(foundRow, 2).setValue(jsonStr);
  } else {
    sheet.appendRow(['LATEST_MIRROR', jsonStr]);
  }
}

/**
 * 格式化試算表中的日期欄位為 yyyy/MM/dd
 */
function formatRowDate(val) {
  if (!val) return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd');
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy/MM/dd');
  }
  var parsed = new Date(val);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, 'Asia/Taipei', 'yyyy/MM/dd');
  }
  return String(val).replace(/-/g, '/').split('T')[0];
}

/**
 * 取得未同步至電腦的記帳
 */
function getPendingLedgerRecords() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INBOX);
  if (!sheet) return [];

  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];

  var pending = [];
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    var isSynced = row[9] === true || String(row[9]).toLowerCase() === 'true';
    if (!isSynced && row[0]) {
      pending.push({
        id: String(row[0]),
        date: formatRowDate(row[1]),
        type: String(row[2]),
        category: String(row[3]),
        amount: Number(row[4]) || 0,
        account: String(row[5]),
        toAccount: String(row[6] || ''),
        note: String(row[7] || ''),
        createdAt: String(row[8] || ''),
        rowIndex: i + 1
      });
    }
  }
  return pending;
}

/**
 * 取得所有記帳紀錄 (支援全量歷史補拉)
 */
function getAllLedgerRecords(limit) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INBOX);
  if (!sheet) return [];

  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];

  var all = [];
  var start = limit ? Math.max(1, rows.length - limit) : 1;
  for (var i = start; i < rows.length; i++) {
    var row = rows[i];
    if (row[0]) {
      all.push({
        id: String(row[0]),
        date: formatRowDate(row[1]),
        type: String(row[2]),
        category: String(row[3]),
        amount: Number(row[4]) || 0,
        account: String(row[5]),
        toAccount: String(row[6] || ''),
        note: String(row[7] || ''),
        createdAt: String(row[8] || ''),
        synced: row[9] === true || String(row[9]).toLowerCase() === 'true',
        rowIndex: i + 1
      });
    }
  }
  return all;
}

/**
 * 將記帳標記為已同步
 */
function markLedgerRecordsAsSynced(idList) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INBOX);
  if (!sheet || !idList || idList.length === 0) return;

  var idSet = {};
  for (var k = 0; k < idList.length; k++) {
    idSet[idList[k]] = true;
  }

  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var recordId = String(rows[i][0]);
    if (idSet[recordId] && rows[i][9] !== true) {
      sheet.getRange(i + 1, 10).setValue(true);
    }
  }
}

/**
 * 取得最近 N 筆記帳（供手機端顯示最近清單）
 */
function getRecentInboxRecords(limit) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INBOX);
  if (!sheet) return [];

  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];

  var records = [];
  var start = Math.max(1, rows.length - (limit || 15));
  for (var i = rows.length - 1; i >= start; i--) {
    var row = rows[i];
    records.push({
      id: String(row[0]),
      date: formatRowDate(row[1]),
      type: String(row[2]),
      category: String(row[3]),
      amount: Number(row[4]) || 0,
      account: String(row[5]),
      toAccount: String(row[6] || ''),
      note: String(row[7] || ''),
      synced: row[9] === true || String(row[9]).toLowerCase() === 'true'
    });
  }
  return records;
}

// ==========================================
// 4. 輔助與安全工具函式
// ==========================================

function getStoredPin() {
  var props = PropertiesService.getScriptProperties();
  var pin = props.getProperty('MOBILE_PIN');
  return pin ? pin.trim() : DEFAULT_PIN;
}

function verifySyncToken(token) {
  var props = PropertiesService.getScriptProperties();
  var savedToken = props.getProperty('SYNC_TOKEN');
  var targetToken = savedToken ? savedToken.trim() : DEFAULT_SYNC_TOKEN;
  return token && token.trim() === targetToken;
}

function createJsonResponse(data, status) {
  var output = ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
  return output;
}

// ==========================================
// 5. 試算表自訂功能選單
// ==========================================
function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu('📱 資產工作台管理')
    .addItem('🔑 重設手機 PIN 碼', 'menuResetPin')
    .addItem('🛡️ 查看同步 Token', 'menuShowSyncToken')
    .addItem('⚡ 初始化/重整資料表', 'ensureDatabaseReady')
    .addToUi();
}

function menuResetPin() {
  var ui = SpreadsheetApp.getUi();
  var response = ui.prompt('【重設手機 PIN 碼】', '請輸入新的 6 位數數字 PIN 碼：', ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() === ui.Button.OK) {
    var newPin = response.getResponseText().trim();
    if (newPin.length >= 4) {
      PropertiesService.getScriptProperties().setProperty('MOBILE_PIN', newPin);
      ui.alert('成功', '手機 PIN 碼已更新為：' + newPin, ui.ButtonSet.OK);
    } else {
      ui.alert('錯誤', 'PIN 碼長度過短，請至少輸入 4 碼', ui.ButtonSet.OK);
    }
  }
}

function menuShowSyncToken() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('SYNC_TOKEN') || DEFAULT_SYNC_TOKEN;
  ui.alert('【同步金鑰資訊】', '目前電腦端同步 Token 為：\n\n' + token + '\n\n請將此 Token 填入電腦端設定中以進行雙向同調。', ui.ButtonSet.OK);
}
