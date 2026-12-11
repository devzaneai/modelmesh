import AppKit
import Foundation
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var serverProcess: Process?
    private var spawnedServer = false
    private let dashboardURL = URL(string: "http://127.0.0.1:4321")!
    private let logPath = NSHomeDirectory() + "/Library/Logs/ModelMesh.log"

    private lazy var projectDir: String = {
        if let envDir = ProcessInfo.processInfo.environment["MODELMESH_DIR"], !envDir.isEmpty {
            return envDir
        }
        if let bundled = Bundle.main.resourcePath {
            let bundledApp = bundled + "/app"
            if FileManager.default.fileExists(atPath: bundledApp + "/server/index.ts") {
                return bundledApp
            }
        }
        if let plistDir = Bundle.main.object(forInfoDictionaryKey: "ModelMeshProjectDir") as? String,
           !plistDir.isEmpty,
           FileManager.default.fileExists(atPath: plistDir + "/server/index.ts") {
            return plistDir
        }
        let candidates = [
            NSHomeDirectory() + "/Dev/AI_Models/Dashboard",
            NSHomeDirectory() + "/modelmesh",
            NSHomeDirectory() + "/ModelMesh",
        ]
        for c in candidates {
            if FileManager.default.fileExists(atPath: c + "/server/index.ts") {
                return c
            }
        }
        return candidates[0]
    }()

    private var workspaceDir: String {
        let devBase = NSHomeDirectory() + "/Dev/AI_Models"
        if FileManager.default.fileExists(atPath: devBase) {
            return devBase + "/Workspace"
        }
        return NSHomeDirectory() + "/AI_Models/Workspace"
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.appearance = NSAppearance(named: .darkAqua)
        setupMenuBar()
        setupWindow()
        bootAndLoad()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopManagedServer()
    }

    // MARK: - Window & WebView Setup

    private func setupWindow() {
        let initialRect = NSRect(x: 0, y: 0, width: 1480, height: 940)
        window = NSWindow(
            contentRect: initialRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "ModelMesh"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 980, height: 680)
        window.backgroundColor = NSColor(calibratedRed: 0.024, green: 0.035, blue: 0.067, alpha: 1.0)
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("ModelMeshMainWindow")

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let contentView = NSView(frame: window.contentView!.bounds)
        contentView.autoresizingMask = [.width, .height]
        contentView.wantsLayer = true
        contentView.layer?.backgroundColor = window.backgroundColor.cgColor

        let topBarHeight: CGFloat = 28
        let webFrame = NSRect(
            x: 0,
            y: 0,
            width: contentView.bounds.width,
            height: contentView.bounds.height - topBarHeight
        )
        webView = WKWebView(frame: webFrame, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 13.3, *) {
            webView.isInspectable = true
        }

        let dragStrip = NSView(frame: NSRect(x: 0, y: contentView.bounds.height - topBarHeight, width: contentView.bounds.width, height: topBarHeight))
        dragStrip.autoresizingMask = [.width, .minYMargin]
        dragStrip.wantsLayer = true
        dragStrip.layer?.backgroundColor = NSColor(calibratedRed: 0.024, green: 0.035, blue: 0.067, alpha: 1.0).cgColor

        let titleLabel = NSTextField(labelWithString: "ModelMesh")
        titleLabel.font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        titleLabel.textColor = NSColor(calibratedWhite: 0.72, alpha: 1.0)
        titleLabel.alignment = .center
        titleLabel.frame = NSRect(x: 0, y: 5, width: contentView.bounds.width, height: 18)
        titleLabel.autoresizingMask = [.width]
        dragStrip.addSubview(titleLabel)

        contentView.addSubview(webView)
        contentView.addSubview(dragStrip)
        window.contentView = contentView

        showSplashHTML(message: "Starting ModelMesh engine...")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func showSplashHTML(message: String, isError: Bool = false) {
        let color = isError ? "#fb7185" : "#22d3ee"
        let html = """
        <!doctype html>
        <html>
        <head>
        <meta charset="utf-8" />
        <style>
          html, body {
            margin: 0; padding: 0; height: 100%; width: 100%;
            background: radial-gradient(ellipse 80% 50% at 20% 0%, rgba(14,165,233,0.16), transparent 60%), #060911;
            color: #e2e8f0;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
            display: flex; align-items: center; justify-content: center;
            -webkit-user-select: none;
          }
          .box { text-align: center; max-width: 480px; padding: 32px; }
          .spinner {
            width: 34px; height: 34px; margin: 0 auto 18px;
            border: 3px solid rgba(255,255,255,0.12);
            border-top-color: \(color);
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
          }
          @keyframes spin { to { transform: rotate(360deg); } }
          h1 { font-size: 18px; font-weight: 700; margin: 0 0 8px; }
          p { font-size: 13px; color: #94a3b8; line-height: 1.5; margin: 0; }
        </style>
        </head>
        <body>
          <div class="box">
            \(isError ? "" : "<div class=\"spinner\"></div>")
            <h1>ModelMesh</h1>
            <p>\(message)</p>
          </div>
        </body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // MARK: - Native Menu Bar

    private func setupMenuBar() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "About ModelMesh", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Open Project Folder in Finder", action: #selector(openProjectFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "Open Model Workspace in Finder", action: #selector(openWorkspaceFolder), keyEquivalent: "")
        appMenu.addItem(withTitle: "Open App Log", action: #selector(openLogFile), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide ModelMesh", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "Hide Others", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(withTitle: "Show All", action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit ModelMesh", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        let viewMenuItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reloadPage), keyEquivalent: "r")
        let hardReload = viewMenu.addItem(withTitle: "Hard Reload", action: #selector(hardReloadPage), keyEquivalent: "R")
        hardReload.keyEquivalentModifierMask = [.command, .shift]
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Zoom In", action: #selector(zoomIn), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "Zoom Out", action: #selector(zoomOut), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Actual Size", action: #selector(resetZoom), keyEquivalent: "0")
        viewMenu.addItem(.separator())
        let fullScreen = viewMenu.addItem(withTitle: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fullScreen.keyEquivalentModifierMask = [.control, .command]
        viewMenuItem.submenu = viewMenu
        mainMenu.addItem(viewMenuItem)

        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(.separator())
        windowMenu.addItem(withTitle: "Bring All to Front", action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)

        NSApp.mainMenu = mainMenu
        NSApp.windowsMenu = windowMenu
    }

    @objc private func reloadPage() { webView.reload() }
    @objc private func hardReloadPage() { webView.reloadFromOrigin() }
    @objc private func zoomIn() { webView.pageZoom = min(2.0, webView.pageZoom + 0.1) }
    @objc private func zoomOut() { webView.pageZoom = max(0.6, webView.pageZoom - 0.1) }
    @objc private func resetZoom() { webView.pageZoom = 1.0 }
    @objc private func openProjectFolder() { NSWorkspace.shared.open(URL(fileURLWithPath: projectDir)) }
    @objc private func openWorkspaceFolder() {
        try? FileManager.default.createDirectory(atPath: workspaceDir, withIntermediateDirectories: true)
        NSWorkspace.shared.open(URL(fileURLWithPath: workspaceDir))
    }
    @objc private func openLogFile() {
        if FileManager.default.fileExists(atPath: logPath) {
            NSWorkspace.shared.open(URL(fileURLWithPath: logPath))
        }
    }

    // MARK: - Backend Server Lifecycle

    private func isServerHealthy(completion: @escaping @Sendable (Bool) -> Void) {
        var req = URLRequest(url: URL(string: "http://127.0.0.1:4321/api/system")!)
        req.timeoutInterval = 1.2
        URLSession.shared.dataTask(with: req) { _, response, error in
            if error == nil, let http = response as? HTTPURLResponse, http.statusCode == 200 {
                completion(true)
            } else {
                completion(false)
            }
        }.resume()
    }

    private func findNodeBinary() -> String? {
        let candidates = [
            NSHomeDirectory() + "/.local/share/fnm/aliases/default/bin/node",
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            NSHomeDirectory() + "/.nvm/current/bin/node",
            NSHomeDirectory() + "/.volta/bin/node",
        ]
        for path in candidates {
            if FileManager.default.isExecutableFile(atPath: path) {
                return path
            }
        }
        return nil
    }

    private func bootAndLoad() {
        isServerHealthy { [weak self] alive in
            DispatchQueue.main.async {
                guard let self else { return }
                if alive {
                    self.webView.load(URLRequest(url: self.dashboardURL))
                    return
                }
                self.launchLocalServer()
                self.waitForServerReady(attemptsRemaining: 30)
            }
        }
    }

    private func launchLocalServer() {
        guard let nodeBin = findNodeBinary() else {
            showSplashHTML(
                message: "Node.js v22.5+ (or v24+) was not found. Install via Homebrew (`brew install node`) or fnm, then relaunch ModelMesh.",
                isError: true
            )
            return
        }

        let tsxScript = projectDir + "/node_modules/tsx/dist/cli.mjs"
        let serverEntry = projectDir + "/server/index.ts"

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [tsxScript, serverEntry]
        proc.currentDirectoryURL = URL(fileURLWithPath: projectDir)

        var env = ProcessInfo.processInfo.environment
        let nodeDir = URL(fileURLWithPath: nodeBin).deletingLastPathComponent().path
        env["PATH"] = [
            nodeDir,
            "/opt/homebrew/bin",
            "/usr/local/bin",
            NSHomeDirectory() + "/.local/bin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin",
        ].joined(separator: ":")
        env["PORT"] = "4321"
        proc.environment = env

        FileManager.default.createFile(atPath: logPath, contents: nil)
        if let fh = FileHandle(forWritingAtPath: logPath) {
            fh.truncateFile(atOffset: 0)
            proc.standardOutput = fh
            proc.standardError = fh
        }

        do {
            try proc.run()
            serverProcess = proc
            spawnedServer = true
        } catch {
            showSplashHTML(message: "Failed to launch ModelMesh server: \(error.localizedDescription)", isError: true)
        }
    }

    private func waitForServerReady(attemptsRemaining: Int) {
        if attemptsRemaining <= 0 {
            showSplashHTML(
                message: "Timed out waiting for http://127.0.0.1:4321. Open ModelMesh → Open App Log to inspect details.",
                isError: true
            )
            return
        }

        isServerHealthy { [weak self] alive in
            DispatchQueue.main.async {
                guard let self else { return }
                if alive {
                    self.webView.load(URLRequest(url: self.dashboardURL))
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                        self.waitForServerReady(attemptsRemaining: attemptsRemaining - 1)
                    }
                }
            }
        }
    }

    private func stopManagedServer() {
        guard spawnedServer, let proc = serverProcess, proc.isRunning else { return }
        proc.terminate()
        let deadline = Date().addingTimeInterval(2.5)
        while proc.isRunning && Date() < deadline {
            Thread.sleep(forTimeInterval: 0.05)
        }
        if proc.isRunning {
            kill(proc.processIdentifier, SIGKILL)
        }
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "ModelMesh"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "ModelMesh"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { resp in
            completionHandler(resp == .alertFirstButtonReturn)
        }
    }

    // MARK: - WKNavigationDelegate & WKDownloadDelegate

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        if url.scheme == "magnet" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        if let host = url.host, host != "127.0.0.1" && host != "localhost" && (url.scheme == "http" || url.scheme == "https") {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.url : nil)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
