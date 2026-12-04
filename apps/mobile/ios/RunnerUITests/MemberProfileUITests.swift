import UIKit
import Vision
import XCTest

final class MemberProfileUITests: XCTestCase {
    private let tabNames = ["content", "notifications", "profile", "more", "feed"]
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        addUIInterruptionMonitor(withDescription: "Decline saving a synthetic password") { alert in
            let text = alert.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " ")
            guard text.contains("パスワードを保存しますか") || text.localizedCaseInsensitiveContains("save password")
            else { return false }
            let decline = alert.buttons.matching(NSPredicate(format: "label IN %@", ["今はしない", "保存しない", "Not Now", "Don’t Save"])).firstMatch
            guard decline.exists else { return false }
            decline.tap()
            return true
        }
        addUIInterruptionMonitor(withDescription: "Soramaru local network permission") { alert in
            let text = alert.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " ")
            guard text.contains("ローカルネットワーク") || text.localizedCaseInsensitiveContains("local network")
            else { return false }
            let allow = alert.buttons.matching(NSPredicate(format: "label IN %@", ["許可", "Allow", "OK"])).firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
        addUIInterruptionMonitor(withDescription: "Approved synthetic capture permissions") { alert in
            let env = ProcessInfo.processInfo.environment
            let text = alert.staticTexts.allElementsBoundByIndex.map(\.label).joined(separator: " ")
            let camera = env["SORAMARU_CAMERA_READY"] == "1" && (text.contains("カメラ") || text.localizedCaseInsensitiveContains("camera"))
            let microphone = env["SORAMARU_MICROPHONE_READY"] == "1" && (text.contains("マイク") || text.localizedCaseInsensitiveContains("microphone"))
            guard camera || microphone else { return false }
            let allow = alert.buttons.matching(NSPredicate(format: "label IN %@", ["許可", "Allow", "OK"])).firstMatch
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
    }

    func testMemberSessionAndTabs() throws {
        try openMemberSession()
        var samples: [String: [Double]] = [:]
        for _ in 0..<5 {
            for name in tabNames {
                record("tab-\(name)", in: &samples) {
                    let element = tab(name)
                    element.tap()
                    XCTAssertTrue(element.wait(for: \XCUIElement.isSelected, toEqual: true, timeout: 10))
                }
            }
            XCUIDevice.shared.press(.home)
            record("warm-feed", in: &samples) {
                app.activate()
                wait(tab("feed"), "The feed tab must remain visible after app activation")
            }
        }
        attach(samples, named: "XCUI tab and foreground intervals in milliseconds")
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Synthetic member feed"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    func testProfileApplicationLaunch() throws {
        try openMemberSession()
        app.terminate()
        let options = XCTMeasureOptions()
        options.iterationCount = 5
        measure(metrics: [XCTApplicationLaunchMetric(waitUntilResponsive: true)], options: options) {
            app.launch()
        }
        wait(tab("feed"), "A signed-in member must reach the feed after the measured launch")
    }

    func testSignedInLaunchToFeed() throws {
        try openMemberSession()
        var samples: [String: [Double]] = [:]
        for _ in 0..<5 {
            app.terminate()
            let start = ProcessInfo.processInfo.systemUptime
            app.launch()
            wait(tab("feed"), "Restored member session must reach the feed")
            samples["cold-feed-tab", default: []].append((ProcessInfo.processInfo.systemUptime - start) * 1000)
            wait(syntheticPost, "An authorized fixture post must appear after the feed route becomes visible")
            samples["cold-feed-post", default: []].append((ProcessInfo.processInfo.systemUptime - start) * 1000)
        }
        attach(samples, named: "XCUI signed-in launch to feed in milliseconds")
    }

    func testSyntheticFeedScroll() throws {
        try openMemberSession()
        let feed = app.scrollViews.firstMatch
        wait(feed, "The active member feed must have a scrollable list")
        wait(syntheticPost, "The synthetic feed must show the fixture post")
        var samples: [String: [Double]] = [:]
        for _ in 0..<5 {
            record("feed-scroll-and-return", in: &samples) {
                feed.swipeUp(velocity: .fast)
                feed.swipeDown(velocity: .fast)
                wait(syntheticPost, "The fixture post should remain reachable after scrolling")
            }
        }
        attach(samples, named: "XCUI feed swipe intervals in milliseconds")
    }

    func testFeedScrollSurvivesTabSwitch() throws {
        try openMemberSession()
        let feed = app.scrollViews.firstMatch
        wait(feed, "The initial fan feed must be scrollable")
        func feedText(_ lines: [ScreenText]) -> [ScreenText] {
            lines.filter { line in
                (0.20...0.77).contains(line.bounds.midY) && (
                    compact(line.text).contains("DEV17CAMERASYNTHETIC") ||
                    compact(line.text).contains("合成のバッジと投稿")
                )
            }
        }
        guard let start = waitForScreen("Show a visible synthetic post before scrolling", where: {
            !feedText($0).isEmpty
        }) else { return }
        let origin = feed.coordinate(withNormalizedOffset: CGVector(dx: 0.54, dy: 0.72))
        let destination = feed.coordinate(withNormalizedOffset: CGVector(dx: 0.54, dy: 0.43))
        origin.press(forDuration: 0.1, thenDragTo: destination, withVelocity: .slow, thenHoldForDuration: 0.4)
        func samePosition(_ fixture: ScreenText, as previous: ScreenText, tolerance: CGFloat) -> Bool {
            compact(fixture.text) == compact(previous.text) &&
                abs(fixture.bounds.midY - previous.bounds.midY) < tolerance
        }
        var previous: [ScreenText] = []
        var anchor: ScreenText?
        guard waitForScreen("Settle at a new visible fixture position before switching tabs", where: { lines in
            let current = feedText(lines)
            anchor = current.first { candidate in
                !feedText(start).contains { samePosition(candidate, as: $0, tolerance: 0.04) } &&
                    previous.contains { samePosition(candidate, as: $0, tolerance: 0.008) }
            }
            previous = current
            return anchor != nil
        }) != nil else { return }
        guard let anchor else { return XCTFail("A settled feed fixture must be visible") }
        attachScreenshot("Settled feed before switching tabs")
        tap(tab("content"), "Leave the scrolled feed")
        tap(tab("feed"), "Return to the same feed")
        _ = waitForScreen("The synthetic post must return to the same scrolled position") {
            feedText($0).contains { samePosition($0, as: anchor, tolerance: 0.035) }
        }
        attachScreenshot("Restored synthetic feed position")
    }

    func testSyntheticAudioStartAndSeek() throws {
        var samples: [String: [Double]] = [:]
        for _ in 0..<5 {
            app.terminate()
            let track = try openSyntheticVoiceTrack()
            record("audio-playing-state", in: &samples) {
                track.tap()
                _ = waitForScreen("Show the full player playing VOICE", where: isVoicePlaying)
            }
            guard let clock = voiceClock(in: readAppScreen()) else {
                return XCTFail("The playing track must have a visible clock")
            }
            let seekLater = clock.seconds < 30
            record("audio-seek-ui", in: &samples) {
                seekVoice(to: seekLater ? 0.62 : 0.25, from: clock.text)
                let expected = seekLater ? 34...47 : 10...23
                _ = waitForScreen("Show playback at the selected position") {
                    guard let advanced = self.voiceClock(in: $0) else { return false }
                    return expected.contains(advanced.seconds) && self.isVoicePlaying($0)
                }
            }
            pauseVoice()
        }
        attach(samples, named: "XCUI player intervals in milliseconds")
    }

    func testSyntheticAudioMiniPlayerAcrossTabs() throws {
        let track = try openSyntheticVoiceTrack()
        track.tap()
        guard let playing = waitForScreen("Show the full player playing VOICE", where: isVoicePlaying),
              let clock = voiceClock(in: playing) else { return }
        // Start near the beginning so the short fixture keeps playing across navigation.
        seekVoice(to: 0.20, from: clock.text)
        guard let rewound = waitForScreen("Show the rewound stream playing", where: { lines in
            self.isVoicePlaying(lines) && self.voiceClock(in: lines).map { (7...23).contains($0.seconds) } == true
        }) else { return }
        let close = app.buttons["閉じる"].firstMatch
        if close.exists && close.isHittable {
            close.tap()
        } else {
            guard let heading = rewound.first(where: { compact($0.text).contains("音声プレーヤー") }) else {
                return XCTFail("The full player heading must be visible before closing it")
            }
            tapScreen(x: 0.055, y: 1 - heading.bounds.midY)
        }
        guard waitForScreen("Return from the full player to the audio detail", where: { lines in
            self.hasText("音声詳細", in: lines, above: 0.75) ||
                self.hasText("再生する", in: lines, above: 0.25)
        }) != nil else { return }
        let feedTab = tab("feed")
        if feedTab.exists && feedTab.isHittable {
            feedTab.tap()
        } else {
            // The resolved audio detail uses the phone's five equal-width tab items.
            tapScreen(x: 0.1, y: 0.936)
        }
        guard waitForScreen("Display the main feed after crossing tabs", where: { lines in
            self.hasText("ファン投稿", in: lines, above: 0.75) ||
                self.hasText("投稿する", in: lines, above: 0.08)
        }) != nil else { return }
        attachScreenshot("VOICE mini player on the fan feed")
        let mini = element("soramaru.player.mini-open")
        if mini.exists && mini.isHittable {
            mini.tap()
        } else {
            // The mini player sits immediately above the known tab bar.
            tapScreen(x: 0.28, y: 0.87)
        }
        _ = waitForScreen("Reopen the full player without stopping VOICE", where: isVoicePlaying)
        pauseVoice()
    }

    private func openSyntheticVoiceTrack() throws -> XCUIElement {
        try openMemberSession()
        openAudioCatalog()
        tap(element("soramaru.audio.catalog.09000000-0000-4000-8000-000000000006"), "Open the synthetic VOICE title")
        let track = element("soramaru.audio.track.09000000-0000-4000-8000-000000000012")
        for _ in 0..<3 where !track.isHittable { app.swipeUp() }
        XCTAssertTrue(track.isHittable, "The 60-second track should be reachable in a fresh audio catalog")
        return track
    }

    private func seekVoice(to x: CGFloat, from clock: ScreenText) {
        let timeline = element("soramaru.player.position")
        if timeline.exists && timeline.isHittable {
            timeline.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.50)).tap()
        } else {
            tapScreen(x: x, y: 1 - clock.bounds.midY - 34 / app.frame.height)
        }
    }

    private func pauseVoice() {
        let pause = app.buttons["一時停止"].firstMatch
        if pause.exists && pause.isHittable {
            pause.tap()
        } else {
            guard let clock = voiceClock(in: readAppScreen()) else {
                return XCTFail("The player clock must remain visible before pausing")
            }
            tapScreen(x: 0.50, y: 1 - clock.text.bounds.midY + 34 / app.frame.height)
        }
        _ = waitForScreen("Confirm the synthetic track is paused") {
            self.hasText("一時停止中", in: $0, above: 0.12)
        }
    }

    private struct ScreenText {
        let text: String
        let bounds: CGRect
    }

    // Some iOS accessibility snapshots omit the whole Flutter view after a
    // route change. Check only the target app's rendered UI in that situation.
    private func readAppScreen() -> [ScreenText] {
        XCTAssertEqual(app.state, .runningForeground)
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["ja-JP", "en-US"]
        let handler = VNImageRequestHandler(data: app.screenshot().pngRepresentation, options: [:])
        do {
            try handler.perform([request])
            return (request.results ?? []).compactMap { result in
                result.topCandidates(1).first.map { ScreenText(text: $0.string, bounds: result.boundingBox) }
            }
        } catch {
            XCTFail("Unable to recognize text in the target app's screenshot")
            return []
        }
    }

    private func waitForScreen(_ message: String, where condition: ([ScreenText]) -> Bool) -> [ScreenText]? {
        let deadline = ProcessInfo.processInfo.systemUptime + 8
        repeat {
            let lines = readAppScreen()
            if condition(lines) { return lines }
            Thread.sleep(forTimeInterval: 0.25)
        } while ProcessInfo.processInfo.systemUptime < deadline
        attachScreenshot("Failed visual checkpoint")
        XCTFail(message)
        return nil
    }

    private func compact(_ text: String) -> String {
        text.filter { !$0.isWhitespace }
    }

    private func hasText(_ text: String, in lines: [ScreenText], above floor: CGFloat) -> Bool {
        lines.contains { $0.bounds.midY > floor && compact($0.text).contains(text) }
    }

    private func isVoicePlaying(_ lines: [ScreenText]) -> Bool {
        hasText("再生中", in: lines, above: 0.12) && voiceClock(in: lines) != nil
    }

    private func voiceClock(in lines: [ScreenText]) -> (text: ScreenText, seconds: Int)? {
        for line in lines {
            let time = line.text.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "：", with: ":")
            if time.hasPrefix("0:"), time.hasSuffix("/1:00"),
               let seconds = Int(time.dropFirst(2).dropLast(5)) {
                return (line, seconds)
            }
        }
        return nil
    }

    private func tapScreen(x: CGFloat, y: CGFloat) {
        app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
    }

    func testCoreMemberSessionIsolation() throws {
        let env = ProcessInfo.processInfo.environment
        guard let firstEmail = env["SORAMARU_TEST_EMAIL"],
              let firstPassword = env["SORAMARU_TEST_PASSWORD"],
              let secondEmail = env["SORAMARU_ALTERNATE_EMAIL"],
              let secondPassword = env["SORAMARU_ALTERNATE_PASSWORD"] else {
            throw XCTSkip("Two prepared synthetic member accounts are required")
        }
        try openMemberSession()
        signOut()
        let loginSubmittedAt = try signIn(email: firstEmail, password: firstPassword)
        let visibleFixture = app.descendants(matching: .any).matching(NSPredicate(
            format: "label CONTAINS %@ OR label CONTAINS %@", "DEV17 CAMERA SYNTHETIC", "合成のバッジと投稿"
        )).firstMatch
        wait(visibleFixture, "The freshly signed-in member must see an authorized fixture on the feed")
        let feedInterval = (ProcessInfo.processInfo.systemUptime - loginSubmittedAt) * 1000
        let firstNumber = memberNumber()
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertEqual(memberNumber(), firstNumber, "Foregrounding must preserve the active profile")
        app.terminate()
        try openMemberSession()
        XCTAssertEqual(memberNumber(), firstNumber, "Reopening must restore the same account")
        signOut()
        try signIn(email: secondEmail, password: secondPassword)
        let secondNumber = memberNumber()
        XCTAssertNotEqual(secondNumber, firstNumber, "A second account must see its own member profile")
        XCTAssertFalse(labeled(firstNumber).exists, "The previous account's member profile must remain hidden")
        signOut()
        try signIn(email: firstEmail, password: firstPassword)
        XCTAssertEqual(memberNumber(), firstNumber, "The first synthetic member must be able to sign back in")
        attach(["login-to-fixture-feed": [feedInterval]], named: "XCUI feed interval after sign-in in milliseconds")
    }

    private func memberNumber() -> String {
        tap(tab("profile"), "Open the active account profile")
        let number = app.descendants(matching: .any).matching(NSPredicate(
            format: "label BEGINSWITH %@", "会員番号"
        )).firstMatch
        wait(number, "The authenticated profile must contain the active member number")
        return number.label
    }

    private func signOut() {
        tap(tab("more"), "Open the app settings tab")
        tap(app.buttons["ログアウト"].firstMatch, "Start signing out from the device")
        let confirmations = app.buttons.matching(NSPredicate(format: "label == %@", "ログアウト"))
        tap(confirmations.allElementsBoundByIndex.last ?? confirmations.firstMatch, "Confirm signing out")
        wait(element("soramaru.auth.email"), "The account entry should reappear")
        XCTAssertFalse(tab("profile").exists, "A signed-out device must not expose the member profile")
    }

    @MainActor
    func testSyntheticRadioEndurance() throws {
        guard let configured = ProcessInfo.processInfo.environment["SORAMARU_RADIO_ENDURANCE_SECONDS"],
              let duration = Double(configured), (30...1_800).contains(duration) else {
            throw XCTSkip("Opt in to a synthetic RADIO endurance run")
        }
        try openMemberSession()
        openAudioCatalog()
        tap(labeled("RADIO"), "Select the RADIO catalog")
        tap(element("soramaru.audio.catalog.09000000-0000-4000-8000-000000000007"), "Open the synthetic RADIO title")
        tap(element("soramaru.audio.track.09000000-0000-4000-8000-000000000013"), "Play the synthetic RADIO track")
        let repeatControl = element("soramaru.player.repeat")
        tap(repeatControl, "Enable repeat for the synthetic RADIO fixture")
        XCTAssertTrue(repeatControl.wait(for: \.label, toEqual: "1曲リピート", timeout: 6))
        let replay = app.buttons["再生"].firstMatch
        if replay.isHittable { replay.tap() }
        let pause = app.buttons["一時停止"].firstMatch
        wait(pause, "The real device must start the member stream")
        let position = app.staticTexts.matching(NSPredicate(
            format: "label MATCHES %@", "0:0[1-9] / 0:10"
        )).firstMatch
        wait(position, "The RADIO position should advance after playback starts")

        let device = UIDevice.current
        let batteryMonitoring = device.isBatteryMonitoringEnabled
        device.isBatteryMonitoringEnabled = true
        defer { device.isBatteryMonitoringEnabled = batteryMonitoring }
        let process = ProcessInfo.processInfo
        let start = process.systemUptime
        let interval = min(60, duration / 3)
        var samples: [String: [Double]] = [:]
        defer { attach(samples, named: "Synthetic RADIO endurance observations") }
        func sample() {
            let elapsed = process.systemUptime - start
            let battery = Double(device.batteryLevel)
            let state = Double(device.batteryState.rawValue)
            let thermal = Double(process.thermalState.rawValue)
            samples["elapsed-seconds", default: []].append(elapsed)
            samples["battery-level", default: []].append(battery)
            samples["battery-state", default: []].append(state)
            samples["thermal-state", default: []].append(thermal)
            print("SORAMARU_RADIO_SAMPLE \(elapsed) \(battery) \(state) \(thermal)")
        }
        sample()
        print("SORAMARU_RADIO_ENDURANCE_STARTED")
        while process.systemUptime - start < duration {
            let elapsed = process.systemUptime - start
            let background = elapsed >= duration / 3 && elapsed < duration / 3 + interval
            if background { XCUIDevice.shared.press(.home) }
            Thread.sleep(forTimeInterval: min(interval, duration - elapsed))
            if background { app.activate() }
            XCTAssertEqual(app.state, .runningForeground, "The RADIO session must remain available")
            wait(pause, "The RADIO player should remain active across repeats")
            wait(position, "The RADIO stream should continue advancing across repeats")
            sample()
        }
        tap(pause, "End the synthetic RADIO run")
    }

    private func openAudioCatalog() {
        tap(tab("content"), "Open the content tab")
        tap(element("soramaru.content.voice"), "Open the audio catalog")
    }

    func testSyntheticPostSearch() throws {
        try openMemberSession()
        var samples: [String: [Double]] = [:]
        for _ in 0..<5 {
            tap(app.buttons["検索"].firstMatch, "Open member search from the feed")
            tap(app.textFields.matching(NSPredicate(format: "label CONTAINS %@", "キーワード")).firstMatch, "Search input")
            app.typeText("合成のバッジと投稿")
            record("search-to-result", in: &samples) {
                let submit = app.buttons.matching(NSPredicate(format: "label == %@", "検索")).firstMatch
                submit.tap()
                wait(button(containing: "合成のバッジと投稿"), "Show the visible synthetic result")
            }
            tap(app.buttons["キャンセル"].firstMatch, "Return to the member feed")
            wait(tab("feed"), "The member feed must remain accessible after search")
        }
        attach(samples, named: "XCUI post search intervals in milliseconds")
    }

    func testCameraSyntheticPost() throws {
        guard ProcessInfo.processInfo.environment["SORAMARU_CAMERA_READY"] == "1" else {
            throw XCTSkip("The rear camera must face only the approved synthetic target")
        }
        try openMemberSession()
        tab("feed").tap()
        tap(app.buttons["投稿する"].firstMatch, "Open the authenticated post composer")
        let body = app.textFields.matching(NSPredicate(format: "label CONTAINS %@", "本文")).firstMatch
        let marker = "DEV17 CAMERA SYNTHETIC"
        tap(body, "Enter the synthetic post marker")
        app.typeText(marker)
        tap(button(containing: "写真を追加"), "Open the attachment picker")
        tap(app.buttons["カメラで撮影"].firstMatch, "Launch the rear camera")
        let shutter = app.buttons.matching(NSPredicate(
            format: "identifier == %@ OR label IN %@", "PhotoCapture", ["写真を撮る", "写真を撮影", "撮影", "Take Picture", "Shutter"]
        )).firstMatch
        waitForCapturePermission(shutter, "Find the native shutter on the approved target")
        shutter.tap()
        let use = app.buttons.matching(NSPredicate(format: "label IN %@", ["写真を使用", "写真を使用する", "写真を使う", "Use Photo", "使用"])).firstMatch
        wait(use, "Accept the synthetic camera image")
        use.tap()
        wait(labeled("写真 1"), "The synthesized target photo must be staged")
        tap(app.buttons["完了"].firstMatch, "Add the checked photo to the post")
        wait(button(containing: "写真を追加（1/10）"), "The composer must contain exactly one photo")
        tap(app.buttons["投稿する"].firstMatch, "Publish the synthetic image to the local server")
        wait(button(containing: marker), "Show the published synthetic post in the authenticated feed")
        attachScreenshot("Synthetic camera post")
    }

    func testSyntheticStudioRecording() throws {
        try recordSyntheticAudio(quality: 96)
    }

    func testSyntheticStudioRecordingAtHighQuality() throws {
        try recordSyntheticAudio(quality: 128)
    }

    private func recordSyntheticAudio(quality: Int) throws {
        let env = ProcessInfo.processInfo.environment
        guard env["SORAMARU_MICROPHONE_READY"] == "1" else {
            throw XCTSkip("A synthetic tone and a quiet recording window are required")
        }
        try openMemberSession()
        if !app.buttons["公式投稿・収録"].exists {
            tab("more").tap()
            if !app.buttons["公式投稿・収録"].exists {
                tap(app.buttons["ログアウト"].firstMatch, "Sign out the synthetic member")
                let confirmations = app.buttons.matching(NSPredicate(format: "label == %@", "ログアウト"))
                tap(confirmations.allElementsBoundByIndex.last ?? confirmations.firstMatch, "Confirm signing out the synthetic member")
                try signIn(email: env["SORAMARU_STUDIO_EMAIL"], password: env["SORAMARU_STUDIO_PASSWORD"])
                tab("more").tap()
            }
        }
        tap(app.buttons["公式投稿・収録"].firstMatch, "Open the official artist studio")
        tap(button(containing: "VOICEを作成"), "Create a synthetic VOICE draft")
        if quality == 128 {
            tap(labeled("標準の音質"), "Open the recording quality menu")
            tap(labeled("高音質"), "Select 128 kbps")
        }
        tap(app.buttons["録音する"].firstMatch, "Start the real microphone")
        waitForCapturePermission(labeled("録音中"), "The session must enter recording state")
        print("SORAMARU_MIC_SAMPLE_READY")
        Thread.sleep(forTimeInterval: 5)
        tap(app.buttons["一時停止"].firstMatch, "Pause native recording")
        wait(labeled("一時停止中"), "Verify recording is paused")
        tap(app.buttons["再開"].firstMatch, "Resume native recording")
        wait(labeled("録音中"), "Verify recording resumed")
        print("SORAMARU_MIC_SAMPLE_READY")
        Thread.sleep(forTimeInterval: 5)
        tap(app.buttons["録音を終了"].firstMatch, "Finish the synthetic recording")
        tap(app.buttons["試聴する"].firstMatch, "Play the captured AAC sample")
        wait(app.buttons["試聴を一時停止"].firstMatch, "Verify that the recording can be played")
        if env["SORAMARU_STUDIO_CAPTURE_PREVIEW"] == "1" {
            print("SORAMARU_STUDIO_PREVIEW_READY_\(quality)")
            Thread.sleep(forTimeInterval: 7)
        }
        let pause = app.buttons["試聴を一時停止"].firstMatch
        if pause.isHittable { pause.tap() }
        tap(app.buttons["この音声を使用する"].firstMatch, "Preserve the synthetic recording in the draft")
        wait(app.buttons["下書きを保存"].firstMatch, "The draft action must remain available")
        attachScreenshot("Synthetic microphone recording draft")
    }

    private func openMemberSession() throws {
        app.launch()
        if tab("feed").waitForExistence(timeout: 8) { return }
        // The tap lets XCTest deliver a pending, app-specific permission prompt.
        if app.state == .runningForeground { app.coordinate(withNormalizedOffset: CGVector(dx: 0.50, dy: 0.20)).tap() }
        if tab("feed").waitForExistence(timeout: 5) { return }
        let email = ProcessInfo.processInfo.environment["SORAMARU_TEST_EMAIL"] ?? ""
        let password = ProcessInfo.processInfo.environment["SORAMARU_TEST_PASSWORD"] ?? ""
        try signIn(email: email, password: password)
    }

    @discardableResult
    private func signIn(email: String?, password: String?) throws -> Double {
        guard let email, let password else {
            throw XCTSkip("Only prepared synthetic fixture credentials can be used")
        }
        guard email.hasSuffix("@example.invalid"), password.count >= 12 else {
            throw XCTSkip("An active synthetic session or local test-runner credentials are required")
        }
        tap(element("soramaru.auth.email"), "Synthetic member email field")
        app.typeText(email)
        tap(element("soramaru.auth.password"), "Synthetic member password field")
        app.typeText(password)
        let signIn = app.buttons["ログイン"].firstMatch
        let submittedAt = ProcessInfo.processInfo.systemUptime
        tap(signIn, "Log in with a prepared synthetic account")
        wait(tab("feed"), "The fixture account must have accepted policies and a configured profile")
        return submittedAt
    }

    private func tab(_ name: String) -> XCUIElement {
        element("soramaru.tab.\(name)")
    }

    private func element(_ identifier: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    private func labeled(_ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    private var syntheticPost: XCUIElement {
        button(containing: "合成のバッジと投稿")
    }

    private func button(containing label: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
    }

    private func tap(_ element: XCUIElement, _ message: String) {
        for _ in 0..<3 where !element.isHittable { app.swipeUp() }
        guard element.isHittable else {
            let tree = XCTAttachment(string: app.debugDescription)
            tree.name = "Accessibility tree at failed interaction"
            tree.lifetime = .keepAlways
            add(tree)
            return XCTFail(message)
        }
        element.tap()
    }

    private func wait(_ element: XCUIElement, _ message: String) {
        XCTAssertTrue(element.waitForExistence(timeout: 15), message)
    }

    private func waitForCapturePermission(_ element: XCUIElement, _ message: String) {
        if !element.waitForExistence(timeout: 3) {
            // A tap gives the scoped interruption monitor a chance to handle the alert.
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.18)).tap()
        }
        wait(element, message)
    }

    private func attachScreenshot(_ name: String) {
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    private func record(_ label: String, in samples: inout [String: [Double]], _ operation: () -> Void) {
        let start = ProcessInfo.processInfo.systemUptime
        operation()
        samples[label, default: []].append((ProcessInfo.processInfo.systemUptime - start) * 1000)
    }

    private func attach(_ samples: [String: [Double]], named name: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: samples, options: [.prettyPrinted, .sortedKeys]) else {
            return XCTFail("Could not serialize timing samples")
        }
        let attachment = XCTAttachment(data: data, uniformTypeIdentifier: "public.json")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
