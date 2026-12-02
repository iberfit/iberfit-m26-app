import SwiftUI
import WebKit
import Foundation
import Security
import IBERFITWebBridge

#if !DEBUG
#error("IBERFIT foreground certification host cannot be distributed.")
#endif

// Separate DEBUG application, not the one-shot QA host or PROD. The native
// user action approves an opaque binding only. The web application must
// revalidate the live account/session/grant before restoring or reading.
@main
struct IBERFITConnected360ForegroundQAApp: App {
    @StateObject private var state = ForegroundWorkoutState()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            VStack(spacing: 8) {
                Text("IBERFIT · Apple Salud · Certificación QA").font(.headline)
                Text(state.status).font(.caption).accessibilityAddTraits(.updatesFrequently)
                HStack {
                    Button("Autorizar actividad al abrir", action: state.approve)
                        .disabled(!state.canApprove)
                    Button("Retirar acceso local", action: state.withdraw)
                }.buttonStyle(.bordered)
                ForegroundWorkoutWebView(state: state)
            }
            .onAppear { if phase == .active { state.resume() } }
            .onChange(of: phase) { _, next in
                if next == .background { state.suspend() }
                else if next == .active { state.resume() }
            }
        }
    }
}

// One opaque approval per dedicated QA installation. No account identifiers,
// tokens, workout payloads or HealthKit permission claims are stored here.
private enum ForegroundApprovalStore {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "cl.iberfit.m26.connected360foregroundqa.approval.v1",
         kSecAttrAccount as String: "local-workout-intent",
         kSecAttrSynchronizable as String: false]
    }
    static func read() -> UUID? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &value) == errSecSuccess,
              let data = value as? Data, let text = String(data: data, encoding: .utf8) else { return nil }
        return UUID(uuidString: text)
    }
    @discardableResult static func erase() -> Bool {
        let result = SecItemDelete(query as CFDictionary)
        return result == errSecSuccess || result == errSecItemNotFound
    }
    static func save(_ binding: UUID) -> Bool {
        guard erase() else { return false }
        var request = query
        request[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        request[kSecValueData as String] = Data(binding.uuidString.lowercased().utf8)
        return SecItemAdd(request as CFDictionary, nil) == errSecSuccess
    }
}

@MainActor
private final class ForegroundWorkoutState: ObservableObject {
    static let handler = "iberfitConnected360AppleForegroundQa"
    static let origin = "https://m26-canary.iberfit.cl"
    static let requestSchema = "iberfit.connected360.apple.foreground.qa.request.v1"
    @Published private(set) var status = "Inicia sesión en una cuenta de pruebas de Canary."
    @Published private(set) var canApprove = false
    private let reader = IBERFITIOSHealthKitWorkoutReader()
    private var binding: UUID?
    private var foreground = false
    private var approved = false
    private var busy = false
    private var restorationBlocked = false
    private var generation: UInt64 = 0
    private var pager: IBERFITAppleWorkoutCandidatePager?
    private var expiry: Task<Void, Never>?
    weak var view: WKWebView?

    static func trusted(_ url: URL?) -> Bool {
        guard let url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return parts.scheme?.lowercased() == "https"
            && parts.host?.lowercased() == "m26-canary.iberfit.cl"
            && parts.port == nil && parts.user == nil && parts.password == nil
    }

    private func refreshControls() {
        canApprove = foreground && binding != nil && !busy && !approved && Self.trusted(view?.url)
    }

    private func discardPage() {
        expiry?.cancel(); expiry = nil
        pager?.invalidate(); pager = nil
    }

    func resume() {
        guard !foreground else { return }
        foreground = true
        if let binding { reader.resumeForegroundCandidate(binding: binding) }
        refreshControls()
        if approved { notifyReady() }
    }

    func suspend() {
        foreground = false; generation &+= 1; busy = false
        reader.suspendForegroundCandidate()
        discardPage()
        refreshControls()
    }

    func invalidate(eraseApproval: Bool = true) {
        generation &+= 1; binding = nil; approved = false; busy = false
        reader.invalidate(); discardPage(); refreshControls()
        if eraseApproval && !ForegroundApprovalStore.erase() {
            restorationBlocked = true
            status = "Acceso local detenido. No se pudo retirar la autorización guardada; reintenta."
        } else {
            status = "Conexión local retirada. No se ha eliminado tu historial."
        }
    }

    func withdraw() {
        let previous = binding
        invalidate()
        if let previous { emit(["schema":"iberfit.connected360.apple.foreground.qa.state.v1",
            "binding":previous.uuidString.lowercased(), "state":"withdrawn"], binding: previous) }
    }

    func bind(_ next: UUID, requestId: String) {
        guard foreground, Self.trusted(view?.url) else { return }
        if binding != next {
            // A new document may restore only the exact opaque binding
            // already approved on this device, never another binding.
            let previous = ForegroundApprovalStore.read()
            invalidate(eraseApproval: false); binding = next
            reader.resumeForegroundCandidate(binding: next)
            if previous == next && !restorationBlocked {
                approved = reader.restoreForegroundCandidateApproval(binding: next)
            } else if !ForegroundApprovalStore.erase() {
                restorationBlocked = true
                status = "No se pudo retirar la autorización anterior. No se iniciará la lectura."
                refreshControls()
                emit(["schema":"iberfit.connected360.apple.foreground.qa.bound.v1",
                      "requestId":requestId,"binding":next.uuidString.lowercased(),"approved":false], binding: next)
                return
            }
            status = approved
                ? "Autorización local recuperada. Salud no informa si cada permiso se concedió."
                : "Autoriza localmente la lectura de entrenamientos al abrir. Requiere además permiso en Canary."
        }
        refreshControls()
        emit(["schema":"iberfit.connected360.apple.foreground.qa.bound.v1",
              "requestId":requestId,"binding":next.uuidString.lowercased(),"approved":approved], binding: next)
    }

    func approve() {
        guard canApprove, let binding else { return }
        generation &+= 1
        let lease = generation
        busy = true; refreshControls()
        reader.requestExplicitForegroundWorkoutAccess(binding: binding) { [weak self] result in
            Task { @MainActor [weak self] in
                guard let self, self.generation == lease, self.binding == binding, self.foreground else { return }
                self.busy = false
                if case .success = result {
                    self.approved = true
                    let saved = ForegroundApprovalStore.save(binding)
                    self.restorationBlocked = !saved
                    self.status = saved
                        ? "Lectura local autorizada para esta conexión. Salud no informa si cada permiso se concedió."
                        : "Lectura local autorizada solo para esta sesión. No se pudo guardar el permiso local."
                    self.notifyReady()
                } else {
                    self.status = "No se completó la autorización local. Puedes volver a intentarlo."
                }
                self.refreshControls()
            }
        }
    }

    private func notifyReady() {
        guard foreground, approved, let binding else { return }
        emit(["schema":"iberfit.connected360.apple.foreground.qa.state.v1",
              "binding":binding.uuidString.lowercased(),"state":"ready"], binding: binding)
    }

    func read(binding expected: UUID, requestId: String, days: Int, cursor: UUID?) {
        guard binding == expected, foreground, approved, Self.trusted(view?.url) else {
            error(requestId, binding: expected, code: "M26_V61_LOCAL_APPROVAL_REQUIRED"); return
        }
        guard !busy else { error(requestId, binding: expected, code: "M26_V61_NATIVE_BUSY"); return }
        if cursor != nil {
            sendPage(requestId, binding: expected, days: days, cursor: cursor); return
        }
        discardPage()
        generation &+= 1
        let lease = generation
        busy = true; refreshControls()
        reader.readForegroundCandidate(binding: expected, days: days) { [weak self] result in
            Task { @MainActor [weak self] in
                guard let self, self.generation == lease, self.binding == expected,
                      self.foreground, Self.trusted(self.view?.url) else { return }
                self.busy = false; self.refreshControls()
                switch result {
                case .failure:
                    self.error(requestId, binding: expected, code: "M26_V61_NATIVE_READ_FAILED")
                case .success(let pager):
                    self.pager = pager
                    self.expiry = Task { @MainActor [weak self] in
                        try? await Task.sleep(for: .seconds(120))
                        guard !Task.isCancelled, let self, self.generation == lease else { return }
                        self.discardPage()
                    }
                    self.sendPage(requestId, binding: expected, days: days, cursor: nil)
                }
            }
        }
    }

    private func sendPage(_ requestId: String, binding expected: UUID, days: Int, cursor: UUID?) {
        guard binding == expected, foreground, approved,
              let page = pager?.page(days: days, cursor: cursor),
              let data = try? JSONEncoder().encode(page),
              let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            discardPage()
            error(requestId, binding: expected, code: "M26_V54_APPLE_CURSOR_INVALID"); return
        }
        emit(["schema":"iberfit.connected360.apple.foreground.qa.page.v1",
              "requestId":requestId,"binding":expected.uuidString.lowercased(),"page":payload], binding: expected)
        if page.nextCursor == nil { discardPage() }
    }

    private func error(_ requestId: String, binding: UUID, code: String) {
        emit(["schema":"iberfit.connected360.apple.foreground.qa.error.v1",
              "requestId":requestId,"binding":binding.uuidString.lowercased(),"error":code], binding: binding)
    }

    private func emit(_ payload: [String: Any], binding expected: UUID) {
        guard foreground, let view, Self.trusted(view.url),
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        let script = """
        (function(){
          if(location.origin!=='https://m26-canary.iberfit.cl' ||
             window.__IBERFIT_APPLE_FOREGROUND_QA_BINDING__!=='\(expected.uuidString.lowercased())')return;
          window.dispatchEvent(new CustomEvent('iberfit:connected360-apple-foreground-qa',{detail:\(json)}));
        })();
        """
        view.evaluateJavaScript(script)
    }
}

private struct ForegroundWorkoutWebView: UIViewRepresentable {
    @ObservedObject var state: ForegroundWorkoutState
    func makeCoordinator() -> Coordinator { Coordinator(state) }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // Separate persistent WebKit profile for this DEBUG certification host.
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "67E7B6B2-7CAF-4D99-B5D5-4BC23D3D1184")!)
        config.userContentController.add(context.coordinator, name: ForegroundWorkoutState.handler)
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.isInspectable = false
        context.coordinator.view = view; state.view = view
        view.load(URLRequest(url: URL(string: ForegroundWorkoutState.origin + "/m26/")!))
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.state.invalidate(eraseApproval: false); coordinator.state.view = nil
        view.configuration.userContentController.removeScriptMessageHandler(forName: ForegroundWorkoutState.handler)
        view.stopLoading(); view.navigationDelegate = nil
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, @preconcurrency WKScriptMessageHandler {
        let state: ForegroundWorkoutState
        weak var view: WKWebView?
        init(_ state: ForegroundWorkoutState) { self.state = state }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard action.targetFrame?.isMainFrame == true, ForegroundWorkoutState.trusted(action.request.url) else {
                decisionHandler(.cancel); return
            }
            decisionHandler(.allow)
        }
        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            // A normal reload retires document callbacks without erasing
            // the prior approval. The next document must prove its scope.
            state.invalidate(eraseApproval: false)
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == ForegroundWorkoutState.handler, message.frameInfo.isMainFrame,
                  message.frameInfo.securityOrigin.protocol.lowercased() == "https",
                  message.frameInfo.securityOrigin.host.lowercased() == "m26-canary.iberfit.cl",
                  let webView = message.webView, webView === view,
                  ForegroundWorkoutState.trusted(webView.url),
                  let body = message.body as? [String: Any],
                  body["schema"] as? String == ForegroundWorkoutState.requestSchema,
                  let action = body["action"] as? String,
                  let id = body["requestId"] as? String, UUID(uuidString: id) != nil,
                  let value = body["binding"] as? String, let binding = UUID(uuidString: value) else { return }
            let basic = Set(["schema","action","requestId","binding"])
            switch action {
            case "health.bind":
                guard Set(body.keys) == basic else { return }
                state.bind(binding, requestId: id)
            case "health.invalidate":
                guard Set(body.keys) == basic else { return }
                state.invalidate()
            case "health.readPage":
                guard Set(body.keys) == basic.union(["days","cursor"]),
                      let days = body["days"] as? Int, [7,30].contains(days) else { return }
                let cursor: UUID?
                if body["cursor"] is NSNull { cursor = nil }
                else if let raw = body["cursor"] as? String, let parsed = UUID(uuidString: raw) { cursor = parsed }
                else { return }
                state.read(binding: binding, requestId: id, days: days, cursor: cursor)
            default: return
            }
        }
    }
}
