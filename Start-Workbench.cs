/*
 * 個人資產一體化工作台 - 原生極簡靜默啟動器 (Start-Workbench.cs)
 * 特色：
 *   1. 原生 Windows GUI (WinExe) 子系統，100% 零黑主控台視窗閃爍。
 *   2. 自動偵測 Port 8080，未啟動時背景喚起 Node.js 本地微服務。
 *   3. 自動透過系統預設瀏覽器開啟工作台首頁 (workbench.html)。
 *   4. 啟動完成後自身立即退出，零記憶體常駐。
 * 編碼標準: UTF-8 with BOM
 */

using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

namespace PersonalWorkbench
{
    static class Program
    {
        private const int TargetPort = 8080;
        private const string TargetUrl = "http://localhost:8080/workbench.html";

        [STAThread]
        static void Main()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            Directory.SetCurrentDirectory(baseDir);

            // 1. 檢測 Port 8080 是否已在監聽服務
            bool isRunning = IsPortInUse("127.0.0.1", TargetPort);

            if (!isRunning)
            {
                // 2. 若未啟動，以完全隱藏視窗之方式喚起 node server.js
                try
                {
                    ProcessStartInfo nodePsi = new ProcessStartInfo
                    {
                        FileName = "node",
                        Arguments = "server.js",
                        WorkingDirectory = baseDir,
                        CreateNoWindow = true,
                        UseShellExecute = false,
                        WindowStyle = ProcessWindowStyle.Hidden
                    };
                    Process.Start(nodePsi);

                    // 稍候 500ms 確保 Node.js 完成 HTTP 端口監聽
                    Thread.Sleep(500);
                }
                catch (Win32Exception)
                {
                    MessageBox.Show(
                        "找不到 Node.js 執行環境！\n\n請確認您的電腦已安裝 Node.js，且已將 node 加入系統 PATH 環境變數。",
                        "個人資產工作台 - 啟動失敗",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "啟動後端服務時發生未預期錯誤：\n" + ex.Message,
                        "個人資產工作台 - 啟動失敗",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }
            }

            // 3. 呼叫系統預設瀏覽器開啟工作台
            try
            {
                ProcessStartInfo browserPsi = new ProcessStartInfo(TargetUrl)
                {
                    UseShellExecute = true
                };
                Process.Start(browserPsi);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "無法自動開啟瀏覽器，請手動前往：\n" + TargetUrl + "\n\n錯誤原因: " + ex.Message,
                    "個人資產工作台 - 提示",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
            }

            // 4. 啟動器自身立刻退出，不佔用任何系統常駐記憶體
        }

        private static bool IsPortInUse(string host, int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(host, port, null, null);
                    bool success = ar.AsyncWaitHandle.WaitOne(300);
                    if (!success)
                    {
                        return false;
                    }
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }
    }
}
