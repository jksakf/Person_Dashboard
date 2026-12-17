/**
 * 個人資產一體化工作台 - 天天記帳視圖模組 (DailyLedgerView: 收支月曆熱力圖、當日時間軸明細與雙軌銀行連動)
 * 編碼：UTF-8 with BOM
 */

class DailyLedgerView {
    constructor(app) {
        this.app = app;
        this._currentMonth = this.getCurrentMonthStr();
        this._selectedDate = this.getTodayDateStr();
        this._selectedCategoryFilter = null;
        if (this.app) {
            if (!this.app.currentMonth) this.app.currentMonth = this._currentMonth;
            if (!this.app.selectedDate) this.app.selectedDate = this._selectedDate;
        }

        // 常用分類定義 (優先引用全域 CategoryConstants)
        const C = typeof CategoryConstants !== 'undefined' ? CategoryConstants : null;
        this.categories = {
            expense: C ? C.EXPENSE_CATEGORIES : ['🍜 飲食日常', '🚗 交通通勤', '🛍️ 購物消費', '☕ 飲品點心', '🏋️ 運動健身', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出'],
            income: C ? C.INCOME_CATEGORIES : ['💼 薪資收入', '📈 投資理財', '🎁 獎金紅利', '🤝 兼職外快', '🧧 禮金紅包', '💸 其他收入'],
            transfer: C ? C.TRANSFER_CATEGORIES : ['🔄 帳戶互轉', '💳 信用卡繳款', '📉 證券交割', '💰 提領現金']
        };
        this.categoryChart = null;
        this.isCalendarCollapsed = false;
        this.expandedMonths = new Set();
        this.selectedReimbIds = new Set();
        this.reimbGroupCollapsed = {};
    }

    get currentMonth() {
        if (this.app && this.app !== this && this.app.currentMonth) {
            return this.app.currentMonth;
        }
        return this._currentMonth || this.getCurrentMonthStr();
    }
    set currentMonth(val) {
        this._currentMonth = val;
        if (this.app && this.app !== this) {
            this.app.currentMonth = val;
        }
        if (this.app && this.app.dailyLedgerView && this.app.dailyLedgerView !== this) {
            this.app.dailyLedgerView._currentMonth = val;
        }
    }

    get selectedDate() {
        if (this.app && this.app !== this && this.app.selectedDate) {
            return this.app.selectedDate;
        }
        return this._selectedDate || this.getTodayDateStr();
    }
    set selectedDate(val) {
        this._selectedDate = val;
        if (this.app && this.app !== this) {
            this.app.selectedDate = val;
        }
        if (this.app && this.app.dailyLedgerView && this.app.dailyLedgerView !== this) {
            this.app.dailyLedgerView._selectedDate = val;
        }
    }

    get selectedCategoryFilter() {
        if (this.app && this.app !== this && this.app.selectedCategoryFilter !== undefined) {
            return this.app.selectedCategoryFilter;
        }
        return this._selectedCategoryFilter || null;
    }
    set selectedCategoryFilter(val) {
        this._selectedCategoryFilter = val;
        if (this.app && this.app !== this) {
            this.app.selectedCategoryFilter = val;
        }
        if (this.app && this.app.dailyLedgerView && this.app.dailyLedgerView !== this) {
            this.app.dailyLedgerView._selectedCategoryFilter = val;
        }
    }

    get data() {
        if (this._data) return this._data;
        if (this.app && this.app.data) return this.app.data;
        if (typeof window !== 'undefined' && window.app && window.app.data) return window.app.data;
        return { dailyRecords: [], meta: {} };
    }
    set data(val) {
        this._data = val;
    }

    getTodayDateStr() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}/${m}/${d}`;
    }

    getCurrentMonthStr() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
    }

    toggleCalendarCollapse() {
        this.isCalendarCollapsed = !this.isCalendarCollapsed;
        const wrapper = document.getElementById('calendarContentWrapper');
        const btn = document.getElementById('btnToggleCalendar');
        if (wrapper) {
            wrapper.style.display = this.isCalendarCollapsed ? 'none' : 'block';
        }
        if (btn) {
            btn.textContent = this.isCalendarCollapsed ? '展開日曆 ▼' : '收合日曆 ▲';
        }
    }

    onCategorySelectChange(val) {
        this.selectedCategoryFilter = val ? val.trim() : null;
        this.renderDailyLedger();
    }

    toggleMonthAccordion(monthKey) {
        if (this.expandedMonths.has(monthKey)) {
            this.expandedMonths.delete(monthKey);
        } else {
            this.expandedMonths.add(monthKey);
        }
        const safeKey = monthKey.replace(/[\/\-]/g, '_');
        const bodyEl = document.getElementById('recon_month_body_' + safeKey);
        const arrowEl = document.getElementById('recon_month_arrow_' + safeKey);
        const isOpen = this.expandedMonths.has(monthKey);
        if (bodyEl) {
            bodyEl.style.display = isOpen ? 'block' : 'none';
        }
        if (arrowEl) {
            if (isOpen) arrowEl.classList.add('open');
            else arrowEl.classList.remove('open');
        }
    }

    // ==========================================
    // 渲染天天記帳主畫面 (月曆 + 當日流水)
    // ==========================================
    renderDailyLedger() {
        if (typeof document === 'undefined') return;
        const records = this.data.dailyRecords || [];
        if (!this.currentMonth) {
            const cur = this.getCurrentMonthStr();
            const curPrefix = cur.replace('-', '/');
            const hasCurRecords = records.some(r => (r.date || '').startsWith(curPrefix));
            if (!hasCurRecords) {
                // 若當前月份尚無紀錄，智慧定位至有紀錄之最新歷史月份 (如 2026/10)
                const monthsWithRecords = Array.from(new Set(records.map(r => (r.date || '').slice(0, 7)).filter(Boolean))).sort();
                this.currentMonth = monthsWithRecords.length > 0
                    ? monthsWithRecords[monthsWithRecords.length - 1].replace('/', '-')
                    : cur;
            } else {
                this.currentMonth = cur;
            }
        }
        const monthPrefix = this.currentMonth.replace('-', '/');
        if (!this.selectedDate || !this.selectedDate.startsWith(monthPrefix)) {
            const today = this.getTodayDateStr();
            this.selectedDate = today.startsWith(monthPrefix) ? today : `${monthPrefix}/01`;
        }

        // 1. 當月收支指標彙總計算
        let totalExpense = 0;
        let totalIncome = 0;
        let monthRecordCount = 0;

        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix)) {
                monthRecordCount++;
                const amt = parseFloat(r.amount) || 0;
                if (r.type === 'expense') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    totalExpense += (amt - reimb);
                } else if (r.type === 'income') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    totalIncome += (amt - reimb);
                }
            }
        });

        const netSavings = totalIncome - totalExpense;
        const savingsRate = totalIncome > 0 ? ((netSavings / totalIncome) * 100).toFixed(1) : '0.0';

        // 2. 更新頂部月度戰報看板
        const titleEl = document.getElementById('calMonthTitle');
        if (titleEl) {
            const [y, m] = this.currentMonth.split('-');
            titleEl.textContent = `${y} 年 ${parseInt(m, 10)} 月`;
        }

        const expEl = document.getElementById('calTotalExpense');
        const incEl = document.getElementById('calTotalIncome');
        const savEl = document.getElementById('calNetSavings');
        const rateEl = document.getElementById('calSavingsRate');
        const countEl = document.getElementById('calRecordCount');

        if (expEl) expEl.textContent = `-$${Math.round(totalExpense).toLocaleString()}`;
        if (incEl) incEl.textContent = `+$${Math.round(totalIncome).toLocaleString()}`;
        if (savEl) {
            savEl.textContent = `${netSavings >= 0 ? '+' : '-'}$${Math.abs(Math.round(netSavings)).toLocaleString()}`;
            savEl.style.color = netSavings >= 0 ? 'var(--success)' : 'var(--danger)';
        }
        if (rateEl) rateEl.textContent = `${savingsRate}%`;
        if (countEl) countEl.textContent = `${monthRecordCount} 筆`;

        // 3. 方案 A：整合月度預算至支出膠囊
        this.renderBudgetMiniStats(totalExpense);

        // 4. 方案 A：更新待執行排程紅點徽章 (不佔用版面高度)
        this.renderRecurringBadge(monthPrefix);

        // 5. 渲染月曆網格 (直接位於頂部核心主視覺)
        this.renderCalendarGrid(records, monthPrefix);

        // 6. 渲染右側時間軸流水 (支援單日焦點與分類下鑽)
        this.renderTimelineFeed(records);

        // 7. 渲染下方單一當月分類支出排行條 (支援點擊下鑽)
        this.renderCategoryRankList(records, monthPrefix);
    }

    // ==========================================
    // 渲染當月月曆網格 (含熱力圖邊線與金額)
    // ==========================================
    renderCalendarGrid(records, monthPrefix) {
        const gridEl = document.getElementById('calendarDaysGrid');
        if (!gridEl) return;

        const [yearStr, monthStr] = this.currentMonth.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10); // 1-12

        // 本月第一天與最後一天
        const firstDayIndex = new Date(year, month - 1, 1).getDay(); // 0(日) - 6(六)
        const daysInMonth = new Date(year, month, 0).getDate();
        const daysInPrevMonth = new Date(year, month - 1, 0).getDate();

        // 整理當月各日期的支出、收入與轉帳
        const dailySummary = {};
        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix)) {
                const d = r.date;
                if (!dailySummary[d]) {
                    dailySummary[d] = { expense: 0, income: 0, hasTransfer: false };
                }
                const amt = parseFloat(r.amount) || 0;
                if (r.type === 'expense') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    dailySummary[d].expense += (amt - reimb);
                } else if (r.type === 'income') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    dailySummary[d].income += (amt - reimb);
                } else if (r.type === 'transfer') {
                    dailySummary[d].hasTransfer = true;
                }
            }
        });

        const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
        let html = '';

        // 1. 上個月填充格子
        for (let i = firstDayIndex - 1; i >= 0; i--) {
            const prevDayNum = daysInPrevMonth - i;
            html += `
            <div class="wb-calendar-day other-month">
                <div class="wb-day-header">
                    <span class="wb-day-number">${prevDayNum}</span>
                </div>
            </div>`;
        }

        // 2. 本月各日期格子
        for (let day = 1; day <= daysInMonth; day++) {
            const dayFormatted = day < 10 ? `0${day}` : `${day}`;
            const fullDateStr = `${monthPrefix}/${dayFormatted}`;
            const summary = dailySummary[fullDateStr] || { expense: 0, income: 0, hasTransfer: false };
            const isSelected = this.selectedDate === fullDateStr;
            const isToday = todayStr === fullDateStr;

            const exp = summary.expense || 0;
            const inc = summary.income || 0;
            const net = inc - exp;
            const hasExp = exp > 0;
            const hasInc = inc > 0;

            // 組織當日金額與乾淨直觀排版
            let amountHtml = '';
            let titleText = `${fullDateStr}`;

            if (hasInc && hasExp) {
                // 雙向收支：淨額為主視覺，下方纖細並列收支明細
                const netSign = net >= 0 ? '+' : '-';
                const netClass = net >= 0 ? 'net-positive' : 'net-negative';
                titleText += ` ｜ 收入: +$${Math.round(inc).toLocaleString()} ｜ 支出: -$${Math.round(exp).toLocaleString()} ｜ 淨收支: ${netSign}$${Math.round(Math.abs(net)).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net ${netClass}">
                    ${netSign}$${Math.round(Math.abs(net)).toLocaleString()}
                </div>
                <div class="wb-day-hairline-breakdown">
                    <span class="wb-hairline-inc">+${Math.round(inc).toLocaleString()}</span>
                    <span class="wb-hairline-sep">｜</span>
                    <span class="wb-hairline-exp">-${Math.round(exp).toLocaleString()}</span>
                </div>`;
            } else if (hasInc) {
                // 純收入
                titleText += ` ｜ 當日收入: +$${Math.round(inc).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net net-positive">
                    +$${Math.round(inc).toLocaleString()}
                </div>`;
            } else if (hasExp) {
                // 純支出
                titleText += ` ｜ 當日支出: -$${Math.round(exp).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net net-negative">
                    -$${Math.round(exp).toLocaleString()}
                </div>`;
            } else if (summary.hasTransfer) {
                titleText += ` ｜ 帳戶轉帳`;
                amountHtml = `<div class="wb-day-transfer-tag">🔄 轉帳</div>`;
            }

            // 計算熱力階層 (Heatmap Tier)
            let heatClass = 'heat-zero';
            let noSpendDot = '';
            if (hasInc && !hasExp) {
                heatClass = 'heat-income';
            } else if (exp >= 2000) {
                heatClass = 'heat-high';
            } else if (exp >= 500) {
                heatClass = 'heat-med';
            } else if (exp > 0) {
                heatClass = 'heat-low';
            } else if (fullDateStr <= todayStr && !hasInc && !summary.hasTransfer) {
                // 已過去的無消費日，加上無消費綠點成就
                noSpendDot = `<span class="wb-no-spend-dot" title="無消費日 🌱"></span>`;
            }

            html += `
            <div class="wb-calendar-day ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''} ${heatClass}" 
                 id="cal_cell_${fullDateStr.replace(/\//g, '_')}"
                 onclick="app.selectLedgerDate('${fullDateStr}')"
                 title="${titleText}">
                <div class="wb-day-header">
                    <span class="wb-day-number">${day}${noSpendDot}</span>
                </div>
                <div class="wb-day-body">
                    ${amountHtml}
                </div>
            </div>`;
        }

        // 3. 次月填充格子 (維持完整 35 或 42 格)
        const totalRendered = firstDayIndex + daysInMonth;
        const totalCells = totalRendered > 35 ? 42 : 35;
        const nextMonthPadding = totalCells - totalRendered;
        for (let j = 1; j <= nextMonthPadding; j++) {
            html += `
            <div class="wb-calendar-day other-month">
                <div class="wb-day-header">
                    <span class="wb-day-number">${j}</span>
                </div>
            </div>`;
        }

        gridEl.innerHTML = html;
    }

    // ==========================================
    // 渲染右側時間軸流水 (支援單日焦點與分類下鑽穿透)
    // ==========================================
    renderTimelineFeed(records) {
        const feedEl = document.getElementById('timelineRecordFeed');
        const titleEl = document.getElementById('timelineSelectedDateTitle');
        const dayTotalEl = document.getElementById('timelineDayTotal');
        const btnReset = document.getElementById('btnResetTimelineFilter');
        if (!feedEl) return;

        const monthPrefix = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const filterCat = this.selectedCategoryFilter;

        let displayRecords = [];

        if (filterCat) {
            // 模式 A：分類下鑽穿透模式 (點擊下方排行條時，右側同屏穿透展示該分類明細)
            if (btnReset) btnReset.style.display = 'inline-block';

            const cleanFilter = filterCat.replace(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u, '').trim();
            displayRecords = records.filter(r => {
                if (!(r.date || '').startsWith(monthPrefix)) return false;
                const cat = (r.category || '').trim();
                if (cat === filterCat) return true;
                const cleanCat = cat.replace(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u, '').trim();
                return cleanCat === cleanFilter;
            });
            displayRecords.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            let catTotalExp = 0;
            displayRecords.forEach(r => {
                const amt = parseFloat(r.amount) || 0;
                const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                catTotalExp += (amt - reimb);
            });

            if (titleEl) {
                const [y, m] = (monthPrefix || '').split('/');
                const monthText = (y && m) ? ` (${y} 年 ${parseInt(m, 10)} 月)` : '';
                titleEl.textContent = `🏷️ 分類下鑽：${filterCat}${monthText}`;
            }
            if (dayTotalEl) {
                dayTotalEl.innerHTML = `<span>共 ${displayRecords.length} 筆明細</span> <span style="opacity:0.4;">｜</span> <span>實質支出: -$${Math.round(catTotalExp).toLocaleString()}</span>`;
            }
        } else {
            // 模式 B：單日焦點模式 (點選左側日曆中某一天)
            if (btnReset) btnReset.style.display = 'none';

            const [y, m, d] = (this.selectedDate || this.getTodayDateStr()).split('/').map(n => parseInt(n, 10));
            const dateObj = new Date(y, m - 1, d);
            const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
            const weekdayStr = weekdays[dateObj.getDay()] || '';

            if (titleEl) {
                titleEl.textContent = `📝 ${this.selectedDate} (${weekdayStr}) 記帳明細`;
            }

            displayRecords = records.filter(r => r.date === this.selectedDate);
            displayRecords.sort((a, b) => (b.id || '').localeCompare(a.id || ''));

            let dayExpense = 0;
            let dayIncome = 0;

            displayRecords.forEach(r => {
                const amt = parseFloat(r.amount) || 0;
                if (r.type === 'expense') dayExpense += amt;
                else if (r.type === 'income') dayIncome += amt;
            });

            if (dayTotalEl) {
                let parts = [];
                if (dayExpense > 0) parts.push(`支出: -$${Math.round(dayExpense).toLocaleString()}`);
                if (dayIncome > 0) parts.push(`收入: +$${Math.round(dayIncome).toLocaleString()}`);
                if (dayExpense > 0 && dayIncome > 0) {
                    const net = dayIncome - dayExpense;
                    parts.push(`淨現金流: ${net >= 0 ? '+' : '-'}$${Math.round(Math.abs(net)).toLocaleString()}`);
                } else if (dayExpense === 0 && dayIncome === 0) {
                    parts.push(`無收支（無消費日 🌱）`);
                }
                dayTotalEl.innerHTML = parts.map(p => `<span>${p}</span>`).join(' <span style="opacity:0.4;">｜</span> ');
            }
        }

        // 空狀態處理
        if (displayRecords.length === 0) {
            feedEl.innerHTML = filterCat ? `
                <div class="wb-empty-state" style="padding:2.5rem 1rem; text-align:center;">
                    <div style="font-size:2rem; margin-bottom:0.5rem;">🔍</div>
                    <div style="font-size:0.92rem; font-weight:600; color:var(--text-color);">當月尚無 ${filterCat} 之花費紀錄</div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.35rem;">
                        可點擊右上角「✕ 清除篩選」回到單日焦點，或點擊「＋ 記一筆」新增！
                    </div>
                </div>` : `
                <div class="wb-empty-state" style="padding:2.5rem 1rem; text-align:center;">
                    <div style="font-size:2rem; margin-bottom:0.5rem;">🌱</div>
                    <div style="font-size:0.92rem; font-weight:600; color:var(--text-color);">本日尚無任何收支紀錄（無消費日）</div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.35rem;">
                        享受無消費生活，或點擊右上角「＋ 記一筆」記錄開銷！
                    </div>
                </div>`;
            return;
        }

        let html = '';
        displayRecords.forEach(r => {
            const amt = parseFloat(r.amount) || 0;
            let icon = '💵';
            let amtClass = 'expense';
            let amtPrefix = '-$';

            if (r.type === 'income') {
                amtClass = 'income';
                amtPrefix = '+$';
                icon = '💰';
            } else if (r.type === 'transfer') {
                amtClass = 'transfer';
                amtPrefix = '$';
                icon = '🔄';
            }

            // 提取分類圖示 Emoji
            const catStr = r.category || '';
            const match = catStr.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u);
            if (match) {
                icon = match[0];
            }

            // 代墊款標記
            const reimbAmount = Math.max(0, parseFloat(r.reimbursableAmount) || 0);
            const personalExpense = Math.max(0, amt - reimbAmount);
            let reimbBadge = '';
            let metaTip = '';
            if (reimbAmount > 0) {
                if (r.type === 'expense') {
                    reimbBadge = `<span class="wb-tag warning" style="font-size:0.68rem; padding:1px 5px;" title="代墊 $${Math.round(reimbAmount).toLocaleString()}，個人實支 $${Math.round(personalExpense).toLocaleString()}">🤝 代墊 $${Math.round(reimbAmount).toLocaleString()}</span>`;
                    metaTip = `<span style="color:var(--accent-blue); font-size:0.72rem;">實支自付 $${Math.round(personalExpense).toLocaleString()}</span>`;
                } else if (r.type === 'income') {
                    reimbBadge = `<span class="wb-tag info" style="font-size:0.68rem; padding:1px 5px; background:rgba(56,189,248,0.15); color:#38bdf8;" title="代墊款收回，不計入生活收入">🤝 代墊收回</span>`;
                    metaTip = `<span style="color:var(--text-muted); font-size:0.72rem;">不計入生活收入</span>`;
                }
            }

            const accName = r.account || '未指定帳戶';
            const isCard = accName.includes('卡') || accName.includes('負債');
            const accountBadge = `<span class="wb-account-pill ${isCard ? 'credit-card' : ''}">💳 ${accName}</span>`;
            const transferTarget = r.toAccount ? `<span class="wb-account-pill">➔ ${r.toAccount}</span>` : '';

            const primaryTitle = r.note 
                ? `<span style="color:var(--text-main); font-weight:600;">${r.note}</span> <span style="font-size:0.75rem; color:var(--text-muted); font-weight:normal;">(${r.category || '未分類'})</span>`
                : `<span>${r.category || (r.type === 'income' ? '日常收入' : '一般支出')}</span>`;

            // 若在分類下鑽模式下，額外顯示該筆的所屬日期
            const dateBadge = filterCat ? `<span style="font-size:0.75rem; color:var(--text-muted); font-family:var(--font-mono, monospace); margin-right:4px;">📅 ${r.date}</span>` : '';

            html += `
            <div class="wb-record-card" onclick="app.openDailyDrawerForEdit('${r.id}')" style="cursor:pointer;" title="點擊編輯此筆記帳明細">
                <div class="wb-record-left">
                    <div class="wb-record-cat-icon">${icon}</div>
                    <div class="wb-record-info">
                        <div class="wb-record-main-col">
                            <div class="wb-record-title">
                                ${primaryTitle}
                                ${reimbBadge}
                            </div>
                        </div>
                        <div class="wb-record-meta-col">
                            ${dateBadge}
                            ${accountBadge}
                            ${transferTarget}
                            ${metaTip}
                        </div>
                    </div>
                </div>
                <div class="wb-record-right">
                    <div class="wb-record-amount ${amtClass}">${amtPrefix}${Math.round(amt).toLocaleString()}</div>
                    <div class="wb-record-actions" onclick="event.stopPropagation();">
                        <button type="button" class="wb-action-icon-btn" onclick="app.openDailyDrawerForEdit('${r.id}')" title="編輯此筆記帳">✏️</button>
                        <button type="button" class="wb-action-icon-btn delete" onclick="app.deleteDailyRecord('${r.id}')" title="刪除此筆記帳">🗑️</button>
                    </div>
                </div>
            </div>`;
        });

        feedEl.innerHTML = html;
    }

    // ==========================================
    // 渲染下方單一當月分類支出排行條 (支援點擊下鑽)
    // ==========================================
    renderCategoryRankList(records, monthPrefix) {
        const listEl = document.getElementById('categoryRankList');
        const badgeEl = document.getElementById('rankTotalExpenseBadge');
        const titleEl = document.getElementById('rankCardMonthTitle');
        if (!listEl) return;

        if (titleEl) {
            const [y, m] = (monthPrefix || '').split('/');
            titleEl.textContent = (y && m) ? `📊 ${y} 年 ${parseInt(m, 10)} 月 支出分類排行` : `📊 支出分類排行`;
        }

        // 統計當月實質支出 (依分類)
        const catMap = {};
        let totalExpense = 0;

        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix) && r.type === 'expense') {
                const cat = (r.category || '📦 其他支出').trim();
                const amt = parseFloat(r.amount) || 0;
                const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                const realAmt = amt - reimb;
                if (realAmt > 0) {
                    if (!catMap[cat]) catMap[cat] = { amt: 0, count: 0 };
                    catMap[cat].amt += realAmt;
                    catMap[cat].count++;
                    totalExpense += realAmt;
                }
            }
        });

        if (badgeEl) {
            badgeEl.textContent = `實支 -$${Math.round(totalExpense).toLocaleString()}`;
        }

        const sortedCats = Object.keys(catMap).sort((a, b) => catMap[b].amt - catMap[a].amt);

        if (sortedCats.length === 0) {
            listEl.innerHTML = `
            <div style="grid-column: 1 / -1; text-align:center; padding:1.5rem; color:var(--text-muted); font-size:0.82rem;">
                🌱 當月尚無實質生活支出紀錄
            </div>`;
            return;
        }

        let html = '';
        sortedCats.forEach(cat => {
            const item = catMap[cat];
            const pct = totalExpense > 0 ? ((item.amt / totalExpense) * 100).toFixed(1) : '0.0';
            const isActive = this.selectedCategoryFilter === cat;

            // 提取 Emoji
            const match = cat.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u);
            const icon = match ? match[0] : '🏷️';
            const cleanName = cat.replace(icon, '').trim() || cat;

            html += `
            <div class="wb-category-rank-row ${isActive ? 'active' : ''}" 
                 onclick="(app.onCategoryRankClick ? app : (app.dailyLedgerView || app.dailyView)).onCategoryRankClick('${cat.replace(/'/g, "\\'")}')"
                 title="點擊穿透查看 ${cat} 的 ${item.count} 筆明細 (佔比 ${pct}%)">
                <div class="wb-category-rank-label">
                    <div class="wb-category-rank-badge">${icon}</div>
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${cleanName}${isActive ? ' (下鑽中)' : ''}</span>
                </div>
                <div class="wb-category-rank-track">
                    <div class="wb-category-rank-fill" style="width:${pct}%;"></div>
                </div>
                <div class="wb-category-rank-metrics">
                    <span class="wb-category-rank-amt">-$${Math.round(item.amt).toLocaleString()}</span>
                    <span class="wb-category-rank-pct">${pct}% · ${item.count}筆</span>
                </div>
            </div>`;
        });

        listEl.innerHTML = html;
    }

    onCategoryRankClick(category) {
        if (this.selectedCategoryFilter === category) {
            // 再次點擊相同類別，視為取消篩選
            this.selectedCategoryFilter = null;
        } else {
            this.selectedCategoryFilter = category;
        }
        if (this.app) {
            this.app.selectedCategoryFilter = this.selectedCategoryFilter;
            this.app.currentMonth = this.currentMonth;
        }
        if (this.app && this.app.dailyLedgerView) {
            this.app.dailyLedgerView.selectedCategoryFilter = this.selectedCategoryFilter;
            this.app.dailyLedgerView.currentMonth = this.currentMonth;
        }
        this.renderDailyLedger();

        // 點擊後平滑滾動至右側時間軸明細面板
        const feedPane = document.querySelector('.wb-timeline-pane');
        if (feedPane) {
            feedPane.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    resetTimelineFilter() {
        this.selectedCategoryFilter = null;
        if (this.app) {
            this.app.selectedCategoryFilter = null;
        }
        if (this.app && this.app.dailyLedgerView) {
            this.app.dailyLedgerView.selectedCategoryFilter = null;
        }
        this.renderDailyLedger();
    }

    // ==========================================
    // 月曆與日期切換互動
    // ==========================================
    selectLedgerDate(dateStr) {
        this.selectedDate = dateStr;
        this.selectedCategoryFilter = null; // 切回該日焦點

        // 同步更新日曆選中狀態視覺
        document.querySelectorAll('.wb-calendar-day').forEach(el => el.classList.remove('selected'));
        const cell = document.getElementById('cal_cell_' + dateStr.replace(/\//g, '_'));
        if (cell) cell.classList.add('selected');

        this.renderDailyLedger();
    }

    prevLedgerMonth() {
        this.selectedCategoryFilter = null;
        const [y, m] = this.currentMonth.split('-').map(n => parseInt(n, 10));
        let prevYear = y;
        let prevMonth = m - 1;
        if (prevMonth < 1) {
            prevMonth = 12;
            prevYear--;
        }
        this.currentMonth = `${prevYear}-${prevMonth < 10 ? '0' + prevMonth : prevMonth}`;
        this.selectedDate = `${this.currentMonth.replace('-', '/')}/01`;
        this.renderDailyLedger();
    }

    nextLedgerMonth() {
        this.selectedCategoryFilter = null;
        const [y, m] = this.currentMonth.split('-').map(n => parseInt(n, 10));
        let nextYear = y;
        let nextMonth = m + 1;
        if (nextMonth > 12) {
            nextMonth = 1;
            nextYear++;
        }
        this.currentMonth = `${nextYear}-${nextMonth < 10 ? '0' + nextMonth : nextMonth}`;
        this.selectedDate = `${this.currentMonth.replace('-', '/')}/01`;
        this.renderDailyLedger();
    }

    jumpToToday() {
        this.selectedCategoryFilter = null;
        this.currentMonth = this.getCurrentMonthStr();
        this.selectedDate = this.getTodayDateStr();
        this.renderDailyLedger();
    }

    // ==========================================
    // 記帳抽屜表單調度 (呼叫右側抽屜)
    // ==========================================
    openDailyDrawerForCreate(type = 'expense') {
        const randId = Math.floor(Math.random() * 900) + 100;
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        app.editingType = 'dailyRecord';
        app.editingItem = {
            id: `rec_${Date.now()}_${randId}`,
            date: this.selectedDate || this.getTodayDateStr(),
            type: type,
            category: type === 'expense' ? '🍜 飲食日常' : (type === 'income' ? '💼 薪資收入' : '🔄 帳戶互轉'),
            amount: '',
            account: (this.data.meta && this.data.meta.accountList && this.data.meta.accountList[0]) || '台新Richart',
            toAccount: '',
            note: ''
        };
        if (typeof app.renderDrawerForm === 'function') app.renderDrawerForm();
        if (typeof app.openDrawer === 'function') app.openDrawer();
    }

    openDailyDrawerForEdit(id) {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const found = (this.data.dailyRecords || []).find(r => r.id === id);
        if (!found) return;
        app.editingType = 'dailyRecord';
        app.editingItem = JSON.parse(JSON.stringify(found));
        if (typeof app.renderDrawerForm === 'function') app.renderDrawerForm();
        if (typeof app.openDrawer === 'function') app.openDrawer();
    }

    // ==========================================
    // 雙軌銀行帳戶即時連動核心邏輯 (時序級聯向後滾動 Roll-Forward)
    // ==========================================
    applyRecordToBank(record, isRevert = false) {
        if (!record || !record.account || !record.amount) return;
        const amt = parseFloat(record.amount) || 0;
        if (amt === 0) return;

        // 取得該筆記帳所屬月份 (例如 '2026/10')
        const recordMonth = (record.date || '').slice(0, 7).replace('-', '/') || this.getCurrentMonthStr().replace('-', '/');
        
        // 確保該月份與當前真實月份已自動開帳 (保護歷史月份快照，並使當前月份即時反應)
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const currentRealMonth = (typeof app.getRealCurrentMonth === 'function')
            ? app.getRealCurrentMonth()
            : new Date().toISOString().slice(0, 7).replace('-', '/');

        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(recordMonth);
            if (currentRealMonth > recordMonth) {
                app.ensureBankAssetsForMonth(currentRealMonth);
            }
        }

        // 時序級聯帳戶餘額更新器：
        // 凡是月份 >= recordMonth 之所有期別快照，皆同步更新 Delta，確保歷史記帳向後滾動 (Roll-forward)
        const applyCascadingDelta = (accName, delta) => {
            if (!accName || delta === 0) return null;
            const clean = accName.trim().toLowerCase();

            // 嚴格精確帳戶名稱比對 (Exact Match)，禁止子字串模糊比對，杜絕「富邦」誤扣「富邦信用卡(負債)」
            const eligibleAssets = (this.data.bankAssets || []).filter(b => {
                const bMonth = (b.date || '').slice(0, 7).replace('-', '/');
                return bMonth >= recordMonth;
            });
            const exactItem = eligibleAssets.find(b => (b.bankName || '').trim().toLowerCase() === clean);
            const targetBankName = exactItem ? exactItem.bankName : null;

            if (!targetBankName) {
                console.warn(`[DailyLedger] 找不到精確匹配的銀行帳戶「${accName}」(>= ${recordMonth})，已跳過級聯餘額更新。`);
                return null;
            }

            // 僅對該確定帳戶進行向後滾動更新
            const matchingAssets = eligibleAssets.filter(b => (b.bankName || '').trim().toLowerCase() === targetBankName.trim().toLowerCase());
            matchingAssets.forEach(target => {
                const currentTwd = parseFloat(target.twdAmount) || parseFloat(target.originalAmount) || 0;
                target.twdAmount = Math.round(currentTwd + delta);
                target.originalAmount = target.twdAmount;
            });

            return targetBankName;
        };

        const factor = isRevert ? -1 : 1;

        if (record.type === 'expense') {
            // 支出：扣減帳戶 (若帳戶為信用卡負債，減去負值等於負債增加；活存則餘額減少)
            const normalizedName = applyCascadingDelta(record.account, -amt * factor);
            if (normalizedName && !isRevert) {
                record.account = normalizedName; // 正規化帳戶名稱
            }
        } else if (record.type === 'income') {
            // 收入：帳戶增加
            const normalizedName = applyCascadingDelta(record.account, amt * factor);
            if (normalizedName && !isRevert) {
                record.account = normalizedName;
            }
        } else if (record.type === 'transfer') {
            // 轉帳：來源扣除，目的增加
            const fromNorm = applyCascadingDelta(record.account, -amt * factor);
            const toNorm = applyCascadingDelta(record.toAccount, amt * factor);
            if (fromNorm && !isRevert) record.account = fromNorm;
            if (toNorm && !isRevert) record.toAccount = toNorm;
        }
    }

    // 刪除記帳紀錄 (非同步確定性落盤，100% 杜絕重整死而復生)
    async deleteDailyRecord(id) {
        if (!confirm('確定要刪除此筆記帳嗎？')) return;
        const idx = (this.data.dailyRecords || []).findIndex(r => r.id === id);
        if (idx === -1) return;

        const deleted = this.data.dailyRecords[idx];
        // 1. 自動反向還原銀行帳戶金額
        this.applyRecordToBank(deleted, true);

        // 2. 若為固定排程生成的項目，自動清除該規則在當月的執行標記以允許重新執行
        if (deleted.note && deleted.note.startsWith('(固定排程) ')) {
            const ruleName = deleted.note.replace('(固定排程) ', '').trim();
            const recMonth = (deleted.date || '').slice(0, 7).replace('-', '/');
            const matchedRule = (this.data.recurringRules || []).find(r => r.name === ruleName);
            if (matchedRule && Array.isArray(matchedRule.executedMonths)) {
                matchedRule.executedMonths = matchedRule.executedMonths.filter(m => m !== recMonth);
            }
        }

        // 2b. 若為信用卡分期入帳項目，清除該分期計畫在當月的已入帳標記以允許重新入帳
        if (deleted.installmentPlanId) {
            const recMonth = (deleted.date || '').slice(0, 7).replace('-', '/');
            const matchedPlan = (this.data.installmentPlans || []).find(p => p.id === deleted.installmentPlanId);
            if (matchedPlan && Array.isArray(matchedPlan.postedMonths)) {
                matchedPlan.postedMonths = matchedPlan.postedMonths.filter(m => m !== recMonth);
            }
        }

        // 3. 移除紀錄
        this.data.dailyRecords.splice(idx, 1);

        // 4. 即時樂觀重繪畫面，消除視覺延遲
        this.renderDailyLedger();

        // 5. 【確定性落盤】確保 IndexedDB 與實體磁碟 assets_data.json 100% 寫入完成
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.showToast === 'function') app.showToast('⏳ 正在同步更新實體磁碟...', 'info');
        if (typeof app.saveData === 'function') {
            await app.saveData();
        }

        // 6. 磁碟寫入完成後刷新全域關聯視圖
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 記帳已刪除，硬碟資料與帳戶餘額已確定同步！', 'success');
    }

    // ==========================================
    // 方案 A：月度預算微型看板整合 (Budget Mini Stats)
    // ==========================================
    renderBudgetMiniStats(totalExpense) {
        const budget = (this.data.meta && this.data.meta.monthlyBudget != null) ? parseFloat(this.data.meta.monthlyBudget) : 30000;
        const percent = budget > 0 ? (totalExpense / budget) * 100 : 0;
        const remaining = budget - totalExpense;

        const infoEl = document.getElementById('calBudgetSummaryText');
        const barFill = document.getElementById('calBudgetMiniBarFill');

        if (infoEl) {
            const statusColor = percent >= 100 ? 'var(--danger)' : (percent >= 80 ? 'var(--warning)' : 'var(--text-muted)');
            const remainingSign = remaining >= 0 ? '餘' : '超支';
            infoEl.innerHTML = `預算 $${Math.round(budget).toLocaleString()} (<span style="color:${statusColor}; font-weight:600;">${remainingSign} $${Math.abs(Math.round(remaining)).toLocaleString()}</span>)`;
            infoEl.title = `月度預算使用率: ${percent.toFixed(1)}%`;
        }

        if (barFill) {
            barFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
            barFill.style.backgroundColor = percent >= 100 ? '#ef4444' : (percent >= 80 ? '#f59e0b' : '#10b981');
        }
    }

    promptEditMonthlyBudget() {
        const curBudget = (this.data.meta && this.data.meta.monthlyBudget != null) ? this.data.meta.monthlyBudget : 30000;
        const input = prompt('請輸入每月份支出預算上限 (TWD)：', curBudget);
        if (input === null) return;
        const num = parseFloat(input);
        if (isNaN(num) || num <= 0) {
            alert('請輸入大於 0 的有效預算金額');
            return;
        }
        if (!this.data.meta) this.data.meta = {};
        this.data.meta.monthlyBudget = Math.round(num);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast(`🎯 月度支出預算已更新為 $${Math.round(num).toLocaleString()}`, 'success');
    }

    // ==========================================
    // 週期性收支排程自動化模組 (Recurring Schedule)
    // ==========================================
    getPendingRecurringRules(monthPrefix) {
        const rules = this.data.recurringRules || [];
        return rules.filter(r => r.enabled !== false && !(r.executedMonths || []).includes(monthPrefix));
    }

    renderRecurringBadge(monthPrefix) {
        const badgeEl = document.getElementById('calPendingRecBadge');
        const pending = this.getPendingRecurringRules(monthPrefix);
        if (badgeEl) {
            if (pending.length > 0) {
                badgeEl.textContent = pending.length;
                badgeEl.style.display = 'inline-block';
            } else {
                badgeEl.style.display = 'none';
            }
        }
    }

    executeAllPendingRecurring() {
        const monthPrefix = this.currentMonth.replace('-', '/');
        const pending = this.getPendingRecurringRules(monthPrefix);
        if (pending.length === 0) return;

        pending.forEach(rule => {
            this.executeSingleRecurringRule(rule, monthPrefix, false);
        });

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
        if (typeof app.showToast === 'function') {
            app.showToast(`⚡ 已成功批次執行 ${pending.length} 筆固定收支，並已自動連動銀行餘額！`, 'success');
        }
    }

    async executeSingleRecurringRule(rule, monthPrefix, autoSave = true) {
        if (!rule) return;
        if (!rule.executedMonths) rule.executedMonths = [];
        if (rule.executedMonths.includes(monthPrefix)) return;

        // 推算當月扣款日
        const [yStr, mStr] = monthPrefix.split('/');
        const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
        const day = Math.min(rule.dayOfMonth || 1, daysInMonth);
        const dayFormatted = day < 10 ? `0${day}` : `${day}`;
        const recordDate = `${monthPrefix}/${dayFormatted}`;

        const newRec = {
            id: `rec_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`,
            date: recordDate,
            type: rule.type || 'expense',
            category: rule.category || '📦 其他支出',
            amount: parseFloat(rule.amount) || 0,
            account: rule.account || '富邦',
            toAccount: rule.toAccount || '',
            note: `(固定排程) ${rule.name}`
        };

        if (!this.data.dailyRecords) this.data.dailyRecords = [];
        this.data.dailyRecords.unshift(newRec);

        // 連動銀行餘額
        this.applyRecordToBank(newRec, false);

        // 標記本月已執行
        rule.executedMonths.push(monthPrefix);

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') await app.saveData();
            this.renderDailyLedger();
            this.renderRecurringModalList();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
            if (typeof app.showToast === 'function') {
                app.showToast(`⚡ 已成功執行「${rule.name}」入帳！`, 'success');
            }
        }
    }

    getCategoriesForType(type) {
        if (typeof CategoryConstants !== 'undefined' && typeof CategoryConstants.getCategoriesByType === 'function') {
            return CategoryConstants.getCategoriesByType(type);
        }
        const defaultCats = {
            expense: ['🍜 飲食日常', '🚗 交通通勤', '🛍️ 購物消費', '☕ 飲品點心', '🏋️ 運動健身', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出'],
            income: ['💼 薪資收入', '📈 投資理財', '🎁 獎金紅利', '🤝 兼職外快', '🧧 禮金紅包', '💸 其他收入'],
            transfer: ['🔄 帳戶互轉', '💳 信用卡繳款', '📉 證券交割', '💰 提領現金']
        };
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const view = app.dailyLedgerView || this;
        return (view && view.categories && view.categories[type]) || (this.categories && this.categories[type]) || defaultCats[type] || [];
    }

    openRecurringModal() {
        const backdrop = document.getElementById('recurringScheduleBackdrop');
        const modal = document.getElementById('recurringScheduleModal');
        if (backdrop) backdrop.classList.add('active');
        if (modal) modal.classList.add('active');

        // 初始化帳戶下拉選單
        let accounts = [];
        if (this.data && this.data.meta && Array.isArray(this.data.meta.accountList) && this.data.meta.accountList.length > 0) {
            accounts = this.data.meta.accountList;
        } else if (this.data && Array.isArray(this.data.bankAssets)) {
            accounts = Array.from(new Set(this.data.bankAssets.map(b => b.bankName).filter(Boolean)));
        }
        if (accounts.length === 0) accounts = ['富邦', '台新Richart', '國泰證券交割戶'];

        const accSelect = document.getElementById('newRecAccount');
        const toAccSelect = document.getElementById('newRecToAccount');
        if (accSelect) {
            accSelect.innerHTML = accounts.map(a => `<option value="${a}">${a}</option>`).join('');
        }
        if (toAccSelect) {
            toAccSelect.innerHTML = accounts.map(a => `<option value="${a}">${a}</option>`).join('');
        }

        const typeSelect = document.getElementById('newRecType');
        const currentType = typeSelect ? typeSelect.value : 'expense';
        this.onRecurringTypeChange(currentType);
        this.renderRecurringModalList();
    }

    closeRecurringModal() {
        const backdrop = document.getElementById('recurringScheduleBackdrop');
        const modal = document.getElementById('recurringScheduleModal');
        if (backdrop) backdrop.classList.remove('active');
        if (modal) modal.classList.remove('active');
    }

    onRecurringTypeChange(type) {
        const catSelect = document.getElementById('newRecCategory');
        const toAccGroup = document.getElementById('group_rec_to_account');
        const fromLabel = document.getElementById('label_rec_from_account');
        const cats = this.getCategoriesForType(type);

        if (catSelect) {
            catSelect.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join('');
        }
        if (toAccGroup) {
            toAccGroup.style.display = type === 'transfer' ? 'flex' : 'none';
        }
        if (fromLabel) {
            fromLabel.textContent = type === 'transfer' ? '來源轉出帳戶' : (type === 'income' ? '入帳帳戶' : '扣款帳戶');
        }
    }

    renderRecurringModalList() {
        const tbody = document.getElementById('recurringRulesTableBody');
        const countEl = document.getElementById('recurringRuleCount');
        const modalAlert = document.getElementById('modalPendingRecurringAlert');
        if (!tbody) return;

        const rules = this.data.recurringRules || [];
        if (countEl) countEl.textContent = rules.length;

        const monthPrefix = this.currentMonth.replace('-', '/');
        const pending = this.getPendingRecurringRules(monthPrefix);

        // 彈窗頂部待入帳快捷處理通知
        if (modalAlert) {
            if (pending.length > 0) {
                const itemSummary = pending.map(p => `${p.name} ($${Math.round(p.amount).toLocaleString()})`).join('、');
                modalAlert.innerHTML = `
                <div style="background:linear-gradient(90deg, rgba(14,165,233,0.15) 0%, rgba(99,102,241,0.1) 100%); border:1px solid rgba(56,189,248,0.3); border-radius:6px; padding:0.65rem 0.85rem; display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                    <span style="font-size:0.82rem; color:#38bdf8;">
                        💡 <strong>本月有 ${pending.length} 筆固定收支待執行：</strong> ${itemSummary}
                    </span>
                    <button type="button" class="wb-btn sm primary" onclick="app.executeAllPendingRecurring()" style="font-weight:700; padding:0.25rem 0.75rem; white-space:nowrap;">
                        ⚡ 一鍵全部入帳 (${pending.length})
                    </button>
                </div>`;
            } else {
                modalAlert.innerHTML = '';
            }
        }

        if (rules.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">尚未建立週期性收支規則，請從上方新增</td></tr>`;
            return;
        }

        let html = '';
        rules.forEach(rule => {
            const isExecuted = (rule.executedMonths || []).includes(monthPrefix);
            const isEnabled = rule.enabled !== false;
            const amt = parseFloat(rule.amount) || 0;
            const typeBadges = {
                expense: '<span class="wb-tag danger" style="font-size:0.7rem; padding:0.1rem 0.35rem;">💸 支出</span>',
                income: '<span class="wb-tag success" style="font-size:0.7rem; padding:0.1rem 0.35rem;">💰 收入</span>',
                transfer: '<span class="wb-tag primary" style="font-size:0.7rem; padding:0.1rem 0.35rem;">🔄 轉帳</span>'
            };
            const typeBadge = typeBadges[rule.type] || rule.type;
            const statusHtml = isExecuted
                ? '<span class="wb-tag success" style="font-size:0.7rem; padding:0.1rem 0.35rem; white-space:nowrap;">✅ 本月已入帳</span>'
                : (isEnabled ? '<span class="wb-tag warning" style="font-size:0.7rem; padding:0.1rem 0.35rem; white-space:nowrap;">⏳ 本月待執行</span>' : '<span class="wb-tag" style="font-size:0.7rem; color:var(--text-muted); white-space:nowrap;">⏸️ 已停用</span>');

            const amtColor = rule.type === 'expense' ? 'var(--danger)' : (rule.type === 'income' ? 'var(--success)' : 'var(--primary)');
            const accountDisplay = rule.type === 'transfer' ? `${rule.account} ➔ ${rule.toAccount || '?'}` : rule.account;

            html += `
            <tr style="${!isEnabled ? 'opacity:0.55;' : ''}">
                <td style="text-align:center; white-space:nowrap;">
                    <label class="wb-switch">
                        <input type="checkbox" ${isEnabled ? 'checked' : ''} onchange="app.toggleRecurringRule('${rule.id}', this.checked)">
                        <span class="wb-switch-slider"></span>
                    </label>
                </td>
                <td style="white-space:nowrap;"><strong>${rule.name}</strong></td>
                <td style="text-align:center; white-space:nowrap;">${typeBadge}</td>
                <td style="white-space:nowrap;">${rule.category}</td>
                <td style="font-size:0.82rem; white-space:nowrap;">${accountDisplay}</td>
                <td class="text-right mono" style="font-weight:700; color:${amtColor}; white-space:nowrap;">$${Math.round(amt).toLocaleString()}</td>
                <td style="text-align:center; white-space:nowrap;" class="mono">${rule.dayOfMonth} 號</td>
                <td style="text-align:center; white-space:nowrap;">${statusHtml}</td>
                <td style="text-align:center; white-space:nowrap;">
                    <div style="display:inline-flex; align-items:center; gap:0.35rem;">
                        ${!isExecuted && isEnabled ? `<button class="wb-btn sm primary" onclick="app.executeSingleRecurringRuleById('${rule.id}')" style="font-size:0.72rem; padding:0.2rem 0.5rem; white-space:nowrap;">⚡ 入帳</button>` : ''}
                        <button class="wb-btn sm danger" onclick="app.deleteRecurringRule('${rule.id}')" style="font-size:0.72rem; padding:0.2rem 0.5rem;" title="刪除排程">🗑️</button>
                    </div>
                </td>
            </tr>`;
        });
        tbody.innerHTML = html;
    }

    async addRecurringRule() {
        const nameInput = document.getElementById('newRecName');
        const typeSelect = document.getElementById('newRecType');
        const catSelect = document.getElementById('newRecCategory');
        const amtInput = document.getElementById('newRecAmount');
        const accSelect = document.getElementById('newRecAccount');
        const toAccSelect = document.getElementById('newRecToAccount');
        const dayInput = document.getElementById('newRecDay');

        const name = (nameInput?.value || '').trim();
        const type = typeSelect?.value || 'expense';
        const category = catSelect?.value || '📦 其他支出';
        const amount = parseFloat(amtInput?.value) || 0;
        const account = accSelect?.value || '富邦';
        const toAccount = toAccSelect?.value || '';
        const day = parseInt(dayInput?.value, 10) || 1;

        if (!name) {
            alert('請輸入排程規則名稱（例如：每月薪資、房租、電話費）');
            return;
        }
        if (amount <= 0) {
            alert('請輸入大於 0 的金額');
            return;
        }

        if (!this.data.recurringRules) this.data.recurringRules = [];
        const newRule = {
            id: `rec_rule_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`,
            name,
            type,
            category,
            amount,
            account,
            toAccount: type === 'transfer' ? toAccount : '',
            dayOfMonth: Math.min(31, Math.max(1, day)),
            enabled: true,
            executedMonths: []
        };

        this.data.recurringRules.push(newRule);

        // 清空輸入框
        if (nameInput) nameInput.value = '';
        if (amtInput) amtInput.value = '';

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') await app.saveData();

        this.renderRecurringModalList();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast(`✅ 已新增固定排程: ${name}`, 'success');
    }

    async toggleRecurringRule(ruleId, enabled) {
        const rule = (this.data.recurringRules || []).find(r => r.id === ruleId);
        if (!rule) return;
        rule.enabled = enabled;
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderRecurringModalList();
        this.renderDailyLedger();
    }

    executeSingleRecurringRuleById(ruleId) {
        const rule = (this.data.recurringRules || []).find(r => r.id === ruleId);
        if (!rule) return;
        const monthPrefix = this.currentMonth.replace('-', '/');
        this.executeSingleRecurringRule(rule, monthPrefix, true);
    }

    async deleteRecurringRule(ruleId) {
        if (!confirm('確定要刪除這條排程規則嗎？')) return;
        const idx = (this.data.recurringRules || []).findIndex(r => r.id === ruleId);
        if (idx === -1) return;
        this.data.recurringRules.splice(idx, 1);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') {
            await app.saveData();
        }
        this.renderRecurringModalList();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 已刪除排程規則，硬碟資料已同步', 'info');
    }

    // ==========================================
    // 當月支出分類互動式膠囊濾鏡條 (Category Filter Deck)
    // ==========================================
    renderCategoryAnalytics(records, monthPrefix) {
        const container = document.getElementById('dailyCategoryAnalytics');
        if (!container) return;

        // 銷毀舊圖表實例 (若存在)
        if (this.categoryChart) {
            try { this.categoryChart.destroy(); } catch (e) {}
            this.categoryChart = null;
        }

        // 統計當月支出依分類彙總
        const catMap = {};
        let totalExpense = 0;
        let totalCount = 0;

        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix) && r.type === 'expense') {
                const cat = r.category || '📦 其他支出';
                const amt = parseFloat(r.amount) || 0;
                const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                const realAmt = amt - reimb;
                totalExpense += realAmt;
                totalCount++;
                if (!catMap[cat]) catMap[cat] = { total: 0, count: 0 };
                catMap[cat].total += realAmt;
                catMap[cat].count++;
            }
        });

        // 依金額降冪排序
        const sortedCats = Object.entries(catMap)
            .map(([cat, data]) => ({ cat, total: data.total, count: data.count }))
            .sort((a, b) => b.total - a.total);

        // 如果當前過濾的分類在當月已經沒有資料，自動重置
        if (this.selectedCategoryFilter && !catMap[this.selectedCategoryFilter]) {
            this.selectedCategoryFilter = null;
        }

        // 構建膠囊 HTML
        const isAllActive = this.selectedCategoryFilter === '__ALL__';
        let pillsHtml = `
            <button type="button" 
                    class="wb-cat-pill ${isAllActive ? 'active' : ''}" 
                    onclick="(app.dailyLedgerView || app.dailyView).onCategoryPillClick('__ALL__')"
                    title="檢視當月全量所有流水清單 (${totalCount} 筆)">
                <span class="wb-cat-pill-label">全部 ALL</span>
                <span class="wb-cat-pill-badge">${totalCount} 筆</span>
            </button>
        `;

        sortedCats.forEach(item => {
            const isActive = this.selectedCategoryFilter === item.cat;
            pillsHtml += `
                <button type="button" 
                        class="wb-cat-pill ${isActive ? 'active' : ''}" 
                        onclick="(app.dailyLedgerView || app.dailyView).onCategoryPillClick('${item.cat}')"
                        title="點擊即時篩選 [${item.cat}] 當月明細">
                    <span class="wb-cat-pill-label">${item.cat}</span>
                    <span class="wb-cat-pill-amount">-$${Math.round(item.total).toLocaleString()}</span>
                    <span class="wb-cat-pill-badge">${item.count}</span>
                </button>
            `;
        });

        container.innerHTML = `
            <div class="wb-category-deck-card">
                <div class="wb-category-deck-header">
                    <div style="display:flex; align-items:center; gap:0.5rem;">
                        <span style="font-weight:700; font-size:0.85rem; color:var(--text-color);">🏷️ 快速分類下鑽</span>
                        <span style="font-size:0.75rem; color:var(--text-muted);">(點選分類即時過濾右側明細)</span>
                    </div>
                    ${this.selectedCategoryFilter ? `
                        <button type="button" class="wb-btn xs outline" onclick="(app.dailyLedgerView || app.dailyView).clearCategoryFilter()" style="font-size:0.75rem; color:var(--danger); border-color:rgba(239,68,68,0.3);">
                            ✕ 清除篩選 (${this.selectedCategoryFilter === '__ALL__' ? '全月' : this.selectedCategoryFilter})
                        </button>
                    ` : `
                        <span style="font-size:0.75rem; color:var(--text-muted);">當月共 ${sortedCats.length} 種開銷類別</span>
                    `}
                </div>
                <div class="wb-category-deck-scroll">
                    ${pillsHtml}
                </div>
            </div>
        `;
    }

    onCategoryPillClick(category) {
        if (this.selectedCategoryFilter === category) {
            // 再次點擊相同按鈕，解除篩選退回單日焦點
            this.selectedCategoryFilter = null;
        } else {
            this.selectedCategoryFilter = category;
        }
        this.renderDailyLedger();
        // 點選分類後平滑捲動至時間軸流水清單，讓使用者立即檢視該分類下鑽明細
        const timelineEl = document.getElementById('timelineRecordFeed') || document.querySelector('.wb-timeline-pane');
        if (timelineEl && typeof timelineEl.scrollIntoView === 'function') {
            timelineEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    clearCategoryFilter() {
        this.selectedCategoryFilter = null;
        this.renderDailyLedger();
    }

    focusSingleDate(dateStr) {
        this.selectedCategoryFilter = null;
        if (dateStr) this.selectedDate = dateStr;
        this.renderDailyLedger();
    }

    // ==========================================
    // 代墊款待核銷中心模組 (Reimbursement Center)
    // ==========================================
    renderReimbursementCenter(records) {
        let centerEl = document.getElementById('reimbursementCenterSection');
        if (!centerEl) {
            const container = document.querySelector('.wb-ledger-container');
            if (container && container.parentNode) {
                centerEl = document.createElement('div');
                centerEl.id = 'reimbursementCenterSection';
                centerEl.style.marginTop = '1.25rem';
                container.parentNode.appendChild(centerEl);
            }
        }
        if (!centerEl) return;

        // 篩選所有未結清之代墊款
        const pendingReimbs = records.filter(r => {
            const hasAmt = parseFloat(r.reimbursableAmount) > 0;
            const hasTarget = !!r.reimbursableTarget || (r.note && r.note.includes('[') && r.note.includes(']'));
            return (hasAmt || hasTarget) && !r.reimbursed;
        });

        if (pendingReimbs.length === 0) {
            centerEl.innerHTML = `
            <div class="wb-reimb-center-card" style="text-align:center; padding:1.5rem; color:var(--text-muted);">
                <div style="font-size:1.5rem; margin-bottom:0.5rem;">💳</div>
                <strong>目前尚無待核銷的代墊款項</strong>
                <div style="font-size:0.75rem; margin-top:0.25rem;">手機記帳勾選「含有代墊」時，將自動按對象在此歸集</div>
            </div>`;
            this.updateFloatingReimbBar();
            return;
        }

        // 按對象分組 (家人, 同事, 朋友, 其他)
        const groups = {};
        pendingReimbs.forEach(r => {
            let target = r.reimbursableTarget;
            if (!target && r.note) {
                const match = r.note.match(/\[(.*?)\]/);
                if (match) target = match[1];
            }
            if (!target) target = '待指名對象';

            if (!groups[target]) {
                groups[target] = { target, totalReimb: 0, items: [] };
            }
            const rAmt = parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0;
            groups[target].totalReimb += rAmt;
            groups[target].items.push(r);
        });

        let groupsHtml = '';
        Object.values(groups).forEach(g => {
            const isCollapsed = !!this.reimbGroupCollapsed[g.target];
            const itemsHtml = g.items.map(r => {
                const isChecked = this.selectedReimbIds.has(r.id);
                const rAmt = parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0;
                return `
                <div class="wb-reimb-item" id="reimb_row_${r.id}">
                    <div class="wb-reimb-item-left">
                        <input type="checkbox" 
                               ${isChecked ? 'checked' : ''} 
                               onchange="(app.dailyLedgerView || app.dailyView).toggleReimbSelect('${r.id}')"
                               style="width:16px; height:16px; cursor:pointer; accent-color:var(--warning);">
                        <div>
                            <div style="font-weight:600; font-size:0.85rem; color:var(--text-main);">
                                ${r.category} ${r.note ? '· ' + r.note : ''}
                            </div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">
                                ${r.date} · 由 ${r.account} 扣款
                            </div>
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <strong class="mono" style="color:var(--warning); font-size:0.9rem;">
                            ${Math.round(rAmt).toLocaleString()}
                        </strong>
                        <div style="font-size:0.7rem; color:var(--text-muted);">代墊款</div>
                    </div>
                </div>`;
            }).join('');

            groupsHtml += `
            <div class="wb-reimb-group">
                <div class="wb-reimb-group-header" onclick="(app.dailyLedgerView || app.dailyView).toggleReimbGroup('${g.target}')">
                    <div style="display:flex; align-items:center; gap:0.5rem;">
                        <span>🤝 ${g.target}</span>
                        <span class="wb-tag" style="background:rgba(245,158,11,0.15); color:var(--warning);">
                            待結清 ${g.items.length} 筆
                        </span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.75rem;">
                        <strong class="mono" style="color:var(--warning);">
                            ${Math.round(g.totalReimb).toLocaleString()}
                        </strong>
                        <span style="font-size:0.8rem; transform:${isCollapsed ? 'rotate(-90deg)' : 'rotate(0)'}; transition:transform 0.2s;">▾</span>
                    </div>
                </div>
                <div style="display:${isCollapsed ? 'none' : 'block'};">
                    ${itemsHtml}
                </div>
            </div>`;
        });

        centerEl.innerHTML = `
        <div class="wb-reimb-center-card">
            <div class="wb-section-title" style="margin-bottom:1rem; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:0.5rem;">
                    <span>💳 代墊款待核銷中心 (按對象分組)</span>
                    <span class="wb-tag" style="background:rgba(245,158,11,0.15); color:var(--warning); font-weight:700;">
                        共 ${pendingReimbs.length} 筆待結
                    </span>
                </div>
                <div style="font-size:0.75rem; color:var(--text-muted);">
                    勾選多個項目可啟用批次一鍵核銷落盤
                </div>
            </div>
            ${groupsHtml}
        </div>`;

        this.updateFloatingReimbBar();
    }

    toggleReimbGroup(target) {
        this.reimbGroupCollapsed[target] = !this.reimbGroupCollapsed[target];
        this.renderDailyLedger();
    }

    toggleReimbSelect(id) {
        if (this.selectedReimbIds.has(id)) {
            this.selectedReimbIds.delete(id);
        } else {
            this.selectedReimbIds.add(id);
        }
        this.updateFloatingReimbBar();
    }

    updateFloatingReimbBar() {
        let bar = document.getElementById('floatingReimbActionBar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'floatingReimbActionBar';
            bar.className = 'wb-floating-action-bar';
            document.body.appendChild(bar);
        }

        const count = this.selectedReimbIds.size;
        if (count === 0) {
            bar.classList.remove('active');
            return;
        }

        const records = this.data.dailyRecords || [];
        let totalAmt = 0;
        this.selectedReimbIds.forEach(id => {
            const r = records.find(x => x.id === id);
            if (r) {
                totalAmt += (parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0);
            }
        });

        bar.innerHTML = `
        <div style="color:#ffffff; font-size:0.9rem; font-weight:600; display:flex; align-items:center; gap:0.5rem;">
            <span>💳 已選取 <strong>${count}</strong> 筆代墊款</span>
            <span class="mono" style="color:#10b981; font-size:1.1rem; font-weight:700;">共 $${Math.round(totalAmt).toLocaleString()}</span>
        </div>
        <button type="button" class="btn-settle" onclick="(app.dailyLedgerView || app.dailyView).settleSelectedReimbursements()">
            ⚡ 一鍵結清落盤
        </button>`;
        bar.classList.add('active');
    }

    async settleSelectedReimbursements() {
        if (this.selectedReimbIds.size === 0) return;
        const count = this.selectedReimbIds.size;
        const records = this.data.dailyRecords || [];
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);

        let totalSettled = 0;
        this.selectedReimbIds.forEach(id => {
            const r = records.find(x => x.id === id);
            if (r) {
                r.reimbursed = true;
                totalSettled += (parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0);
                const rowEl = document.getElementById('reimb_row_' + id);
                if (rowEl) rowEl.classList.add('clearing');
            }
        });

        // 儲存資料庫並原子化落盤
        if (typeof app.saveData === 'function') {
            app.saveData();
        }

        setTimeout(() => {
            this.selectedReimbIds.clear();
            this.renderDailyLedger();
            if (typeof app.showToast === 'function') {
                app.showToast(`🎉 已成功結清 ${count} 筆代墊款 (共 $${Math.round(totalSettled).toLocaleString()}) 並落盤！`, 'success');
            }
        }, 300);
    }

    // ==========================================
    // ⚖️ 電腦端「皮夾現金一鍵盤點平帳 (Cash Reconciliation)」模組 (Milestone 2.3)
    // ==========================================
    _getTargetMonthCashCandidates() {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(curMonth);
        }

        let monthAssets = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(curMonth));
        if (monthAssets.length === 0 && typeof app.getLatestBankAssets === 'function') {
            monthAssets = app.getLatestBankAssets() || [];
        }

        // 過濾出非負債/非信用卡之活存與現金帳戶，且將含「現金 / 皮夾 / 零用 / Cash」排在最前面
        const candidates = monthAssets.filter(b => {
            const name = (b.bankName || '').toLowerCase();
            const type = b.accountType || '';
            return type !== '負債' && !name.includes('信用卡') && !name.includes('負債');
        });

        candidates.sort((a, b) => {
            const aIsCash = /現金|皮夾|零用|錢包|cash/i.test(a.bankName || '') ? 0 : 1;
            const bIsCash = /現金|皮夾|零用|錢包|cash/i.test(b.bankName || '') ? 0 : 1;
            return aIsCash - bIsCash;
        });

        return { curMonth, candidates, allMonthAssets: monthAssets };
    }

    openCashReconcileModal() {
        const modal = document.getElementById('modalCashReconcile');
        if (!modal) return;

        const { candidates } = this._getTargetMonthCashCandidates();
        const selectEl = document.getElementById('cashReconAccountSelect');
        if (selectEl) {
            let html = '';
            const hasExplicitCash = candidates.some(b => /現金|皮夾|零用|錢包|cash/i.test(b.bankName || ''));
            if (!hasExplicitCash) {
                html += `<option value="__CREATE_CASH__">✨ 現金 (自動建立「現金」專屬帳戶)</option>`;
            }
            candidates.forEach(b => {
                const bal = Math.round(parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
                html += `<option value="${b.bankName}">${b.bankName} (帳面: $${bal.toLocaleString()})</option>`;
            });
            selectEl.innerHTML = html;
        }

        const actualInput = document.getElementById('cashReconActualInput');
        if (actualInput) actualInput.value = '';
        const noteInput = document.getElementById('cashReconNoteInput');
        if (noteInput) noteInput.value = '';
        const modeRec = document.getElementById('cashReconModeRecord');
        if (modeRec) modeRec.checked = true;

        this.onCashReconAccountChange();
        modal.classList.add('active');
        setTimeout(() => {
            if (actualInput) actualInput.focus();
        }, 80);
    }

    closeCashReconcileModal() {
        const modal = document.getElementById('modalCashReconcile');
        if (modal) modal.classList.remove('active');
    }

    onCashReconAccountChange() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const sysBalEl = document.getElementById('cashReconSystemBalance');
        if (!selectEl || !sysBalEl) return;

        const selectedName = selectEl.value;
        if (selectedName === '__CREATE_CASH__') {
            sysBalEl.textContent = '$0';
        } else {
            const { candidates } = this._getTargetMonthCashCandidates();
            const found = candidates.find(b => b.bankName === selectedName);
            const bal = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
            sysBalEl.textContent = `$${bal.toLocaleString()}`;
        }
        this.updateCashReconDiffPreview();
    }

    updateCashReconDiffPreview() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const actualInput = document.getElementById('cashReconActualInput');
        const diffTextEl = document.getElementById('cashReconDiffText');
        const diffBanner = document.getElementById('cashReconDiffBanner');
        const catGroup = document.getElementById('cashReconCategoryGroup');
        const catSelect = document.getElementById('cashReconCategorySelect');
        const modeRecord = document.getElementById('cashReconModeRecord')?.checked !== false;

        if (catGroup) {
            catGroup.style.display = modeRecord ? 'grid' : 'none';
        }
        if (!selectEl || !actualInput || !diffTextEl) return;

        const selectedName = selectEl.value;
        let sysBal = 0;
        if (selectedName !== '__CREATE_CASH__') {
            const { candidates } = this._getTargetMonthCashCandidates();
            const found = candidates.find(b => b.bankName === selectedName);
            sysBal = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
        }

        const rawActual = actualInput.value.trim();
        if (rawActual === '' || isNaN(parseFloat(rawActual))) {
            diffTextEl.textContent = '請輸入皮夾實際金額';
            diffTextEl.style.color = 'var(--text-muted)';
            if (diffBanner) diffBanner.style.borderColor = 'var(--card-border)';
            return;
        }

        const actualBal = Math.round(parseFloat(rawActual));
        const delta = actualBal - sysBal;

        if (delta === 0) {
            diffTextEl.textContent = '✨ 帳面與皮夾完全吻合 ($0 誤差)';
            diffTextEl.style.color = '#10b981';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(16,185,129,0.4)';
        } else if (delta < 0) {
            const absDiff = Math.abs(delta);
            diffTextEl.textContent = modeRecord
                ? `🔴 短少 -$${absDiff.toLocaleString()} (將自動補登一筆 $${absDiff.toLocaleString()} 支出)`
                : `🔴 短少 -$${absDiff.toLocaleString()} (將直接修正帳戶餘額為 $${actualBal.toLocaleString()})`;
            diffTextEl.style.color = 'var(--danger)';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(239,68,68,0.4)';
            if (catSelect && catSelect.value === '💵 其他收入') {
                catSelect.value = '📦 其他支出';
            }
        } else {
            diffTextEl.textContent = modeRecord
                ? `🟢 溢餘 +$${delta.toLocaleString()} (將自動補登一筆 +$${delta.toLocaleString()} 收入)`
                : `🟢 溢餘 +$${delta.toLocaleString()} (將直接修正帳戶餘額為 $${actualBal.toLocaleString()})`;
            diffTextEl.style.color = '#10b981';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(16,185,129,0.4)';
            if (catSelect) {
                catSelect.value = '💵 其他收入';
            }
        }
    }

    async executeCashReconcile() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const actualInput = document.getElementById('cashReconActualInput');
        if (!selectEl || !actualInput) return;

        const rawActual = actualInput.value.trim();
        if (rawActual === '' || isNaN(parseFloat(rawActual)) || parseFloat(rawActual) < 0) {
            alert('請輸入大於或等於 0 的皮夾實際金額！');
            actualInput.focus();
            return;
        }

        const actualBal = Math.round(parseFloat(rawActual));
        const modeRecord = document.getElementById('cashReconModeRecord')?.checked !== false;
        const catSelect = document.getElementById('cashReconCategorySelect');
        const customNote = (document.getElementById('cashReconNoteInput')?.value || '').trim();
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);

        const { curMonth, candidates, allMonthAssets } = this._getTargetMonthCashCandidates();
        let targetAccountName = selectEl.value;
        let targetAsset = null;

        if (targetAccountName === '__CREATE_CASH__') {
            targetAccountName = '現金';
            const latestDate = allMonthAssets.length > 0 ? allMonthAssets[0].date : `${curMonth}/01`;
            targetAsset = {
                id: `bank_${Date.now()}_cash`,
                date: latestDate,
                bankName: '現金',
                accountType: '活存',
                currency: 'TWD',
                originalAmount: 0,
                exchangeRate: 1,
                twdAmount: 0,
                includeInTotal: true,
                note: '皮夾現金帳戶'
            };
            this.data.bankAssets = this.data.bankAssets || [];
            this.data.bankAssets.push(targetAsset);
            if (this.data.meta && Array.isArray(this.data.meta.accountList) && !this.data.meta.accountList.includes('現金')) {
                this.data.meta.accountList.unshift('現金');
            }
        } else {
            targetAsset = candidates.find(b => b.bankName === targetAccountName);
        }

        if (!targetAsset) {
            alert('找不到對應的目標帳戶，請重試！');
            return;
        }

        const sysBal = Math.round(parseFloat(targetAsset.twdAmount) || parseFloat(targetAsset.originalAmount) || 0);
        const delta = actualBal - sysBal;

        if (delta === 0) {
            this.closeCashReconcileModal();
            if (typeof app.showToast === 'function') {
                app.showToast(`✨ [${targetAccountName}] 帳面與實盤完全吻合 ($${actualBal.toLocaleString()})，無須調整！`, 'info');
            }
            return;
        }

        const absDiff = Math.abs(delta);
        const defaultNote = `[⚖️ 現金盤點] 帳面 $${sysBal.toLocaleString()} ➔ 實盤 $${actualBal.toLocaleString()}`;
        const finalNote = customNote ? `${defaultNote} (${customNote})` : defaultNote;

        if (modeRecord) {
            // 模式 A：生成記帳流水並透過 applyRecordToBank 同步餘額
            const isShortage = delta < 0;
            const recordType = isShortage ? 'expense' : 'income';
            const chosenCat = isShortage
                ? ((catSelect && catSelect.value !== '💵 其他收入') ? catSelect.value : '📦 其他支出')
                : '💵 其他收入';

            const recDate = this.selectedDate && this.selectedDate.startsWith(curMonth)
                ? this.selectedDate
                : this.getTodayDateStr();

            const newRecord = {
                id: `rec_cash_recon_${Date.now()}`,
                date: recDate,
                type: recordType,
                category: chosenCat,
                amount: absDiff,
                reimbursableAmount: 0,
                reimbursableTarget: '',
                account: targetAccountName,
                toAccount: '',
                note: finalNote
            };

            this.data.dailyRecords = this.data.dailyRecords || [];
            this.data.dailyRecords.unshift(newRecord);
            this.applyRecordToBank(newRecord, false);
        } else {
            // 模式 B：純修正帳戶餘額，不計入當月收支流水（若為歷史月盤點則同步向後級聯調整差額）
            const engine = (app && app.engine) || null;
            if (delta !== 0 && engine && typeof engine.applyBankDeltaCascading === 'function') {
                engine.applyBankDeltaCascading(this.data.bankAssets, curMonth, targetAccountName, delta);
            } else {
                targetAsset.twdAmount = actualBal;
                targetAsset.originalAmount = actualBal;
            }
        }

        if (typeof app.saveData === 'function') {
            await app.saveData();
        }
        this.closeCashReconcileModal();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();

        if (typeof app.showToast === 'function') {
            const modeLabel = modeRecord ? '已自動補登差額流水並平帳' : '已純校正帳戶餘額 (不計收支)';
            app.showToast(`⚖️ [${targetAccountName}] 盤點完成！實盤 $${actualBal.toLocaleString()} (${modeLabel})`, 'success');
        }
    }

    // ==========================================
    // 💳 信用卡「分期雙軌隔離 ＆ 本期帳單校準中心」模組 (Milestone 3.1)
    // ==========================================
    getInstallmentStatsForPlan(plan, targetMonth) {
        if (!plan) return { postedCount: 0, remainingTerms: 0, unbilledAmount: 0, nextTermNum: 1, nextTermAmount: 0, futureTailAmount: 0, futureTermsCount: 0, currentTermAmount: 0, isCompleted: true, isPostedThisMonth: false };
        const totalTerms = Math.max(1, parseInt(plan.totalTerms, 10) || 12);
        const paidBefore = Math.max(0, parseInt(plan.paidTermsBeforeStart ?? plan.priorPaidTerms, 10) || 0);
        const postedMonths = Array.isArray(plan.postedMonths) ? plan.postedMonths : [];
        const postedCount = Math.min(totalTerms, paidBefore + postedMonths.length);
        const remainingTerms = Math.max(0, totalTerms - postedCount);
        const isCompleted = remainingTerms <= 0;

        const regAmt = Math.round(parseFloat(plan.regularTermAmount ?? plan.monthlyAmount) || Math.floor((parseFloat(plan.totalAmount) || 0) / totalTerms));
        const firstAmt = Math.round(parseFloat(plan.firstTermAmount) || regAmt);

        // 當期期數與金額 (例如第 3 期)
        const nextTermNum = Math.min(totalTerms, postedCount + 1);
        const currentTermAmount = isCompleted ? 0 : (nextTermNum === 1 ? firstAmt : regAmt);

        // 未來未到期續期尾款 (第 nextTermNum + 1 期到最後一期，不含當期)
        let futureTailAmount = 0;
        let futureTermsCount = 0;
        if (!isCompleted && nextTermNum < totalTerms) {
            for (let t = nextTermNum + 1; t <= totalTerms; t++) {
                futureTailAmount += (t === 1 ? firstAmt : regAmt);
                futureTermsCount++;
            }
        }

        // 全部未扣款總額 (當期 + 未來尾款)
        const unbilledAmount = currentTermAmount + futureTailAmount;

        const curM = (targetMonth || this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const isPostedThisMonth = postedMonths.includes(curM);

        return {
            totalTerms,
            postedCount,
            remainingTerms,
            nextTermNum,
            nextTermAmount: currentTermAmount,
            currentTermAmount,
            futureTermsCount,
            futureTailAmount,
            unbilledAmount,
            isCompleted,
            isPostedThisMonth
        };
    }

    getCardInstallmentSummary(cardName, targetMonth) {
        const plans = (this.data.installmentPlans || []).filter(p => p.enabled !== false);
        const clean = (cardName || '').trim().toLowerCase();
        let unbilledTotal = 0;
        let totalFutureTail = 0;
        let totalCurrentTerm = 0;
        let activeCount = 0;
        const matchedPlans = [];

        plans.forEach(p => {
            const pCard = (p.cardAccount || '').trim().toLowerCase();
            if (pCard && pCard === clean) {
                const st = this.getInstallmentStatsForPlan(p, targetMonth);
                if (!st.isCompleted) {
                    unbilledTotal += st.unbilledAmount;
                    totalFutureTail += st.futureTailAmount;
                    totalCurrentTerm += st.currentTermAmount;
                    activeCount++;
                    matchedPlans.push({ plan: p, stats: st });
                }
            }
        });

        return {
            unbilledTotal,
            totalUnbilled: unbilledTotal,
            totalFutureTail,
            totalCurrentTerm,
            activeCount,
            matchedPlans
        };
    }

    getCreditCardConfig(cardName) {
        const clean = (cardName || '').trim();
        const saved = (this.data.meta && this.data.meta.creditCardConfigs && this.data.meta.creditCardConfigs[clean]) || null;
        const assetItem = (this.data.bankAssets || []).find(b => b.bankName === clean && (b.closingDay || b.autoPayAccount));

        // 以下關鍵字僅用於推斷「預設結帳日與自動扣款行」的初始建議值，非帳務扣款比對
        const defaultClosing = clean.includes('富邦') ? 20 : 24;
        const defaultAutoPay = clean.includes('台新') ? '台新Richart' : (clean.includes('富邦') ? '富邦' : '');

        return {
            closingDay: Math.max(1, Math.min(31, parseInt(saved?.closingDay ?? assetItem?.closingDay, 10) || defaultClosing)),
            autoPayAccount: (saved?.autoPayAccount ?? assetItem?.autoPayAccount ?? defaultAutoPay).trim()
        };
    }

    getCardCycleBreakdown(cardName, targetMonth) {
        const clean = (cardName || '').trim();
        const curMonth = (targetMonth || this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const { allMonthAssets } = this._getCreditCardAccountsForMonth();
        const found = allMonthAssets.find(b => b.bankName === clean) || (this.data.bankAssets || []).find(b => b.bankName === clean);
        const rawTwd = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
        const totalLedgerDebt = rawTwd < 0 ? Math.abs(rawTwd) : 0;

        const instSummary = this.getCardInstallmentSummary(clean, curMonth);
        const futureTail = Math.round(instSummary.totalFutureTail || 0);
        const currentTermInst = Math.round(instSummary.totalCurrentTerm || 0);
        const activeInstallmentCount = instSummary.activeCount || 0;

        // 本期實質應繳帳單款 (扣除未來未到期尾款)
        // 使用者設計初衷：信用卡總欠款中，先扣掉其餘未來分期未繳的金額
        // 若總負債 30,555，未來分期尾款 22,563，則本期應繳 = 30,555 - 22,563 = 7,992
        // 這 7,992 精確包含當期第 3 期分期 3,089 與一般刷卡消費 4,903
        let statementDue = totalLedgerDebt;
        if (futureTail > 0 && totalLedgerDebt > futureTail) {
            statementDue = totalLedgerDebt - futureTail;
        } else if (futureTail > 0 && totalLedgerDebt <= futureTail) {
            statementDue = currentTermInst;
        }

        const generalSpend = Math.max(0, statementDue - currentTermInst);

        return {
            cardName: clean,
            month: curMonth,
            rawTwd,
            totalLedgerDebt,
            statementDue,
            futureInstallmentTail: futureTail,
            currentTermInstallments: currentTermInst,
            generalSpend,
            unbilledInstallments: futureTail, // 未來未到期尾款
            activeInstallmentCount,
            totalCreditUsed: totalLedgerDebt
        };
    }

    _getCreditCardAccountsForMonth() {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(curMonth);
        }

        let monthAssets = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(curMonth));
        if (monthAssets.length === 0 && typeof app.getLatestBankAssets === 'function') {
            monthAssets = app.getLatestBankAssets() || [];
        }

        const creditCards = monthAssets.filter(b => {
            const name = (b.bankName || '').toLowerCase();
            const type = b.accountType || '';
            const amt = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
            return type === '負債' || name.includes('信用卡') || name.includes('負債') || name.includes('卡') || amt < 0;
        });

        return { curMonth, creditCards, allMonthAssets: monthAssets };
    }

    openInstallmentModal(preselectCard = '') {
        const modal = document.getElementById('modalCreditInstallment');
        if (!modal) return;

        const { creditCards, allMonthAssets } = this._getCreditCardAccountsForMonth();
        const calibSelect = document.getElementById('calibCardSelect');
        const instCardSelect = document.getElementById('instCardSelect');

        const listToUse = creditCards.length > 0 ? creditCards : allMonthAssets;
        const optionsHtml = listToUse.map(b => {
            const bal = Math.round(parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
            const selected = (preselectCard && b.bankName === preselectCard) ? 'selected' : '';
            return `<option value="${b.bankName}" ${selected}>${b.bankName} (目前帳面: ${bal < 0 ? '-$' + Math.abs(bal).toLocaleString() : '$' + bal.toLocaleString()})</option>`;
        }).join('');

        if (calibSelect) calibSelect.innerHTML = optionsHtml;
        if (instCardSelect) instCardSelect.innerHTML = optionsHtml;

        this.onCalibCardSelectChange();
        this.updateInstallmentModalPreview();
        this.renderInstallmentModalList();
        modal.classList.add('active');
    }

    closeInstallmentModal() {
        this.editingInstallmentId = null;
        const modal = document.getElementById('modalCreditInstallment');
        if (modal) modal.classList.remove('active');
    }

    onCalibCardSelectChange() {
        if (typeof document === 'undefined') return;
        const calibSelect = document.getElementById('calibCardSelect');
        const sysBalInput = document.getElementById('calibCurrentSysBal');
        const targetDueInput = document.getElementById('calibTargetDueInput');
        if (!calibSelect || !sysBalInput) return;

        const cardName = calibSelect.value;
        const { allMonthAssets } = this._getCreditCardAccountsForMonth();
        const found = allMonthAssets.find(b => b.bankName === cardName);
        const bal = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;

        sysBalInput.value = bal < 0 ? `-$${Math.abs(bal).toLocaleString()} (目前負債)` : (bal === 0 ? '$0 (✅ 本期已繳清)' : `+$${bal.toLocaleString()} (溢繳)`);
        if (targetDueInput) {
            targetDueInput.value = Math.abs(bal);
        }
    }

    executeCalibrateCardStatement() {
        const calibSelect = document.getElementById('calibCardSelect');
        const targetDueInput = document.getElementById('calibTargetDueInput');
        if (!calibSelect || !targetDueInput) return;

        const cardName = calibSelect.value;
        const rawDue = targetDueInput.value.trim();
        if (rawDue === '' || isNaN(parseFloat(rawDue)) || parseFloat(rawDue) < 0) {
            alert('請輸入 0 或大於 0 的實際應繳金額！');
            return;
        }

        const dueAmt = Math.round(parseFloat(rawDue));
        const { curMonth, allMonthAssets } = this._getCreditCardAccountsForMonth();
        const targetAsset = allMonthAssets.find(b => b.bankName === cardName);
        if (!targetAsset) {
            alert('找不到該信用卡帳戶！');
            return;
        }

        const newTwd = dueAmt === 0 ? 0 : -Math.abs(dueAmt);
        targetAsset.accountType = '負債';
        targetAsset.twdAmount = newTwd;
        targetAsset.originalAmount = newTwd;

        if (!this.data.meta) this.data.meta = {};
        if (!this.data.meta.cardStatementStatus) this.data.meta.cardStatementStatus = {};
        this.data.meta.cardStatementStatus[`${curMonth}_${cardName}`] = {
            calibratedAt: new Date().toISOString(),
            settled: dueAmt === 0,
            statementDue: dueAmt
        };

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.onCalibCardSelectChange();
        this.openInstallmentModal(cardName);
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();

        if (typeof app.showToast === 'function') {
            if (dueAmt === 0) {
                app.showToast(`✅ 已將 [${cardName}] 標記為「本期帳單已繳清 ($0)」！`, 'success');
            } else {
                app.showToast(`🎯 已將 [${cardName}] 卡面餘額校準為 -$${dueAmt.toLocaleString()}！`, 'success');
            }
        }
    }

    updateInstallmentModalPreview() {
        const totalAmt = Math.round(parseFloat(document.getElementById('instTotalAmtInput')?.value) || 0);
        const totalTerms = Math.max(1, parseInt(document.getElementById('instTotalTermsSelect')?.value, 10) || 12);
        const paidTerms = Math.max(0, parseInt(document.getElementById('instPaidTermsInput')?.value, 10) || 0);
        const firstInput = document.getElementById('instFirstTermAmtInput');
        const regInput = document.getElementById('instRegularTermAmtInput');
        const previewEl = document.getElementById('instFormulaPreviewText');

        if (totalAmt <= 0) {
            if (previewEl) previewEl.textContent = '';
            return;
        }

        const regAmt = Math.floor(totalAmt / totalTerms);
        const firstAmt = regAmt + (totalAmt - regAmt * totalTerms);

        if (firstInput) firstInput.value = firstAmt;
        if (regInput) regInput.value = regAmt;
        if (previewEl) {
            const rem = Math.max(0, totalTerms - paidTerms);
            previewEl.textContent = `首期 $${firstAmt.toLocaleString()} / 每期 $${regAmt.toLocaleString()} (剩餘 ${rem} 期)`;
        }
    }

    addInstallmentPlanFromModal() {
        const cardAccount = document.getElementById('instCardSelect')?.value || '';
        const title = (document.getElementById('instTitleInput')?.value || '').trim();
        const category = document.getElementById('instCategorySelect')?.value || '🛍️ 購物';
        const totalAmount = Math.round(parseFloat(document.getElementById('instTotalAmtInput')?.value) || 0);
        const totalTerms = Math.max(2, parseInt(document.getElementById('instTotalTermsSelect')?.value, 10) || 12);
        const paidTerms = Math.max(0, parseInt(document.getElementById('instPaidTermsInput')?.value, 10) || 0);
        const postCurrent = !!document.getElementById('instPostCurrentMonthCheckbox')?.checked;

        if (!cardAccount) {
            alert('請選擇刷卡銀行帳戶');
            return;
        }
        if (!title) {
            alert('請輸入分期品項名稱（例如：iPhone 16、保費分期）');
            return;
        }
        if (totalAmount <= 0) {
            alert('請輸入大於 0 的分期總金額');
            return;
        }
        if (paidTerms >= totalTerms) {
            alert('已繳過期數不可大於或等於總期數');
            return;
        }

        const regDefault = Math.floor(totalAmount / totalTerms);
        const firstDefault = regDefault + (totalAmount - regDefault * totalTerms);
        const firstAmt = Math.round(parseFloat(document.getElementById('instFirstTermAmtInput')?.value) || firstDefault);
        const regAmt = Math.round(parseFloat(document.getElementById('instRegularTermAmtInput')?.value) || regDefault);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');

        const planId = `inst_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`;
        const newPlan = {
            id: planId,
            cardAccount,
            title,
            category,
            totalAmount,
            totalTerms,
            paidTermsBeforeStart: paidTerms,
            firstTermAmount: firstAmt,
            regularTermAmount: regAmt,
            startMonth: curMonth,
            postedMonths: [],
            enabled: true
        };

        if (!this.data.installmentPlans) this.data.installmentPlans = [];
        this.data.installmentPlans.unshift(newPlan);

        if (postCurrent) {
            this.postInstallmentForCurrentMonth(planId, false);
        }

        // 清空表單
        const titleInput = document.getElementById('instTitleInput');
        const amtInput = document.getElementById('instTotalAmtInput');
        if (titleInput) titleInput.value = '';
        if (amtInput) amtInput.value = '';

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.renderInstallmentModalList();
        this.onCalibCardSelectChange();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.showToast === 'function') {
            app.showToast(`📅 已新增分期合約「${title}」(${totalTerms}期)！`, 'success');
        }
    }

    postInstallmentForCurrentMonth(planId, autoSave = true) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;

        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (!Array.isArray(plan.postedMonths)) plan.postedMonths = [];
        if (plan.postedMonths.includes(curMonth)) return;

        const st = this.getInstallmentStatsForPlan(plan, curMonth);
        if (st.isCompleted) return;

        const termNum = st.nextTermNum;

        // 【方案 C 純備忘模式】：僅推進期數進度與扣減尾款，絕不向 dailyRecords 注入流水
        plan.postedMonths.push(curMonth);

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderInstallmentModalList();
            this.onCalibCardSelectChange();
            this.renderDailyLedger();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.showToast === 'function') {
                app.showToast(`✓ 已標記 [${plan.title}] 本期已出帳（進度 ${termNum}/${plan.totalTerms} 期）！`, 'success');
            }
        }
    }

    batchMarkInstallmentsForCurrentMonth(cardAccount = '') {
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const plans = (this.data.installmentPlans || []).filter(p => {
            if (p.enabled === false) return false;
            if (cardAccount && (p.cardAccount || '').trim() !== cardAccount.trim()) return false;
            const st = this.getInstallmentStatsForPlan(p, curMonth);
            return !st.isCompleted && !st.isPostedThisMonth;
        });

        if (plans.length === 0) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.showToast === 'function') app.showToast('💡 本月所有進行中分期皆已標記出帳！', 'info');
            return;
        }

        plans.forEach(plan => {
            if (!Array.isArray(plan.postedMonths)) plan.postedMonths = [];
            if (!plan.postedMonths.includes(curMonth)) {
                plan.postedMonths.push(curMonth);
            }
        });

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderInstallmentModalList();
        this.onCalibCardSelectChange();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.showToast === 'function') {
            app.showToast(`✓ 已一鍵批次標記 ${plans.length} 筆分期為本期已出帳！`, 'success');
        }
    }

    unmarkInstallmentForCurrentMonth(planId, autoSave = true) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (Array.isArray(plan.postedMonths)) {
            plan.postedMonths = plan.postedMonths.filter(m => m !== curMonth);
        }

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderInstallmentModalList();
            this.onCalibCardSelectChange();
            this.renderDailyLedger();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.showToast === 'function') {
                app.showToast(`↩️ 已取消 [${plan.title}] 本期出帳標記`, 'info');
            }
        }
    }

    /**
     * 統一分期已繳期數校正核心 (純備忘模式，嚴禁寫入 dailyRecords)
     * 優先調整 paidTermsBeforeStart 以完整保留當月 postedMonths 出帳狀態
     */
    setInstallmentPaidCount(plan, targetPaidCount) {
        if (!plan) return 0;
        const totalTerms = Math.max(1, parseInt(plan.totalTerms, 10) || 1);
        const clamped = Math.max(0, Math.min(totalTerms, parseInt(targetPaidCount, 10) || 0));
        if (!Array.isArray(plan.postedMonths)) plan.postedMonths = [];

        if (clamped >= plan.postedMonths.length) {
            plan.paidTermsBeforeStart = clamped - plan.postedMonths.length;
        } else {
            plan.paidTermsBeforeStart = 0;
            // 僅當目標期數小於已標記月份數時，依時間保留較早月份並裁減多餘標記
            plan.postedMonths = plan.postedMonths.slice(0, clamped);
        }
        return clamped;
    }

    /**
     * 卡片快捷期數微調 (+1 補漏期 / -1 退回一期，純備忘模式)
     */
    adjustInstallmentPaidTerms(planId, delta, autoSave = true) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;
        const step = parseInt(delta, 10) || 0;
        if (step === 0) return;

        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const st = this.getInstallmentStatsForPlan(plan, curMonth);
        const nextPaid = this.setInstallmentPaidCount(plan, st.postedCount + step);
        if (nextPaid === st.postedCount) return;

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderInstallmentModalList();
            this.onCalibCardSelectChange();
            this.renderDailyLedger();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.showToast === 'function') {
                const actionText = step > 0 ? `+${step} 期` : `${step} 期`;
                app.showToast(`🔧 [${plan.title}] 已繳期數調整 (${actionText}) ➔ ${nextPaid}/${plan.totalTerms} 期`, 'success');
            }
        }
    }

    /**
     * 切換單張分期卡片內嵌編輯表單 (一次僅展開一張)
     */
    toggleEditInstallmentPlan(planId) {
        this.editingInstallmentId = (this.editingInstallmentId === planId) ? null : planId;
        this.renderInstallmentModalList();
    }

    /**
     * 儲存分期卡片完整編輯 (名稱、信用卡帳戶、總金額、總期數、已繳期數；純備忘模式)
     */
    saveInstallmentPlanEdit(planId, overrideValues = null, autoSave = true) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return false;

        let title, cardAccount, totalAmount, totalTerms, paidCount;
        if (overrideValues && typeof overrideValues === 'object') {
            title = String(overrideValues.title ?? plan.title ?? '').trim();
            cardAccount = String(overrideValues.cardAccount ?? plan.cardAccount ?? '').trim();
            totalAmount = Math.round(parseFloat(overrideValues.totalAmount) || 0);
            totalTerms = Math.round(parseFloat(overrideValues.totalTerms) || 0);
            paidCount = Math.round(parseFloat(overrideValues.paidCount) || 0);
        } else {
            if (typeof document === 'undefined') return false;
            title = (document.getElementById(`instEditTitle_${planId}`)?.value || '').trim();
            cardAccount = (document.getElementById(`instEditCard_${planId}`)?.value || '').trim();
            totalAmount = Math.round(parseFloat(document.getElementById(`instEditTotalAmt_${planId}`)?.value) || 0);
            totalTerms = Math.round(parseFloat(document.getElementById(`instEditTotalTerms_${planId}`)?.value) || 0);
            paidCount = Math.round(parseFloat(document.getElementById(`instEditPaidCount_${planId}`)?.value) || 0);
        }

        if (!title) {
            if (typeof alert === 'function') alert('請輸入分期品項名稱！');
            return false;
        }
        if (totalAmount <= 0) {
            if (typeof alert === 'function') alert('分期總金額必須大於 0！');
            return false;
        }
        if (totalTerms < 2 || totalTerms > 60) {
            if (typeof alert === 'function') alert('總期數需介於 2 至 60 期之間！');
            return false;
        }
        if (paidCount < 0 || paidCount > totalTerms) {
            if (typeof alert === 'function') alert(`已繳期數需介於 0 至 ${totalTerms} 期之間！`);
            return false;
        }

        // 依現有整數分攤規則重算每期與首期金額
        const regularAmt = Math.floor(totalAmount / totalTerms);
        const firstAmt = totalAmount - regularAmt * (totalTerms - 1);

        plan.title = title;
        if (cardAccount) plan.cardAccount = cardAccount;
        plan.totalAmount = totalAmount;
        plan.totalTerms = totalTerms;
        plan.regularTermAmount = regularAmt;
        plan.firstTermAmount = firstAmt;
        this.setInstallmentPaidCount(plan, paidCount);

        this.editingInstallmentId = null;

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderInstallmentModalList();
            this.onCalibCardSelectChange();
            this.renderDailyLedger();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.showToast === 'function') {
                app.showToast(`💾 已更新分期 [${plan.title}]（$${totalAmount.toLocaleString()}｜${paidCount}/${totalTerms} 期）`, 'success');
            }
        }
        return true;
    }

    renameInstallmentPlan(planId) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;
        const newTitle = prompt('請輸入新的分期品項名稱：', plan.title || '');
        if (newTitle === null || !newTitle.trim()) return;
        plan.title = newTitle.trim();
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderInstallmentModalList();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.showToast === 'function') app.showToast(`✏️ 已更新分期名稱為「${plan.title}」`, 'success');
    }

    async deleteInstallmentPlan(planId) {
        if (!confirm('確定要刪除此筆分期合約嗎？（已入帳的歷史流水將保留，未來期數不再派發）')) return;
        this.data.installmentPlans = (this.data.installmentPlans || []).filter(p => p.id !== planId);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') {
            await app.saveData();
        }
        this.renderInstallmentModalList();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 已移除分期合約，硬碟資料已同步', 'info');
    }

    renderInstallmentModalList() {
        if (typeof document === 'undefined') return;
        const deckEl = document.getElementById('installmentPlansCardDeck');
        const tbody = document.getElementById('installmentPlansTableBody');
        const container = deckEl || tbody;
        const activeCountEl = document.getElementById('instActiveCount');
        const totalUnbilledEl = document.getElementById('instTotalUnbilledAmt');
        if (!container) return;

        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const plans = this.data.installmentPlans || [];
        let activeCount = 0;
        let totalCurrentTerm = 0;
        let totalFutureTail = 0;

        if (plans.length === 0) {
            if (activeCountEl) activeCountEl.textContent = '0';
            if (totalUnbilledEl) totalUnbilledEl.textContent = '$0';
            const emptyHtml = `
            <div class="wb-empty-state" style="padding:2rem 1rem; border:1px dashed rgba(255,255,255,0.1); border-radius:10px;">
                <div style="font-size:2rem; margin-bottom:0.5rem;">💳</div>
                <div style="font-weight:600; color:var(--text-color);">目前尚無進行中的分期合約</div>
                <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.25rem;">可由上方「步驟 2」中途補登分期，或於記帳時勾選「信用卡分期」</div>
            </div>`;
            if (deckEl) deckEl.innerHTML = emptyHtml;
            else if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:1.75rem; color:var(--text-muted);">目前尚無分期合約</td></tr>`;
            return;
        }

        let html = '';
        plans.forEach(p => {
            const st = this.getInstallmentStatsForPlan(p, curMonth);
            if (!st.isCompleted) {
                activeCount++;
                totalCurrentTerm += st.currentTermAmount;
                totalFutureTail += st.futureTailAmount;
            }
            const progressPct = Math.min(100, Math.round((st.postedCount / st.totalTerms) * 100));
            const statusBadge = st.isCompleted
                ? `<span class="wb-tag" style="background:rgba(255,255,255,0.08); color:var(--text-muted);">🎉 已滿期結案</span>`
                : (st.isPostedThisMonth
                    ? `<span class="wb-tag success">✅ 已出帳本期</span>`
                    : `<span class="wb-tag" style="background:rgba(239,68,68,0.14); color:#ef4444; border:1px solid rgba(239,68,68,0.3); font-weight:700;">💳 本期應繳 (第${st.nextTermNum}期)</span>`);

            if (deckEl) {
                const escapeHtml = (str) => String(str || '')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
                const isEditing = this.editingInstallmentId === p.id;
                const safeTitle = escapeHtml(p.title);
                const safeCategory = escapeHtml(p.category);
                const safeCardAccount = escapeHtml(p.cardAccount);
                const { creditCards, allMonthAssets } = this._getCreditCardAccountsForMonth();
                const cardPool = creditCards.length > 0 ? creditCards : allMonthAssets;
                const cardNames = Array.from(new Set([
                    ...(p.cardAccount ? [p.cardAccount] : []),
                    ...cardPool.map(b => b.bankName).filter(Boolean)
                ]));
                const editCardOptions = cardNames.map(cName => {
                    const sel = cName === p.cardAccount ? 'selected' : '';
                    const escName = escapeHtml(cName);
                    return `<option value="${escName}" ${sel}>${escName}</option>`;
                }).join('');

                const editPanelHtml = isEditing ? `
                    <div class="wb-inst-edit-panel">
                        <div class="wb-inst-edit-grid">
                            <div>
                                <label class="wb-inst-edit-label">品項名稱</label>
                                <input type="text" id="instEditTitle_${p.id}" class="wb-input sm" value="${safeTitle}" style="width:100%;">
                            </div>
                            <div>
                                <label class="wb-inst-edit-label">所屬信用卡</label>
                                <select id="instEditCard_${p.id}" class="wb-select sm" style="width:100%;">
                                    ${editCardOptions}
                                </select>
                            </div>
                            <div>
                                <label class="wb-inst-edit-label">分期總金額 (TWD)</label>
                                <input type="number" id="instEditTotalAmt_${p.id}" class="wb-input sm mono" min="1" step="1" value="${Math.round(p.totalAmount || 0)}" style="width:100%;">
                            </div>
                            <div>
                                <label class="wb-inst-edit-label">總期數</label>
                                <input type="number" id="instEditTotalTerms_${p.id}" class="wb-input sm mono" min="2" max="60" step="1" value="${st.totalTerms}" style="width:100%;">
                            </div>
                            <div>
                                <label class="wb-inst-edit-label">已繳期數 (0~${st.totalTerms})</label>
                                <input type="number" id="instEditPaidCount_${p.id}" class="wb-input sm mono" min="0" max="${st.totalTerms}" step="1" value="${st.postedCount}" style="width:100%;">
                            </div>
                        </div>
                        <div class="wb-inst-edit-footer">
                            <span style="font-size:0.72rem; color:var(--text-muted);">💡 調整期數與金額僅更新分期備忘與未到期尾款，不影響日常流水帳</span>
                            <div style="display:flex; gap:0.45rem;">
                                <button type="button" class="wb-btn sm" onclick="app.toggleEditInstallmentPlan('${p.id}')">取消</button>
                                <button type="button" class="wb-btn sm primary" onclick="app.saveInstallmentPlanEdit('${p.id}')">💾 儲存修改</button>
                            </div>
                        </div>
                    </div>` : '';

                // 現代立體分期進度卡片 (Deck Card)
                html += `
                <div class="wb-inst-deck-card" style="${st.isCompleted && !isEditing ? 'opacity:0.55;' : ''}">
                    <!-- 卡片頂部：品項名稱、卡片帳戶、狀態標籤與操作工具群 -->
                    <div class="wb-inst-card-top">
                        <div class="wb-inst-card-title-group">
                            <span class="wb-inst-card-title">${safeTitle}</span>
                            <span style="font-size:0.76rem; color:var(--text-muted);">${safeCategory}</span>
                            <span class="wb-inst-card-bank">${safeCardAccount}</span>
                            ${statusBadge}
                        </div>
                        <div class="wb-inst-card-actions">
                            ${(!st.isCompleted && !st.isPostedThisMonth)
                                ? `<button type="button" class="wb-btn sm" onclick="app.postInstallmentForCurrentMonth('${p.id}')" style="font-size:0.74rem; padding:0.22rem 0.55rem; background:rgba(16,185,129,0.18); border:1px solid rgba(16,185,129,0.4); color:#10b981; font-weight:700;" title="標記本期已出帳並扣減剩餘期數與尾款（不影響日常流水帳）">✓ 標記本期出帳</button>`
                                : (st.isPostedThisMonth && !st.isCompleted
                                    ? `<button type="button" class="wb-btn sm" onclick="app.unmarkInstallmentForCurrentMonth('${p.id}')" style="font-size:0.74rem; padding:0.22rem 0.45rem; color:var(--text-muted);" title="取消本期出帳標記">↩️</button>`
                                    : '')}
                            <button type="button" class="wb-btn sm ${isEditing ? 'primary' : ''}" onclick="app.toggleEditInstallmentPlan('${p.id}')" style="font-size:0.74rem; padding:0.22rem 0.48rem;" title="編輯分期合約與已繳期數">✏️</button>
                            <button type="button" class="wb-btn sm danger" onclick="app.deleteInstallmentPlan('${p.id}')" style="font-size:0.74rem; padding:0.22rem 0.45rem;" title="刪除分期">🗑️</button>
                        </div>
                    </div>

                    <!-- 分期進度條 (內建 -1 / +1 期數快捷校正器) -->
                    <div class="wb-inst-progress-bar-wrap">
                        <div class="wb-inst-progress-info">
                            <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                                <span>已繳進度：<strong style="color:var(--primary); font-family:var(--font-mono);">${st.postedCount} / ${st.totalTerms} 期</strong> (${progressPct}%)</span>
                                <span class="wb-inst-stepper" title="快捷校正已繳期數（補記漏期或退回一期）">
                                    <button type="button" class="wb-inst-step-btn" onclick="app.adjustInstallmentPaidTerms('${p.id}', -1)" ${st.postedCount <= 0 ? 'disabled' : ''} title="已繳期數 -1">−</button>
                                    <button type="button" class="wb-inst-step-btn" onclick="app.adjustInstallmentPaidTerms('${p.id}', 1)" ${st.postedCount >= st.totalTerms ? 'disabled' : ''} title="已繳期數 +1（快速補漏期）">＋</button>
                                </span>
                            </div>
                            <span>${st.isCompleted ? '🎉 已全數繳清' : `尚有 ${st.remainingTerms} 期未扣`}</span>
                        </div>
                        <div class="wb-inst-bar-track">
                            <div class="wb-inst-bar-fill" style="width: ${progressPct}%;"></div>
                        </div>
                    </div>

                    <!-- 四欄對齊財務數據帶 (寬闊舒適，絕不擠壓) -->
                    <div class="wb-inst-metric-grid">
                        <div class="wb-inst-metric-cell">
                            <span class="wb-inst-metric-label">分期總金額</span>
                            <strong class="wb-inst-metric-val" style="color:var(--text-color);">$${Math.round(p.totalAmount || 0).toLocaleString()}</strong>
                        </div>
                        <div class="wb-inst-metric-cell">
                            <span class="wb-inst-metric-label">每期分攤</span>
                            <strong class="wb-inst-metric-val" style="color:var(--text-muted);">-$${Math.round(p.regularTermAmount || 0).toLocaleString()}/期</strong>
                        </div>
                        <div class="wb-inst-metric-cell">
                            <span class="wb-inst-metric-label">本期應繳款</span>
                            <strong class="wb-inst-metric-val" style="color:#ef4444;">${st.isCompleted ? '$0' : `-$${Math.round(st.currentTermAmount).toLocaleString()}`}</strong>
                            <span style="font-size:0.7rem; color:var(--text-muted);">第 ${st.nextTermNum} 期 (計入應繳)</span>
                        </div>
                        <div class="wb-inst-metric-cell">
                            <span class="wb-inst-metric-label">未來未到期尾款</span>
                            <strong class="wb-inst-metric-val" style="color:#f59e0b;">$${Math.round(st.futureTailAmount).toLocaleString()}</strong>
                            <span style="font-size:0.7rem; color:var(--text-muted);">第 ${Math.min(st.totalTerms, st.nextTermNum + 1)}~${st.totalTerms} 期 (剩 ${st.futureTermsCount} 期)</span>
                        </div>
                    </div>
                    ${editPanelHtml}
                </div>`;
            } else if (tbody) {
                // Table 兼容模式
                html += `
                <tr style="${st.isCompleted ? 'opacity:0.55;' : ''}">
                    <td><strong>${p.cardAccount}</strong></td>
                    <td>${p.title} <span style="font-size:0.72rem; color:var(--text-muted);">(${p.category || ''})</span></td>
                    <td class="text-right mono">$${Math.round(p.totalAmount || 0).toLocaleString()}</td>
                    <td class="text-right mono" style="color:var(--text-muted);">-$${Math.round(p.regularTermAmount || 0).toLocaleString()}/期</td>
                    <td style="text-align:center;" class="mono">
                        <span class="wb-tag" style="background:rgba(56,189,248,0.12); color:#38bdf8; font-weight:700;">
                            已繳 ${st.postedCount} / ${st.totalTerms} 期
                        </span>
                    </td>
                    <td class="text-right mono" style="color:#ef4444; font-weight:700;">
                        ${st.isCompleted ? '$0' : `-$${Math.round(st.currentTermAmount).toLocaleString()}`}
                        <div style="font-size:0.7rem; color:var(--text-muted); font-weight:normal;">第 ${st.nextTermNum} 期</div>
                    </td>
                    <td class="text-right mono" style="color:#f59e0b; font-weight:700;">
                        $${Math.round(st.futureTailAmount).toLocaleString()}
                        <div style="font-size:0.7rem; color:var(--text-muted); font-weight:normal;">剩 ${st.futureTermsCount} 期未到期</div>
                    </td>
                    <td style="text-align:center;">${statusBadge}</td>
                    <td style="text-align:center; white-space:nowrap;">
                        ${(!st.isCompleted && !st.isPostedThisMonth)
                            ? `<button class="wb-btn sm" onclick="app.postInstallmentForCurrentMonth('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem; background:rgba(16,185,129,0.18); border:1px solid rgba(16,185,129,0.4); color:#10b981; font-weight:700;" title="標記本期已出帳並扣減剩餘期數與尾款（不影響日常流水帳）">✓ 標記本期出帳</button>`
                            : (st.isPostedThisMonth && !st.isCompleted
                                ? `<button class="wb-btn sm" onclick="app.unmarkInstallmentForCurrentMonth('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem; color:var(--text-muted);" title="取消本期出帳標記">↩️</button>`
                                : '')}
                        <button class="wb-btn sm" onclick="app.renameInstallmentPlan('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem;" title="修改分期名稱">✏️</button>
                        <button class="wb-btn sm danger" onclick="app.deleteInstallmentPlan('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem;" title="刪除分期">🗑️</button>
                    </td>
                </tr>`;
            }
        });

        if (activeCountEl) activeCountEl.textContent = String(activeCount);
        if (totalUnbilledEl) totalUnbilledEl.innerHTML = `<span style="color:#ef4444; font-weight:700;">-$${Math.round(totalCurrentTerm).toLocaleString()} (當期分期小計)</span> ｜ 未來總尾款：<strong style="color:#f59e0b;">$${Math.round(totalFutureTail).toLocaleString()}</strong>`;
        container.innerHTML = html;
    }
}

if (typeof window !== "undefined") {
    window.DailyLedgerView = DailyLedgerView;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = DailyLedgerView;
}
