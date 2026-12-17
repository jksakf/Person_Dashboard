/**
 * 個人資產一體化工作台 - 主應用控制器 (WorkbenchApp v1.3.0)
 * 職責：5 大獨立全寬度視圖切換、Datalist 智慧連動、FIFO 金融計算、滑出抽屜與傳統儀表板同步
 * 編碼：UTF-8 with BOM
 */

class WorkbenchApp {
    constructor() {
        this.engine = new WorkbenchEngine();
        this.storage = (typeof window !== 'undefined' && window.appStorage) ? window.appStorage : new StorageService();
        this.data = {
            meta: {
                version: "1.3.0",
                lastUpdated: new Date().toISOString(),
                feeRates: { stockFeeRate: 0.001425, stockTaxRate: 0.003, minFee: 20 },
                stockDict: [],
                accountList: []
            },
            bankAssets: [],
            transactions: [],
            realizedPnL: [],
            latestPrices: {},
            monthlySnapshots: {},
            dailyRecords: []
        };

        this.currentView = 'overview'; // 'overview' | 'bank' | 'stock' | 'history' | 'pnl' | 'daily'
        this.historySearch = '';
        this.historyFilterAction = 'ALL';
        this.historyMarketFilter = 'ALL';
        this.pnlSearch = '';
        this.selectedBankMonth = '';
        this.expandedHoldings = new Set();
        this.stockSortKey = 'marketValue'; // 'marketValue' | 'unrealizedPnL' | 'unrealizedRate' | 'shares'
        this.stockSortOrder = 'desc';      // 'desc' | 'asc'
        this.historySortKey = 'date';      // 'date' | 'amount'
        this.historySortOrder = 'desc';    // 'desc' | 'asc'
        this.pnlDateRangeType = 'ALL';     // 'ALL' | 'YTD' | '1Y' | '3M' | '1M' | 'CUSTOM'
        this.pnlStartDate = '';
        this.pnlEndDate = '';

        // 月度結算總表展開狀態
        this.isLedgerExpanded = false;
        this.trendTimeRange = 'ALL'; // '6M' | '1Y' | '3Y' | 'ALL'
        this.pnlPieType = 'profit';  // 'profit' | 'loss' | 'comparison'

        // 抽屜編輯狀態
        this.isDrawerOpen = false;
        this.editingType = null; // 'transaction' | 'bankAsset'
        this.editingItem = null;

        // 常用清單管理狀態
        this.isListModalOpen = false;
        this.currentDictTab = 'stock'; // 'stock' | 'account'
        this.stockDictFilter = '';
        this.accountDictFilter = '';

        this.saveTimeout = null;
        this.charts = {
            trend: null,
            doughnut: null,
            bar: null,
            bankShare: null,
            stockWeight: null,
            realizedWeight: null
        };
        // ==========================================
        // 實例化獨立視圖模組 (View Modules)
        // ==========================================
        this.overviewView = typeof OverviewView !== 'undefined' ? new OverviewView(this) : null;
        this.bankView = typeof BankView !== 'undefined' ? new BankView(this) : null;
        this.stockView = typeof StockView !== 'undefined' ? new StockView(this) : null;
        this.historyView = typeof HistoryView !== 'undefined' ? new HistoryView(this) : null;
        this.pnlView = typeof PnLView !== 'undefined' ? new PnLView(this) : null;
        this.drawerView = typeof DrawerView !== 'undefined' ? new DrawerView(this) : null;
        this.dailyLedgerView = typeof DailyLedgerView !== 'undefined' ? new DailyLedgerView(this) : null;
        this.dailyView = this.dailyLedgerView;

        // 自動將視圖方法綁定至 app 實例，100% 保持 HTML onclick 與既有調用簽名相容
        [this.overviewView, this.bankView, this.stockView, this.historyView, this.pnlView, this.drawerView, this.dailyLedgerView].forEach(v => this._registerView(v));
    }

    _registerView(viewInstance) {
        if (!viewInstance) return;
        const proto = Object.getPrototypeOf(viewInstance);
        Object.getOwnPropertyNames(proto).forEach(name => {
            if (name !== 'constructor' && typeof viewInstance[name] === 'function') {
                // 核心防護：嚴禁子視圖方法覆寫 WorkbenchApp 自身已定義的原生核心方法 (如 saveData, loadData, switchView 等)
                if (typeof this[name] === 'function') return;
                this[name] = viewInstance[name].bind(this);
            }
        });
    }

    async init() {
        this.initTheme();
        await this.loadData();
        this.initDatalists();
        this.bindEvents();
        this.updateInitialSyncStatus();
        this.startHeartbeat();
        this.checkDailySnapshot();
        this.checkAutoCloudSync();
        this.startCloudSyncPolling();
        this.initFirebase();
        this.switchView('overview');
        this.showToast('個人資產工作台 PRO v2.0 就緒', 'success');
    }

    // ==========================================
    // 網頁活躍心跳續約 (與本地 Node 服務保持連線)
    // ==========================================
    startHeartbeat() {
        const baseUrl = this.getApiBaseUrl();
        const sendBeat = () => {
            try {
                fetch(`${baseUrl}/api/heartbeat`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    keepalive: true
                }).catch(() => {});
            } catch (e) {}
        };

        // 立即發送第一次心跳
        sendBeat();

        // 每 5 秒定期心跳續約 (伺服器無心跳 5 分鐘自動安全退出)
        if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
        this.heartbeatInterval = setInterval(sendBeat, 5000);

        // 當分頁重新回到前景或獲得焦點時，立即主動發送心跳確保連線不中斷
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                sendBeat();
            }
        });
        window.addEventListener('focus', sendBeat);
    }

    initTheme() {
        const savedTheme = localStorage.getItem('wb_theme') || 'dark';
        document.documentElement.setAttribute('data-theme', savedTheme);
        this.updateThemeButton(savedTheme);
    }

    toggleTheme() {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('wb_theme', next);
        this.updateThemeButton(next);
        if (this.currentView === 'overview') {
            this.renderCharts();
        } else if (this.currentView === 'stock') {
            this.renderHoldingsTable();
        } else if (this.currentView === 'pnl') {
            this.renderPnLTable();
        }
    }

    updateThemeButton(theme) {
        const btn = document.getElementById('themeToggleBtn');
        if (btn) {
            btn.innerHTML = theme === 'dark' ? '☀️ 淺色' : '🌙 深色';
        }
    }

    async loadData() {
        try {
            await this.storage.migrateFromLocalStorage('assets_data');
            const cached = await this.storage.get('assets_data');

            // 優先獲取伺服器端 assets_data.json 最新狀態 (加入防快取參數與 UTF-8 BOM 防呆過濾)
            let serverData = null;
            try {
                const res = await fetch('assets_data.json?_t=' + Date.now());
                if (res.ok) {
                    const text = await res.text();
                    serverData = JSON.parse(text.replace(/^\uFEFF/, ''));
                }
            } catch (err) {
                console.warn('載入 assets_data.json 失敗:', err);
            }

            if (serverData && ((serverData.transactions && serverData.transactions.length > 0) || (serverData.bankAssets && serverData.bankAssets.length > 0))) {
                // 檢查本地快取 (IndexedDB) 是否有尚未成功落盤的更新資料 (涵蓋日常流水、排程與股票交易)
                const rescueRes = (this.engine && typeof this.engine.rescueUnsyncedCacheData === 'function')
                    ? this.engine.rescueUnsyncedCacheData(serverData, cached)
                    : { needRescueSync: false, rescuedDailyCount: 0, rescuedRuleCount: 0, rescuedTxCount: 0, syncedBankCount: 0 };

                if (rescueRes.needRescueSync) {
                    console.warn('[Rescue] 偵測到本地快取有尚未寫入磁碟之紀錄，啟動智慧合併與救援:', rescueRes);
                }

                this.data = serverData;
                if (this.storage) {
                    await this.storage.set('assets_data', serverData);
                }

                if (rescueRes.needRescueSync) {
                    if (typeof window !== 'undefined') window.hasUnsavedDiskChanges = true;
                    setTimeout(async () => {
                        const ok = await this.syncToDisk();
                        if (ok) {
                            if (typeof window !== 'undefined') window.hasUnsavedDiskChanges = false;
                            const parts = [];
                            if (rescueRes.rescuedTxCount > 0) parts.push(`${rescueRes.rescuedTxCount} 筆股票交易`);
                            if (rescueRes.rescuedDailyCount > 0) parts.push(`${rescueRes.rescuedDailyCount} 筆日常流水`);
                            if (rescueRes.rescuedRuleCount > 0) parts.push(`${rescueRes.rescuedRuleCount} 筆週期排程`);
                            this.showToast(`🛡️ 成功救援並補寫入上次未落盤之紀錄（${parts.join('、') || '快取異動'}）至實體磁碟！`, 'success');
                        }
                    }, 500);
                }
            } else if (cached && ((cached.transactions && cached.transactions.length > 0) || (cached.bankAssets && cached.bankAssets.length > 0))) {
                // 僅在無伺服器 (如 file:/// 模式或連線失敗) 時使用瀏覽器本機快取
                this.data = cached;
            }
        } catch (e) {
            console.warn('載入 assets_data 失敗，改用預設結構:', e);
        }

        this.data.latestPrices = this.data.latestPrices || {};
        this.data.monthlySnapshots = this.data.monthlySnapshots || {};
        this.data.installmentPlans = this.data.installmentPlans || [];

        // v2.1 台新信用卡雙分期 ($26,600/12期 與 $5,243/6期) 備忘初始化
        if (this.data.installmentPlans && this.data.installmentPlans.length > 0) {
            this.data.installmentPlans.forEach(p => {
                if (p.id === 'inst_taishin_26600_12m') p.title = p.title || 'S26手機';
                if (p.id === 'inst_taishin_5243_6m') p.title = p.title || '藍芽耳機';
                if (Array.isArray(p.postedMonths) && p.postedMonths.includes('2026/10')) {
                    p.postedMonths = p.postedMonths.filter(m => m !== '2026/10');
                }
            });
        }

        // 清理可能殘留在瀏覽器快取中的 10/31 虛擬分期交易
        if (this.data.dailyRecords && Array.isArray(this.data.dailyRecords)) {
            this.data.dailyRecords = this.data.dailyRecords.filter(r => !(
                r.date === '2026/10/31' &&
                r.account === '台新信用卡(負債)' &&
                (r.installmentPlanId || (r.note && r.note.includes('[分期')))
            ));
        }

        // 清洗 meta.accountList 雜質防呆 (避免舊快取殘留 [object Object])
        if (this.data.meta && Array.isArray(this.data.meta.accountList)) {
            this.data.meta.accountList = this.data.meta.accountList
                .map(a => (typeof a === 'string' ? a : (a && (a.value || a.name || ''))))
                .filter(a => typeof a === 'string' && a.trim() && !a.includes('[object'))
                .map(a => a.trim());
            this.data.meta.accountList = Array.from(new Set(this.data.meta.accountList));
        }

        if (this.data.meta && this.data.meta.feeRates) {
            this.engine = new WorkbenchEngine(this.data.meta.feeRates);
        }

        // 自動讀取並同步 stock_list.txt 與 account_list.txt 的最新內容
        try {
            const stockRes = await fetch('stock_list.txt');
            if (stockRes.ok) {
                const text = await stockRes.text();
                const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                this.data.meta.stockDict = this.data.meta.stockDict || [];
                lines.forEach(line => {
                    const parts = line.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
                    if (parts.length >= 3) {
                        const [market, symbol, name] = parts;
                        const existing = this.data.meta.stockDict.find(s => s.symbol === symbol);
                        if (!existing) {
                            this.data.meta.stockDict.push({ market, symbol, name });
                        } else {
                            existing.name = name;
                            existing.market = market;
                        }
                    }
                });
            }
        } catch { }

        try {
            const accRes = await fetch('account_list.txt');
            if (accRes.ok) {
                const text = await accRes.text();
                const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.trim().replace(/^"|"$/g, '')).filter(Boolean);
                if (lines.length > 0) {
                    const set = new Set([...(this.data.meta.accountList || []), ...lines]);
                    this.data.meta.accountList = Array.from(set);
                }
            }
        } catch { }

        // 預設常用字典種子 (若未讀取到任何清單則預載，確保本地 file:/// 模式下拉清單正常運作)
        if (!this.data.meta.stockDict || this.data.meta.stockDict.length === 0) {
            this.data.meta.stockDict = [
                { market: 'ETF', symbol: '006208', name: '富邦台50' },
                { market: '台股', symbol: '3576', name: '聯合再生' },
                { market: '台股', symbol: '3211', name: '順達' },
                { market: '台股', symbol: '1503', name: '士電' },
                { market: 'ETF', symbol: '00919', name: '群益台灣精選高息' },
                { market: '台股', symbol: '1815', name: '富喬' },
                { market: '台股', symbol: '2344', name: '華邦電' },
                { market: '台股', symbol: '3260', name: '威剛' },
                { market: '台股', symbol: '3481', name: '群創' },
                { market: '台股', symbol: '2455', name: '全新' },
                { market: '台股', symbol: '2408', name: '南亞科' },
                { market: '台股', symbol: '2313', name: '華通' },
                { market: '台股', symbol: '6290', name: '良維' },
                { market: '台股', symbol: '1303', name: '南亞' },
                { market: '台股', symbol: '4906', name: '正文' },
                { market: '台股', symbol: '3450', name: '聯鈞' },
                { market: '台股', symbol: '6278', name: '台表科' },
                { market: '台股', symbol: '6451', name: '訊芯-KY' },
                { market: '台股', symbol: '4958', name: '臻鼎-KY' },
                { market: '台股', symbol: '3357', name: '臺慶科' },
                { market: '台股', symbol: '2327', name: '國巨' },
                { market: '台股', symbol: '4991', name: '環宇-KY' },
                { market: '台股', symbol: '2472', name: '立隆電' },
                { market: '台股', symbol: '2308', name: '台達電' },
                { market: '台股', symbol: '5314', name: '世紀' }
            ];
        }

        if (!this.data.meta.accountList || this.data.meta.accountList.length === 0) {
            this.data.meta.accountList = [
                '富邦', '元大CMA', '元大', '國泰證券交割戶', '將來', '台新Richart',
                'ipass', '國泰(青年子帳戶)', 'LINEPAY', '休閒金', '股票(國泰)',
                '股票(元大)', '富邦信用卡(負債)', '台新信用卡(負債)'
            ];
        }

        // 初始化最新銀行月份快照
        const months = this.getAvailableBankMonths();
        if (months.length > 0) {
            this.selectedBankMonth = months[0];
        }
    }

    initDatalists() {
        // 1. 建立股票候選池 (整合 meta.stockDict 與所有交易歷史)
        const stockMap = new Map();
        (this.data.meta.stockDict || []).forEach(s => {
            if (s.symbol) stockMap.set(s.symbol.trim(), s.name || '');
        });
        (this.data.transactions || []).forEach(t => {
            if (t.symbol && !stockMap.has(t.symbol.trim())) {
                stockMap.set(t.symbol.trim(), t.name || '');
            }
        });

        const stockDatalistEl = document.getElementById('stockCodeList');
        if (stockDatalistEl) {
            let optionsHtml = '';
            stockMap.forEach((name, symbol) => {
                optionsHtml += `<option value="${symbol}">${symbol} - ${name}</option>`;
            });
            stockDatalistEl.innerHTML = optionsHtml;
        }

        // 2. 建立銀行帳戶候選池 (嚴格防禦性過濾，杜絕 [object Object] 等快取雜質)
        const accountSet = new Set();
        (this.data.meta.accountList || []).forEach(acc => {
            const str = typeof acc === 'string' ? acc.trim() : (acc && (acc.value || acc.name || ''));
            if (str && typeof str === 'string' && !str.includes('[object')) {
                accountSet.add(str);
            }
        });
        (this.data.bankAssets || []).forEach(b => {
            const str = typeof b.bankName === 'string' ? b.bankName.trim() : '';
            if (str && !str.includes('[object') && str !== '銀行帳戶') {
                accountSet.add(str);
            }
        });

        const bankDatalistEl = document.getElementById('bankAccountList');
        if (bankDatalistEl) {
            let optionsHtml = '';
            accountSet.forEach(acc => {
                optionsHtml += `<option value="${acc}">${acc}</option>`;
            });
            bankDatalistEl.innerHTML = optionsHtml;
        }
    }

    bindEvents() {
        // 頁面重整或關閉時，若正在同步寫入實體磁碟，提供防中斷保護
        window.addEventListener('beforeunload', (e) => {
            if (window.isSavingToDisk || window.hasUnsavedDiskChanges || this.saveTimeout) {
                e.preventDefault();
                e.returnValue = '資料尚未完全同步寫入實體磁碟，此時離開或重新整理可能導致變更遺失，確定要關閉嗎？';
                return e.returnValue;
            }
        });

        // Esc 鍵關閉彈窗、選單或抽屜
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closeToolsMenu();
                this.closeTimeMachineModal();
                if (this.isListModalOpen) {
                    this.closeListManagerModal();
                } else if (this.isDrawerOpen) {
                    this.closeDrawer();
                }
            }
        });

        // 點擊外部自動收起系統工具下拉選單
        document.addEventListener('click', (e) => {
            const dropdown = document.getElementById('systemToolsDropdown');
            if (dropdown && !dropdown.contains(e.target)) {
                this.closeToolsMenu();
            }
        });
    }

    toggleToolsMenu(e) {
        if (e) e.stopPropagation();
        const menu = document.getElementById('systemToolsMenu');
        if (menu) {
            menu.classList.toggle('show');
        }
    }

    closeToolsMenu() {
        const menu = document.getElementById('systemToolsMenu');
        if (menu) {
            menu.classList.remove('show');
        }
    }

    // ==========================================
    // 視圖切換 (View Switching)
    // ==========================================
    switchView(viewName) {
        this.currentView = viewName;

        // 更新頂部頁籤 Active 狀態
        document.querySelectorAll('.wb-nav-tab').forEach(tab => {
            tab.classList.toggle('active', tab.getAttribute('data-view') === viewName);
        });

        // 切換主畫面 5 大獨立區塊
        document.querySelectorAll('.wb-view').forEach(viewEl => {
            viewEl.classList.toggle('active', viewEl.id === `view-${viewName}`);
        });

        // 依據進入的視圖執行全景渲染
        this.renderMetrics();
        if (viewName === 'overview') {
            this.renderCharts();
            this.renderMonthlyLedger();
        } else if (viewName === 'bank') {
            this.renderBankTable();
        } else if (viewName === 'stock') {
            this.renderHoldingsTable();
        } else if (viewName === 'history') {
            this.renderHistoryTable();
        } else if (viewName === 'pnl') {
            this.renderPnLTable();
        } else if (viewName === 'daily') {
            if (typeof this.renderDailyLedger === 'function') {
                this.renderDailyLedger();
            } else if (this.dailyLedgerView && typeof this.dailyLedgerView.renderDailyLedger === 'function') {
                this.dailyLedgerView.renderDailyLedger();
            }
        }
    }

    renderAll() {
        this.renderMetrics();
        if (this.currentView === 'overview') {
            this.renderCharts();
            this.renderMonthlyLedger();
        }
        else if (this.currentView === 'bank') this.renderBankTable();
        else if (this.currentView === 'stock') this.renderHoldingsTable();
        else if (this.currentView === 'history') this.renderHistoryTable();
        else if (this.currentView === 'pnl') this.renderPnLTable();
        else if (this.currentView === 'daily') {
            if (typeof this.renderDailyLedger === 'function') {
                this.renderDailyLedger();
            } else if (this.dailyLedgerView && typeof this.dailyLedgerView.renderDailyLedger === 'function') {
                this.dailyLedgerView.renderDailyLedger();
            }
        }
    }

    // ==========================================
    // 儲存與同步機制 (IndexedDB & Legacy Sync)
    // ==========================================
    scheduleAutoSave() {
        if (this.saveTimeout) clearTimeout(this.saveTimeout);
        this.saveTimeout = setTimeout(async () => {
            await this.saveData();
        }, 300);
    }

    async saveData() {
        if (typeof window !== 'undefined') window.isSavingToDisk = true;
        let syncSuccess = false;
        try {
            this.data.meta.lastUpdated = new Date().toISOString();
            await this.storage.set('assets_data', this.data);

            // 自動雙向同步至後端實體磁碟 (assets_data.json)
            syncSuccess = await this.syncToDisk();
            if (syncSuccess) {
                if (typeof window !== 'undefined') window.hasUnsavedDiskChanges = false;
            } else {
                if (typeof window !== 'undefined') window.hasUnsavedDiskChanges = true;
                const reasonText = this.lastSyncError ? `（原因：${this.lastSyncError}）` : '';
                this.showToast(`⚠️ 實體磁碟同步失敗${reasonText}！已暫存在瀏覽器快取中，請勿關閉網頁。`, 'danger');
            }
        } catch (e) {
            console.error('儲存失敗:', e);
            if (typeof window !== 'undefined') window.hasUnsavedDiskChanges = true;
            this.showToast('本地儲存失敗: ' + (e.message || e), 'danger');
        } finally {
            if (typeof window !== 'undefined') window.isSavingToDisk = false;
        }
        return syncSuccess;
    }

    updateInitialSyncStatus() {
        const isFile = window.location.protocol === 'file:';
        if (isFile) {
            this.setSyncBadge('offline', '⚠️ 本地快取模式', '目前以 file:/// 開啟，資料僅存於瀏覽器快取；請使用 Start-Workbench.bat 啟用磁碟同步');
        } else {
            const timeStr = this.data?.meta?.lastUpdated ? new Date(this.data.meta.lastUpdated).toLocaleTimeString('zh-TW', { hour12: false }) : '';
            this.setSyncBadge('online', `🟢 已同步磁碟${timeStr ? ` (${timeStr})` : ''}`, '本機微服務已連線，所有異動均即時安全寫入 assets_data.json');
        }
    }

    setSyncBadge(status, text, title) {
        const badge = document.getElementById('syncStatusBadge');
        if (!badge) return;
        badge.className = `wb-sync-badge-pill ${status}`;
        const textEl = badge.querySelector('.sync-text');
        if (textEl) textEl.textContent = text;
        if (title) badge.title = title;
    }

    async syncToDisk() {
        const baseUrl = this.getApiBaseUrl();
        this.lastSyncError = '';
        this.setSyncBadge('syncing', '⏳ 同步寫入中...', '正在將異動資料原子化寫入磁碟 assets_data.json');

        try {
            const res = await fetch(`${baseUrl}/api/save-all-data`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify(this.data)
            });

            let json = null;
            try {
                json = await res.json();
            } catch { }

            if (!res.ok) {
                throw new Error((json && json.error) ? json.error : `HTTP ${res.status}`);
            }
            if (json && json.success) {
                const nowStr = new Date().toLocaleTimeString('zh-TW', { hour12: false });
                this.setSyncBadge('online', `🟢 已同步磁碟 (${nowStr})`, '已成功寫入 assets_data.json，並自動備份至 assets_data.backup.json');
                return true;
            } else {
                throw new Error((json && json.error) || '磁碟寫入異常');
            }
        } catch (err) {
            this.lastSyncError = err.message || String(err);
            const isFile = window.location.protocol === 'file:';
            if (isFile) {
                this.setSyncBadge('offline', '⚠️ 本地快取模式', '目前以 file:/// 瀏覽，僅儲存於瀏覽器 IndexedDB，請執行 Start-Workbench.bat 啟動磁碟自動同步');
            } else {
                this.setSyncBadge('error', '⚠️ 磁碟同步失敗', `寫入實體磁碟失敗: ${this.lastSyncError} (已保存在本地 IndexedDB)`);
            }
            return false;
        }
    }

    // ==========================================
    // 匯出 CSV 與 JSON 備份
    // ==========================================
    exportJson() {
        const jsonStr = JSON.stringify(this.data, null, 2);
        const blob = DataConverter.createUtf8BomBlob(jsonStr, 'application/json;charset=utf-8');
        const filename = `assets_data_backup_${new Date().toISOString().slice(0, 10)}.json`;
        DataConverter.downloadBlob(blob, filename);
        this.showToast('已匯出完整 JSON 備份', 'success');
    }

    exportCsv(type) {
        if (type === 'transactions') {
            const csv = DataConverter.generateTransactionsCsv(this.data.transactions);
            const blob = DataConverter.createUtf8BomBlob(csv);
            DataConverter.downloadBlob(blob, `transactions_${new Date().toISOString().slice(0, 10)}.csv`);
            this.showToast('已匯出交易紀錄 CSV', 'success');
        } else if (type === 'bankAssets') {
            const csv = DataConverter.generateBankAssetsCsv(this.data.bankAssets);
            const blob = DataConverter.createUtf8BomBlob(csv);
            DataConverter.downloadBlob(blob, `bank_assets_${new Date().toISOString().slice(0, 10)}.csv`);
            this.showToast('已匯出銀行資產 CSV', 'success');
        } else if (type === 'realizedPnL') {
            const list = this.getFilteredRealizedPnLList();
            const headers = ['日期', '市場', '股票代號', '股票名稱', '幣別', '賣出股數', '匯率', '總成本(原幣)', '賣出價(原幣)', '已實現損益(原幣)', '總成本(台幣)', '賣出價(台幣)', '已實現損益(台幣)', '報酬率%'];
            const rows = list.map(p => [
                `"${p.closeDate || p.date}"`,
                `"${p.market || '台股'}"`,
                `"${p.symbol}"`,
                `"${p.name || ''}"`,
                `"${p.currency || 'TWD'}"`,
                `"${p.shares}"`,
                `"${p.exchangeRate || 1.0}"`,
                `"${p.costBasisOriginal || p.costBasis}"`,
                `"${p.sellRevenueOriginal || p.sellRevenue}"`,
                `"${p.netProfitOriginal || p.netProfit}"`,
                `"${p.costBasis}"`,
                `"${p.sellRevenue}"`,
                `"${p.netProfit}"`,
                `"${p.profitRate || 0}%"`
            ].join(','));
            const csv = [headers.join(','), ...rows].join('\r\n');
            const blob = DataConverter.createUtf8BomBlob(csv);
            DataConverter.downloadBlob(blob, `realized_pnl_${new Date().toISOString().slice(0, 10)}.csv`);
            this.showToast('已匯出已實現損益 CSV', 'success');
        }
    }

    importJsonFile(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const cleanText = (e.target.result || '').replace(/^\uFEFF/, '');
                const parsed = JSON.parse(cleanText);
                if (parsed.transactions && parsed.bankAssets) {
                    this.data = parsed;
                    await this.saveData();
                    this.initDatalists();
                    this.renderAll();
                    this.showToast('成功匯入並套用 JSON 備份', 'success');
                } else {
                    alert('匯入的 JSON 格式不符合資產資料庫結構');
                }
            } catch (err) {
                alert('JSON 解析失敗，請確認檔案格式是否正確');
            }
        };
        reader.readAsText(file);
    }

    showToast(message, type = 'info') {
        let container = document.getElementById('toastContainer');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toastContainer';
            container.className = 'wb-toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `wb-toast ${type}`;
        toast.innerHTML = message;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 200);
        }, 2500);
    }

    // ==========================================
    // 🛡️ 資料庫時光機與歷史快照 (Time Machine)
    // ==========================================
    async checkDailySnapshot() {
        if (window.location.protocol === 'file:') return;
        try {
            const todayStr = new Date().toISOString().slice(0, 10);
            const lastDaily = localStorage.getItem('last_daily_snapshot_date');
            if (lastDaily !== todayStr) {
                const res = await fetch(`${this.getApiBaseUrl()}/api/snapshots/create`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                    body: JSON.stringify({ tag: 'daily', note: '每日首次自動快照' })
                });
                if (res.ok) {
                    localStorage.setItem('last_daily_snapshot_date', todayStr);
                }
            }
        } catch (e) {
            console.warn('[TimeMachine] 每日快照建立失敗:', e);
        }
    }

    async openTimeMachineModal() {
        const backdrop = document.getElementById('timeMachineBackdrop');
        const modal = document.getElementById('timeMachineModal');
        if (backdrop) backdrop.classList.add('active');
        if (modal) modal.classList.add('active');
        this.selectedSnapshotFile = null;
        await this.loadSnapshotsList();
    }

    closeTimeMachineModal() {
        const backdrop = document.getElementById('timeMachineBackdrop');
        const modal = document.getElementById('timeMachineModal');
        if (backdrop) backdrop.classList.remove('active');
        if (modal) modal.classList.remove('active');
    }

    async loadSnapshotsList() {
        const container = document.getElementById('tmSnapshotListContainer');
        const countEl = document.getElementById('tmSnapshotCount');
        if (!container) return;

        container.innerHTML = '<div style="text-align:center; padding:2rem; color:var(--text-muted);">正在載入快照...</div>';

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/snapshots/list`);
            const json = await res.json();
            if (!json.success || !json.snapshots) throw new Error(json.error || '載入失敗');

            this.snapshotsCache = json.snapshots;
            if (countEl) countEl.textContent = json.snapshots.length;

            if (json.snapshots.length === 0) {
                container.innerHTML = '<div style="text-align:center; padding:2rem; color:var(--text-muted);">尚未建立任何快照版本</div>';
                const actionRow = document.getElementById('tmDiffActionRow');
                if (actionRow) actionRow.style.display = 'none';
                return;
            }

            container.innerHTML = json.snapshots.map(s => {
                let tagBadge = '<span class="wb-tag" style="font-size:0.68rem;">手動</span>';
                if (s.tag === 'daily') tagBadge = '<span class="wb-tag info" style="font-size:0.68rem;">每日自動</span>';
                else if (s.tag === 'pre-restore') tagBadge = '<span class="wb-tag warning" style="font-size:0.68rem;">還原前保護</span>';

                const timeStr = new Date(s.createdAt).toLocaleString('zh-TW', { hour12: false });
                const netWorthStr = s.summary && s.summary.netWorth != null ? `$${Math.round(s.summary.netWorth).toLocaleString()}` : '—';
                const sizeKb = (s.size / 1024).toFixed(1);

                return `
                    <div class="wb-tm-snapshot-card ${this.selectedSnapshotFile === s.filename ? 'active' : ''}" 
                         onclick="app.selectSnapshot('${s.filename}')">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="display:flex; align-items:center; gap:0.35rem;">
                                ${tagBadge}
                                <span style="font-weight:700; font-size:0.82rem; color:var(--text-color);">${s.note || (s.tag === 'daily' ? '每日基準快照' : '資料庫備份')}</span>
                            </div>
                            <span class="mono" style="font-size:0.75rem; color:#38bdf8; font-weight:700;" title="快照存檔當下的總資產淨值">淨值 ${netWorthStr}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.7rem; color:var(--text-muted); margin-top:0.2rem;">
                            <span>🕒 ${timeStr}</span>
                            <span>${sizeKb} KB</span>
                        </div>
                    </div>
                `;
            }).join('');

            // 若尚未選擇且有快照，預設自動選取第一筆
            if (!this.selectedSnapshotFile && json.snapshots.length > 0) {
                this.selectSnapshot(json.snapshots[0].filename);
            }
        } catch (e) {
            container.innerHTML = `<div style="text-align:center; padding:2rem; color:var(--danger);">載入失敗: ${e.message}</div>`;
        }
    }

    async selectSnapshot(filename) {
        this.selectedSnapshotFile = filename;
        // 更新 active 樣式
        document.querySelectorAll('.wb-tm-snapshot-card').forEach(el => el.classList.remove('active'));
        const container = document.getElementById('tmSnapshotListContainer');
        if (container) {
            const cards = container.querySelectorAll('.wb-tm-snapshot-card');
            cards.forEach(c => {
                if (c.getAttribute('onclick')?.includes(filename)) c.classList.add('active');
            });
        }

        const tagEl = document.getElementById('tmSelectedVersionTag');
        if (tagEl) tagEl.textContent = filename;

        const previewContainer = document.getElementById('tmDiffPreviewContainer');
        const actionRow = document.getElementById('tmDiffActionRow');
        if (!previewContainer) return;

        previewContainer.innerHTML = '<div style="text-align:center; padding:3rem; color:var(--text-muted);">正在比對資料版本差異...</div>';

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/snapshots/detail?file=${encodeURIComponent(filename)}`);
            const json = await res.json();
            if (!json.success || !json.data) throw new Error(json.error || '讀取快照失敗');

            this.selectedSnapshotData = json.data;
            this.renderDiffPreview(json.data, json.summary);
            if (actionRow) actionRow.style.display = 'flex';
        } catch (e) {
            previewContainer.innerHTML = `<div style="text-align:center; padding:3rem; color:var(--danger);">比對失敗: ${e.message}</div>`;
            if (actionRow) actionRow.style.display = 'none';
        }
    }

    renderDiffPreview(snapData, snapMeta) {
        const previewContainer = document.getElementById('tmDiffPreviewContainer');
        if (!previewContainer) return;

        // 計算目前工作台核心指標 (精準對齊金融引擎)
        let curBankTotal = 0;
        let curStockVal = 0;
        let curNetWorth = 0;
        try {
            const engine = this.overviewView?.engine || (typeof WorkbenchEngine !== 'undefined' ? new WorkbenchEngine() : null);
            if (engine) {
                const metrics = engine.computeAssetMetrics(this.data, this.data.latestPrices || {});
                curBankTotal = Math.round(metrics.bankTotalTwd || 0);
                curStockVal = Math.round(metrics.stockMarketValue || 0);
                curNetWorth = curBankTotal + curStockVal;
            }
        } catch (e) {
            console.warn('[DiffPreview] 引擎試算失敗:', e);
        }

        const snapNetWorth = snapMeta?.netWorth || 0;
        const diffNetWorth = snapNetWorth - curNetWorth;
        const diffNetWorthSign = diffNetWorth > 0 ? `+${diffNetWorth.toLocaleString()}` : diffNetWorth.toLocaleString();
        const diffNetColor = diffNetWorth > 0 ? 'var(--success)' : (diffNetWorth < 0 ? 'var(--danger)' : 'var(--text-muted)');

        const curTxCount = this.data.transactions?.length || 0;
        const snapTxCount = snapData.transactions?.length || 0;
        const diffTx = snapTxCount - curTxCount;

        const curBankCount = this.data.bankAssets?.length || 0;
        const snapBankCount = snapData.bankAssets?.length || 0;
        const diffBank = snapBankCount - curBankCount;

        const curLedgerCount = this.data.dailyRecords?.length || 0;
        const snapLedgerCount = snapData.dailyRecords?.length || 0;
        const diffLedger = snapLedgerCount - curLedgerCount;

        previewContainer.innerHTML = `
            <div style="margin-bottom:1rem;">
                <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:0.25rem;">快照存檔時間</div>
                <div style="font-weight:700; color:var(--text-color); font-size:0.95rem;">${snapMeta?.lastUpdated ? new Date(snapMeta.lastUpdated).toLocaleString('zh-TW', { hour12: false }) : '未知時間'}</div>
            </div>

            <div class="wb-tm-diff-metric-grid">
                <div class="wb-tm-diff-card">
                    <div style="font-size:0.75rem; color:var(--text-muted);">總資產淨值差異</div>
                    <div class="mono" style="font-size:1.15rem; font-weight:700; color:${diffNetColor}; margin:0.25rem 0;">
                        ${diffNetWorthSign} TWD
                    </div>
                    <div style="font-size:0.72rem; color:var(--text-muted);">
                        快照: $${Math.round(snapNetWorth).toLocaleString()} ｜ 當前: $${Math.round(curNetWorth).toLocaleString()}
                    </div>
                </div>

                <div class="wb-tm-diff-card">
                    <div style="font-size:0.75rem; color:var(--text-muted);">股票交易紀錄筆數</div>
                    <div class="mono" style="font-size:1.15rem; font-weight:700; color:var(--text-color); margin:0.25rem 0;">
                        ${snapTxCount} 筆 <span style="font-size:0.75rem; color:var(--text-muted); font-weight:normal;">(${diffTx >= 0 ? `+${diffTx}` : diffTx})</span>
                    </div>
                    <div style="font-size:0.72rem; color:var(--text-muted);">當前紀錄為 ${curTxCount} 筆</div>
                </div>

                <div class="wb-tm-diff-card">
                    <div style="font-size:0.75rem; color:var(--text-muted);">銀行帳戶資料總數</div>
                    <div class="mono" style="font-size:1.15rem; font-weight:700; color:var(--text-color); margin:0.25rem 0;">
                        ${snapBankCount} 個 <span style="font-size:0.75rem; color:var(--text-muted); font-weight:normal;">(${diffBank >= 0 ? `+${diffBank}` : diffBank})</span>
                    </div>
                    <div style="font-size:0.72rem; color:var(--text-muted);">存款總額: $${Math.round(snapMeta?.bankTotal || 0).toLocaleString()}</div>
                </div>

                <div class="wb-tm-diff-card">
                    <div style="font-size:0.75rem; color:var(--text-muted);">天天記帳流水記錄</div>
                    <div class="mono" style="font-size:1.15rem; font-weight:700; color:var(--text-color); margin:0.25rem 0;">
                        ${snapLedgerCount} 筆 <span style="font-size:0.75rem; color:var(--text-muted); font-weight:normal;">(${diffLedger >= 0 ? `+${diffLedger}` : diffLedger})</span>
                    </div>
                    <div style="font-size:0.72rem; color:var(--text-muted);">當前記帳為 ${curLedgerCount} 筆</div>
                </div>
            </div>

            <div style="font-size:0.75rem; color:var(--text-muted); background:rgba(255,255,255,0.02); padding:0.6rem 0.8rem; border-radius:var(--radius-sm); border:1px solid var(--card-border);">
                💡 還原效果說明：若選擇還原此版本，工作台資料將完全回復至此歷史快照狀態；還原前系統會自動保留還原前的一份備份，可隨時復原。
            </div>
        `;
    }

    async createManualSnapshotPrompt() {
        const note = prompt('請輸入此快照的備註或標籤 (例如: 10月對帳結算後、調整股票前):', '');
        if (note === null) return;
        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/snapshots/create`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify({ tag: 'manual', note: note.trim() })
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || '快照建立失敗');
            this.showToast('📸 快照已安全建立！', 'success');
            await this.loadSnapshotsList();
        } catch (e) {
            this.showToast('建立快照失敗: ' + e.message, 'danger');
        }
    }

    async executeRestoreSelectedSnapshot() {
        if (!this.selectedSnapshotFile) return;
        const confirmMsg = `⚠️ 確定要將工作台資料還原至此版本嗎？\n\n快照版本: ${this.selectedSnapshotFile}\n\n【安全保證】系統將在覆寫前自動為當下狀態建立一份安全備份，絕不遺失任何資料！`;
        if (!confirm(confirmMsg)) return;

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/snapshots/restore`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify({ filename: this.selectedSnapshotFile })
            });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || '還原失敗');

            this.showToast('⏪ 時光機還原成功！正在重新整理頁面...', 'success');
            setTimeout(() => {
                window.location.reload();
            }, 1000);
        } catch (e) {
            this.showToast('還原快照失敗: ' + e.message, 'danger');
        }
    }

    downloadSelectedSnapshot() {
        if (!this.selectedSnapshotData) return;
        const jsonStr = JSON.stringify(this.selectedSnapshotData, null, 2);
        const blob = DataConverter.createUtf8BomBlob(jsonStr, 'application/json;charset=utf-8');
        const filename = this.selectedSnapshotFile || `snapshot_export_${new Date().toISOString().slice(0, 10)}.json`;
        DataConverter.downloadBlob(blob, filename);
        this.showToast(`已下載快照: ${filename}`, 'success');
    }

    // ==========================================
    // 雲端手機雙向同步與真實鏡像推送 (Cloud & Mirror Push)
    // ==========================================
    initFirebase() {
        const firebaseConfig = {
            apiKey: "AIzaSyARafoeom9IhbbIQ7Nvd_FsvC8FZseHMz8",
            authDomain: "dashboard-c434d.firebaseapp.com",
            projectId: "dashboard-c434d",
            storageBucket: "dashboard-c434d.firebasestorage.app",
            messagingSenderId: "259127007006",
            appId: "1:259127007006:web:6430dce6b1cbfbf9ed1b0f",
            measurementId: "G-EKVSHPRVM3"
        };
        try {
            if (typeof firebase !== 'undefined') {
                if (!firebase.apps.length) {
                    firebase.initializeApp(firebaseConfig);
                }
                window.firestoreDb = firebase.firestore();
                console.log('[Firebase] 桌面端 Firestore 鏡像通道就緒');
            }
        } catch (e) {
            console.warn('[Firebase] 初始化桌面端失敗:', e);
        }

        // 讀取上次推播時間
        const lastPush = localStorage.getItem('ASSET_LAST_MIRROR_PUSH_TIME');
        const badgeText = document.getElementById('mirrorSyncText');
        if (badgeText && lastPush) {
            badgeText.textContent = `上次推播: ${lastPush}`;
        }
        this.listenMobileLedger();
    }

    /**
     * 監聽手機端待歸檔記帳流水
     */
    listenMobileLedger() {
        if (!window.firestoreDb) return;
        try {
            window.firestoreDb.collection('ledger_transactions').onSnapshot(snapshot => {
                const count = snapshot.size;
                const btn = document.getElementById('pullLedgerBtn');
                const badge = document.getElementById('pullLedgerCountBadge');
                if (btn && badge) {
                    if (count > 0) {
                        btn.style.display = 'inline-flex';
                        badge.textContent = count;
                    } else {
                        btn.style.display = 'none';
                    }
                }
            }, err => {
                console.warn('[Firestore] 監聽手機記帳通知:', err.message);
            });
        } catch (e) {
            console.warn('[Firestore] 初始化監聽失敗:', e);
        }
    }

    /**
     * 📥 從手機雲端拉取記帳流水並一鍵落盤
     */
    async pullAndArchiveMobileLedger() {
        const btn = document.getElementById('pullLedgerBtn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '⏳ 正在接收落盤...';
        }

        try {
            if (!window.firestoreDb) {
                this.initFirebase();
            }
            if (!window.firestoreDb) {
                throw new Error('Firebase 連線未就緒');
            }

            const snapshot = await window.firestoreDb.collection('ledger_transactions').get();
            if (snapshot.empty) {
                this.showToast('目前雲端沒有待接收的記帳紀錄', 'info');
                if (btn) btn.style.display = 'none';
                return;
            }

            const records = [];
            const docIds = [];
            snapshot.forEach(doc => {
                const d = doc.data();
                d.id = doc.id;
                records.push(d);
                docIds.push(doc.id);
            });

            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/archive-ledger`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ records })
            });
            const json = await res.json();
            if (!json.success) {
                throw new Error(json.error || '後端落盤失敗');
            }

            const batch = window.firestoreDb.batch();
            docIds.forEach(id => {
                const ref = window.firestoreDb.collection('ledger_transactions').doc(id);
                batch.delete(ref);
            });
            await batch.commit();

            await this.loadData();
            this.switchView(this.currentView || 'daily');

            const added = json.archivedCount ?? json.addedCount ?? 0;
            const reverted = json.revertedCount ?? 0;
            let toastMsg = `🎉 成功接收 ${added} 筆手機記帳，銀行帳戶餘額已自動同步！`;
            if (reverted > 0 && added > 0) {
                toastMsg = `🎉 成功接收 ${added} 筆新記帳，並同步撤回 ${reverted} 筆手機刪除紀錄（餘額已自動回補）！`;
            } else if (reverted > 0) {
                toastMsg = `🗑️ 已同步撤回 ${reverted} 筆手機端刪除之記帳，對應銀行餘額已自動回補！`;
            }
            this.showToast(toastMsg, 'success');
        } catch (err) {
            console.error('[CloudSync] 接收手機記帳失敗:', err);
            this.showToast(`接收失敗: ${err.message}`, 'danger');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '📥 接收手機記帳 <span class="wb-badge" id="pullLedgerCountBadge" style="background:#0284c7; color:#fff; padding:1px 6px; border-radius:10px; font-size:11px; margin-left:4px;">0</span>';
            }
        }
    }

    /**
     * 🚀 一鍵將電腦真實資產、14家銀行帳戶與股票 FIFO 庫存推送到手機 Firestore 鏡像
     */
    async pushRealMirrorToPhone() {
        const btn = document.getElementById('pushMirrorBtn');
        const badgeText = document.getElementById('mirrorSyncText');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '⏳ 正在推播至手機...';
        }

        try {
            if (!window.firestoreDb) {
                this.initFirebase();
            }
            if (!window.firestoreDb) {
                throw new Error('Firebase 連線未就緒，請檢查網路連線');
            }

            // 1. 組裝最新真實資產鏡像
            const metrics = this.engine.computeAssetMetrics(this.data, this.data.latestPrices || {});

            // 最新銀行帳戶
            const dates = Array.from(new Set((this.data.bankAssets || []).map(b => b.date).filter(Boolean))).sort();
            const latestDate = dates[dates.length - 1];
            const latestBankAssets = (this.data.bankAssets || []).filter(b => b.date === latestDate);

            const bankAccounts = latestBankAssets.map(b => ({
                name: b.bankName,
                balance: Math.round(Number(b.twdAmount) || Number(b.originalAmount) || 0),
                type: b.accountType || '活存',
                includeInTotal: b.includeInTotal !== false
            }));

            // 股票最新持倉
            const stockHoldings = (metrics.holdings || []).map(h => ({
                code: h.symbol,
                name: h.name,
                shares: h.shares,
                currentPrice: h.currentPrice,
                avgCost: Math.round((h.avgCost || 0) * 100) / 100,
                marketValue: Math.round(h.marketValue || 0),
                totalCost: Math.round(h.totalCost || 0),
                unrealizedPnL: Math.round(h.unrealizedPnL || 0),
                pnlPercent: Number(h.unrealizedRate || 0)
            }));

            // 附上最近 30 筆已落盤記帳流水，支援手機端「情境 B：已落盤記帳打錯一鍵撤回」
            const recentArchivedRecords = (this.data.dailyRecords || []).slice(0, 30).map(r => ({
                id: r.id,
                date: r.date,
                type: r.type,
                category: r.category,
                amount: Number(r.amount) || 0,
                reimbursableAmount: Number(r.reimbursableAmount) || 0,
                account: r.account,
                toAccount: r.toAccount || '',
                note: r.note || '',
                archivedOnPc: true
            }));

            const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
            const mirrorPayload = {
                updatedAt: nowStr,
                totalNetWorth: Math.round(metrics.netWorth || 0),
                totalStockValue: Math.round(metrics.stockMarketValue || 0),
                unrealizedPnL: Math.round(metrics.stockUnrealizedPnL || 0),
                unrealizedPnLPercent: metrics.stockTotalCost > 0 
                    ? Number(((metrics.stockUnrealizedPnL / metrics.stockTotalCost) * 100).toFixed(2)) 
                    : 0,
                totalBankCash: Math.round(metrics.bankTotalTwd || 0),
                bankAccounts: bankAccounts,
                stockHoldings: stockHoldings,
                recentArchivedRecords: recentArchivedRecords,
                expenseCategories: typeof CategoryConstants !== 'undefined'
                    ? CategoryConstants.EXPENSE_CATEGORIES
                    : ['🍜 飲食日常', '🚗 交通通勤', '🛍️ 購物消費', '☕ 飲品點心', '🏋️ 運動健身', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出'],
                incomeCategories: typeof CategoryConstants !== 'undefined'
                    ? CategoryConstants.INCOME_CATEGORIES
                    : ['💼 薪資收入', '📈 投資理財', '🎁 獎金紅利', '🤝 兼職外快', '🧧 禮金紅包', '💸 其他收入'],
                transferCategories: typeof CategoryConstants !== 'undefined'
                    ? CategoryConstants.TRANSFER_CATEGORIES
                    : ['🔄 帳戶互轉', '💳 信用卡繳款', '📉 證券交割', '💰 提領現金']
            };

            // 2. 推送至 Firestore 集合 dashboard_mirror 中的 latest 文件
            await window.firestoreDb.collection('dashboard_mirror').doc('latest').set({
                mirror: mirrorPayload,
                updatedAt: new Date().toISOString()
            });

            const shortTime = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
            localStorage.setItem('ASSET_LAST_MIRROR_PUSH_TIME', shortTime);
            if (badgeText) badgeText.textContent = `上次推播: ${shortTime}`;

            this.showToast(`🎉 真實資產鏡像推播成功！手機端開啟即可查看 ${bankAccounts.length} 帳戶與 ${stockHoldings.length} 檔持股。`, 'success');
        } catch (err) {
            console.error('[CloudSync] 推播鏡像失敗:', err);
            this.showToast(`推播失敗: ${err.message}`, 'danger');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '🚀 推送真實數據至手機';
            }
        }
    }

    async openCloudSyncModal() {
        const modal = document.getElementById('modalCloudSync');
        if (modal) modal.classList.add('active');
        await this.loadCloudSyncConfig();
    }

    closeCloudSyncModal() {
        const modal = document.getElementById('modalCloudSync');
        if (modal) modal.classList.remove('active');
    }

    async loadCloudSyncConfig() {
        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/config`);
            const json = await res.json();
            if (json.success && json.config) {
                const cfg = json.config;
                const urlInput = document.getElementById('syncGasUrlInput');
                const tokenInput = document.getElementById('syncTokenInput');
                const autoCheck = document.getElementById('syncAutoStartCheckbox');
                const statusText = document.getElementById('syncLastStatusText');

                if (urlInput) urlInput.value = cfg.gasUrl || '';
                if (tokenInput) tokenInput.value = cfg.syncToken || 'money_sync_secret_token';
                if (autoCheck) autoCheck.checked = !!cfg.autoSyncOnStart;
                if (statusText) statusText.textContent = `${cfg.lastSyncStatus || '未同步'} (${cfg.lastSyncTime || '無時間紀錄'})`;
            }
        } catch (e) {
            console.warn('[CloudSync] 載入同步設定失敗:', e);
        }
    }

    async saveCloudSyncConfigOnly() {
        const gasUrl = (document.getElementById('syncGasUrlInput')?.value || '').trim();
        const syncToken = (document.getElementById('syncTokenInput')?.value || '').trim();
        const autoSyncOnStart = !!document.getElementById('syncAutoStartCheckbox')?.checked;

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ gasUrl, syncToken, autoSyncOnStart })
            });
            const json = await res.json();
            if (json.success) {
                this.showToast('✅ 雲端同步設定已儲存', 'success');
            } else {
                throw new Error(json.error || '儲存失敗');
            }
        } catch (e) {
            this.showToast('儲存失敗: ' + e.message, 'danger');
        }
    }

    async executeCloudSyncNow() {
        await this.saveCloudSyncConfigOnly();
        const btn = document.getElementById('btnExecuteSync');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '⏳ 同步中...';
        }

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/execute`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            const json = await res.json();
            if (!json.success) {
                throw new Error(json.error || json.message || '同調失敗');
            }

            const msg = `🚀 同調成功！已從手機拉取 ${json.pulledCount} 筆新記帳，最新資產鏡像已推回雲端。`;
            this.showToast(msg, 'success');
            // 無論拉取多少筆，同步完成後立即刷新本機資料庫與當前視圖
            await this.loadData();
            this.switchView(this.currentView || 'overview');
        } catch (e) {
            this.showToast('同調失敗: ' + e.message, 'danger');
            await this.loadCloudSyncConfig();
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = '🚀 立即雙向同步';
            }
        }
    }

    async checkAutoCloudSync() {
        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/config`);
            const json = await res.json();
            if (json.success && json.config && json.config.autoSyncOnStart && json.config.gasUrl) {
                console.log('[CloudSync] 偵測到啟動自動同步...');
                const syncRes = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/execute`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({})
                });
                const result = await syncRes.json();
                if (result.success && result.pulledCount > 0) {
                    this.showToast(`☁️ 自動同調：已自手機拉取 ${result.pulledCount} 筆新記帳`, 'info');
                    await this.loadData();
                    this.switchView(this.currentView || 'overview');
                }
            }
        } catch (e) {
            console.warn('[CloudSync] 啟動自動同調失敗:', e);
        }
    }

    startCloudSyncPolling(intervalSeconds = 180) {
        if (this.cloudSyncTimer) clearInterval(this.cloudSyncTimer);

        // 每 3 分鐘背景輪詢一次
        this.cloudSyncTimer = setInterval(async () => {
            try {
                const configRes = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/config`);
                const configJson = await configRes.json();
                if (configJson.success && configJson.config && configJson.config.gasUrl) {
                    const r = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/execute`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({})
                    });
                    const res = await r.json();
                    if (res.success && res.pulledCount > 0) {
                        this.showToast(`☁️ 背景同調：已自動同步手機 ${res.pulledCount} 筆新記帳`, 'info');
                        await this.loadData();
                        this.switchView(this.currentView || 'overview');
                    }
                }
            } catch (err) {}
        }, intervalSeconds * 1000);

        // 喚醒補償：當休眠喚醒或切回工作台視窗時主動檢查
        if (!this.hasBoundVisibilitySync) {
            this.hasBoundVisibilitySync = true;
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') {
                    this.checkAutoCloudSync();
                }
            });
        }
    }

    async executeForceCloudSync() {
        await this.saveCloudSyncConfigOnly();
        const btn = document.getElementById('btnForceSync');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '⏳ 正在全量補拉歷史...';
        }

        try {
            const res = await fetch(`${this.getApiBaseUrl()}/api/cloud-sync/execute`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ forceAll: true })
            });
            const json = await res.json();
            if (!json.success) {
                throw new Error(json.error || json.message || '補拉失敗');
            }

            const count = json.pulledCount || 0;
            const msg = count > 0 
                ? `🎉 歷史補拉完成！已成功為您找回 ${count} 筆手機遺漏帳目。`
                : `✨ 檢查完成：雲端與電腦端帳目一致，無任何遺漏紀錄。`;
            this.showToast(msg, count > 0 ? 'success' : 'info');
            await this.loadCloudSyncConfig();

            // 無論補拉多少筆，點擊後一律刷新記憶體與視圖
            await this.loadData();
            this.switchView(this.currentView || 'overview');
        } catch (e) {
            this.showToast('補拉失敗: ' + e.message, 'danger');
            await this.loadCloudSyncConfig();
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = '🔄 補拉歷史全部暫存';
            }
        }
    }

    // ==========================================
    // 股票即時行情與歷史快照功能
    // ==========================================
    getApiBaseUrl() {
        if (window.location.protocol.startsWith('http')) {
            return '';
        }
        // 當使用者直接以 file:/// 協定開啟時，指向本機背景服務
        return 'http://127.0.0.1:8080';
    }

    // ==========================================
    // 銀行帳戶專屬月度對帳抽屜 (Account Reconciliation Drawer)
    // ==========================================
    openAccountReconDrawer(accountName) {
        if (!accountName) return;
        const res = this.engine.aggregateAccountLedger(accountName, this.data);
        if (!res) return;

        const backdrop = document.getElementById('accountReconBackdrop');
        const drawer = document.getElementById('accountReconDrawer');
        const titleEl = document.getElementById('reconAccountTitle');
        const heroBal = document.getElementById('reconHeroBalance');
        const heroInit = document.getElementById('reconHeroInitial');
        const heroIncExp = document.getElementById('reconHeroIncExp');
        const heroTrans = document.getElementById('reconHeroTrans');
        const container = document.getElementById('reconMonthsContainer');

        if (titleEl) titleEl.textContent = `🏦 ${accountName} - 月度收支與對帳流水`;
        if (heroBal) {
            heroBal.textContent = `$${Math.round(res.currentBalance).toLocaleString()}`;
            heroBal.style.color = res.currentBalance < 0 ? 'var(--danger)' : '#10b981';
        }
        if (heroInit) heroInit.textContent = `$${Math.round(res.initialBalance).toLocaleString()}`;
        if (heroIncExp) {
            const sign = res.totalIncomeExpense >= 0 ? '+' : '';
            heroIncExp.textContent = `${sign}$${Math.round(res.totalIncomeExpense).toLocaleString()}`;
            heroIncExp.style.color = res.totalIncomeExpense >= 0 ? '#10b981' : 'var(--danger)';
        }
        if (heroTrans) {
            const sign = res.totalTransfers >= 0 ? '+' : '';
            heroTrans.textContent = `${sign}$${Math.round(res.totalTransfers).toLocaleString()}`;
            heroTrans.style.color = res.totalTransfers >= 0 ? '#10b981' : 'var(--danger)';
        }

        if (container) {
            let html = '';
            res.months.forEach((m, idx) => {
                const incExpSign = m.incomeExpense >= 0 ? '+' : '';
                const incExpColor = m.incomeExpense >= 0 ? '#10b981' : 'var(--danger)';
                const transSign = m.transfer >= 0 ? '+' : '';
                const transColor = m.transfer >= 0 ? '#10b981' : 'var(--danger)';
                const balColor = m.balance < 0 ? 'var(--danger)' : '#10b981';

                let recordsHtml = '';
                if (m.records.length === 0) {
                    recordsHtml = '<div style="padding:0.75rem; text-align:center; font-size:0.8rem; color:var(--text-muted);">此月無逐筆記帳流水 (由資產快照倒推)</div>';
                } else {
                    recordsHtml = m.records.map(r => {
                        const isInc = r.type === 'income';
                        const isExp = r.type === 'expense';
                        const isTrans = r.type === 'transfer';
                        let sign = isInc ? '+' : (isExp ? '-' : '');
                        let color = isInc ? '#10b981' : (isExp ? 'var(--danger)' : 'var(--text-main)');
                        if (isTrans) {
                            if (r.accountDelta > 0) {
                                sign = '+';
                                color = '#10b981';
                            } else if (r.accountDelta < 0) {
                                sign = '-';
                                color = 'var(--danger)';
                            }
                        }
                        const rAmt = Math.max(0, parseFloat(r.reimbursableAmount) || 0);
                        let rBadge = '';
                        if (r.source === 'stockTransaction') {
                            if (r.type === 'income') {
                                rBadge = `<span class="wb-tag success" style="font-size:0.7rem; margin-left:4px; background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3);">💰 股利入帳</span>`;
                            } else {
                                rBadge = `<span class="wb-tag stock" style="font-size:0.7rem; margin-left:4px; background:rgba(99,102,241,0.16); color:#818cf8; border:1px solid rgba(99,102,241,0.35);">📊 證券交割</span>`;
                            }
                        } else if (rAmt > 0) {
                            if (isExp) {
                                rBadge = `<span class="wb-tag warning" style="font-size:0.7rem; margin-left:4px;">🤝代墊 $${Math.round(rAmt).toLocaleString()}</span>`;
                            } else if (isInc) {
                                rBadge = `<span class="wb-tag info" style="font-size:0.7rem; margin-left:4px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3);">🤝代墊收回</span>`;
                            }
                        }
                        const balText = (r.balanceAfter !== undefined && !isNaN(r.balanceAfter))
                            ? `<div style="font-size:0.72rem; color:var(--text-muted); font-family:monospace; margin-top:2px;">帳戶餘額: $${Math.round(r.balanceAfter).toLocaleString()}</div>`
                            : '';
                        return `
                        <div style="display:flex; justify-content:space-between; align-items:center; padding:0.55rem 0.75rem; border-bottom:1px solid rgba(255,255,255,0.04); font-size:0.82rem;">
                            <div>
                                <div style="font-weight:600; color:var(--text-main);">${r.category || (isTrans ? '🔄 帳戶轉帳' : '收支')} ${r.note ? `· <span style="color:var(--text-muted); font-size:0.75rem;">${r.note}</span>` : ''} ${rBadge}</div>
                                <div style="font-size:0.72rem; color:var(--text-dim); margin-top:2px;">${r.date || ''}${isTrans && r.toAccount ? ` · ➔ ${r.toAccount}` : ''}</div>
                            </div>
                            <div style="text-align:right;">
                                <div style="font-weight:700; color:${color}; font-family:monospace;">${sign}$${Math.round(r.amount).toLocaleString()}</div>
                                ${balText}
                            </div>
                        </div>`;
                    }).join('');
                }

                html += `
                <div style="background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:10px; margin-bottom:0.75rem; overflow:hidden;">
                    <div style="padding:0.6rem 0.9rem; font-weight:700; font-size:0.85rem; color:var(--text-muted); background:rgba(255,255,255,0.03); border-bottom:1px solid rgba(255,255,255,0.04);">
                        ${m.displayMonth}
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:0.75rem 0.9rem; cursor:pointer;" onclick="app.togglePcReconMonth(${idx})">
                        <div style="font-size:0.82rem; line-height:1.5;">
                            <div style="color:${incExpColor}; font-family:monospace;">收支: ${incExpSign}$${Math.round(m.incomeExpense).toLocaleString()}</div>
                            <div style="color:${transColor}; font-family:monospace;">轉帳: ${transSign}$${Math.round(m.transfer).toLocaleString()}</div>
                        </div>
                        <div style="display:flex; align-items:center; gap:0.5rem;">
                            <div style="font-size:1.05rem; font-weight:700; color:${balColor}; font-family:monospace;">
                                月末結餘: $${Math.round(m.balance).toLocaleString()}
                            </div>
                            <span id="pc_arrow_${idx}" style="color:var(--text-dim); font-size:0.8rem; transition:transform 0.2s;">❯</span>
                        </div>
                    </div>
                    <div id="pc_records_${idx}" style="display:none; background:rgba(0,0,0,0.25); border-top:1px solid rgba(255,255,255,0.05);">
                        ${recordsHtml}
                    </div>
                </div>`;
            });
            container.innerHTML = html;
        }

        if (backdrop) {
            backdrop.classList.add('open');
            backdrop.classList.add('active');
        }
        if (drawer) {
            drawer.classList.add('open');
            drawer.classList.add('active');
        }
    }

    closeAccountReconDrawer() {
        const backdrop = document.getElementById('accountReconBackdrop');
        const drawer = document.getElementById('accountReconDrawer');
        if (backdrop) {
            backdrop.classList.remove('open');
            backdrop.classList.remove('active');
        }
        if (drawer) {
            drawer.classList.remove('open');
            drawer.classList.remove('active');
        }
    }

    togglePcReconMonth(idx) {
        const list = document.getElementById(`pc_records_${idx}`);
        const arrow = document.getElementById(`pc_arrow_${idx}`);
        if (list) {
            const isHidden = list.style.display === 'none' || !list.style.display;
            list.style.display = isHidden ? 'block' : 'none';
            if (arrow) arrow.style.transform = isHidden ? 'rotate(90deg)' : 'none';
        }
    }
}


// 實例化全域 App
const app = new WorkbenchApp();
if (typeof window !== 'undefined') {
    window.app = app;
    window.addEventListener('DOMContentLoaded', () => app.init());
}
