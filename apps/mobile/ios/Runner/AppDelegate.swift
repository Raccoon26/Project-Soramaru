import Flutter
import UIKit
import ImageIO
import Network
import AVFoundation
import UniformTypeIdentifiers

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let studioAudio = StudioAudio()
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    FlutterMethodChannel(name: "dev.soramaru/push", binaryMessenger: engineBridge.applicationRegistrar.messenger())
      .setMethodCallHandler { call, result in
        if call.method == "channels" { result(nil); return }
        guard call.method == "settings" else { result(FlutterMethodNotImplemented); return }
        let path: String
        if #available(iOS 16.0, *) { path = UIApplication.openNotificationSettingsURLString }
        else { path = UIApplication.openSettingsURLString }
        guard let url = URL(string: path) else { result(FlutterError(code: "settings_unavailable", message: nil, details: nil)); return }
        UIApplication.shared.open(url) { opened in
          if opened { result(nil) }
          else { result(FlutterError(code: "settings_unavailable", message: nil, details: nil)) }
        }
      }
    FlutterMethodChannel(name: "dev.soramaru/studio-audio", binaryMessenger: engineBridge.applicationRegistrar.messenger())
      .setMethodCallHandler { [studioAudio] call, result in studioAudio.handle(call, result) }
    let network = NWPathMonitor()
    network.start(queue: DispatchQueue(label: "dev.soramaru.offline"))
    let offline = FlutterMethodChannel(
      name: "dev.soramaru/offline",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    offline.setMethodCallHandler { call, result in
      guard call.method == "status" else { result(FlutterMethodNotImplemented); return }
      let home = URL(fileURLWithPath: NSHomeDirectory())
      let capacity = try? home.resourceValues(forKeys: [.volumeAvailableCapacityKey]).volumeAvailableCapacity
      result(["wifi": network.currentPath.usesInterfaceType(.wifi), "available": capacity ?? 0])
    }
    let photos = FlutterMethodChannel(
      name: "dev.soramaru/photos",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    photos.setMethodCallHandler { call, result in
      guard call.method == "convertHeic" else { result(FlutterMethodNotImplemented); return }
      guard let input = call.arguments as? FlutterStandardTypedData,
        (16...20_971_520).contains(input.data.count) else {
        result(FlutterError(code: "photo_decode", message: "Invalid HEIF", details: nil))
        return
      }
      DispatchQueue.global(qos: .userInitiated).async {
        let output = Self.convertHeif(input.data)
        DispatchQueue.main.async {
          if let output { result(FlutterStandardTypedData(bytes: output)) }
          else { result(FlutterError(code: "photo_decode", message: "HEIF conversion failed", details: nil)) }
        }
      }
    }
    let drafts = FlutterMethodChannel(
      name: "dev.soramaru/drafts",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    drafts.setMethodCallHandler { call, result in
      guard call.method == "excludeFromBackup" else {
        result(FlutterMethodNotImplemented)
        return
      }
      do {
        let support = try FileManager.default.url(
          for: .applicationSupportDirectory, in: .userDomainMask,
          appropriateFor: nil, create: true
        )
        var directory = support.appendingPathComponent("soramaru-drafts", isDirectory: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        result(nil)
      } catch {
        result(FlutterError(code: "draft_storage", message: "Backup exclusion failed", details: nil))
      }
    }
  }

  private static func convertHeif(_ input: Data) -> Data? {
    let options = [kCGImageSourceShouldCache: false] as CFDictionary
    guard let source = CGImageSourceCreateWithData(input as CFData, options),
      CGImageSourceGetCount(source) == 1,
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      (1...16384).contains(width), (1...16384).contains(height), width * height <= 64_000_000,
      let raster = CGImageSourceCreateThumbnailAtIndex(source, 0, [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: min(2048, max(width, height)),
        kCGImageSourceShouldCacheImmediately: true
      ] as CFDictionary) else { return nil }
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: raster.width, height: raster.height,
        bitsPerComponent: 8, bytesPerRow: 0, space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else { return nil }
    context.draw(raster, in: CGRect(x: 0, y: 0, width: CGFloat(raster.width), height: CGFloat(raster.height)))
    guard let srgb = context.makeImage() else { return nil }
    let bytes = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(bytes, "public.jpeg" as CFString, 1, nil)
      else { return nil }
    CGImageDestinationAddImage(destination, srgb, [kCGImageDestinationLossyCompressionQuality: 0.96] as CFDictionary)
    return CGImageDestinationFinalize(destination) ? bytes as Data : nil
  }
}

final class StudioAudio: NSObject, UIDocumentPickerDelegate {
  private var recorder: AVAudioRecorder?
  private var source: URL?
  private var recordingQuality = 96
  private var recordingLimit = 1_440_000
  private var encodingRecording = false
  private var reply: FlutterResult?
  private weak var activePicker: UIDocumentPickerViewController?
  private var pickerQuality = 96
  private var pickerLimit = 1_440_000
  private var observing: [NSObjectProtocol] = []
  private let versionLock = NSLock()
  private var cancellationVersion = 0
  private var version: Int {
    versionLock.lock()
    defer { versionLock.unlock() }
    return cancellationVersion
  }

  override init() {
    super.init()
    observing = [
      NotificationCenter.default.addObserver(
        forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
      ) { [weak self] _ in
        self?.recorder?.pause()
      },
      NotificationCenter.default.addObserver(
        forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
      ) { [weak self] notification in
        guard let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
          type == AVAudioSession.InterruptionType.began.rawValue else { return }
        self?.recorder?.pause()
      }
    ]
  }

  deinit {
    observing.forEach { NotificationCenter.default.removeObserver($0) }
    discard()
  }

  private func temporary(_ name: String = "m4a") -> URL {
    FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(name)
  }

  fileprivate func handle(_ call: FlutterMethodCall, _ result: @escaping FlutterResult) {
    let options = call.arguments as? [String: Any] ?? [:]
    let quality = options["quality"] as? Int == 128 ? 128 : 96
    switch call.method {
    case "start":
      guard recorder == nil, reply == nil, !encodingRecording else { return result(error("studio_audio")) }
      let limit = min(1_440_000, options["limitMs"] as? Int ?? 1_440_000)
      guard limit >= 250 else { return result(error("studio_audio")) }
      let requestVersion = version
      let permission: (@escaping (Bool) -> Void) -> Void
      if #available(iOS 17.0, *) { permission = { AVAudioApplication.requestRecordPermission(completionHandler: $0) } }
      else { permission = { AVAudioSession.sharedInstance().requestRecordPermission($0) } }
      permission { granted in
        DispatchQueue.main.async {
          guard self.version == requestVersion else { return result(self.error("studio_audio")) }
          guard granted else { return result(self.error("microphone_denied")) }
          guard self.recorder == nil else { return result(self.error("studio_audio")) }
          let file = self.temporary("caf")
          do {
            let session = AVAudioSession.sharedInstance()
            let bluetooth: AVAudioSession.CategoryOptions
            if #available(iOS 26.0, *) { bluetooth = .allowBluetoothHFP }
            else { bluetooth = .allowBluetooth }
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, bluetooth])
            try session.setActive(true)
            let device = try AVAudioRecorder(url: file, settings: [
              AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000,
              AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
              AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
            ])
            device.isMeteringEnabled = true
            guard device.prepareToRecord(), device.record() else { throw StudioFailure.operation }
            self.recorder = device
            self.source = file
            self.recordingQuality = quality
            self.recordingLimit = limit
            result(nil)
          } catch {
            try? FileManager.default.removeItem(at: file)
            self.deactivateRecordingSession()
            result(self.error("studio_audio"))
          }
        }
      }
    case "pause": recorder?.pause(); result(nil)
    case "resume":
      guard let recorder else { return result(error("studio_audio")) }
      do {
        try AVAudioSession.sharedInstance().setActive(true)
        guard recorder.record() else { throw StudioFailure.operation }
        result(nil)
      } catch {
        deactivateRecordingSession()
        result(self.error("studio_audio"))
      }
    case "meter":
      recorder?.updateMeters()
      let peak = Double(recorder?.peakPower(forChannel: 0) ?? -160)
      result(["level": min(1, pow(10, peak / 20)), "durationMs": Int((recorder?.currentTime ?? 0) * 1000)])
    case "stop":
      finishRecording(result)
    case "discard": discard(); result(nil)
    case "openLink":
      guard let value = options["url"] as? String, let url = URL(string: value), url.scheme == "https",
        ["t.pia.jp", "l-tike.com", "eplus.jp", "www.animate-onlineshop.jp"].contains(url.host ?? ""),
        url.user == nil, url.password == nil, url.port == nil, url.fragment == nil else { return result(error("external_link")) }
      UIApplication.shared.open(url, options: [:]) { opened in result(opened ? nil : self.error("external_link")) }
    case "pick":
      guard reply == nil, recorder == nil, !encodingRecording,
        let presenter = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
          .flatMap({ $0.windows }).first(where: { $0.isKeyWindow })?.rootViewController else {
        return result(error("audio_import"))
      }
      reply = result
      pickerQuality = quality
      pickerLimit = min(5_400_000, options["limitMs"] as? Int ?? 1_440_000)
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.audio], asCopy: false)
      picker.delegate = self
      activePicker = picker
      presenter.present(picker, animated: true)
    default: result(FlutterMethodNotImplemented)
    }
  }

  private func error(_ code: String) -> FlutterError {
    FlutterError(code: code, message: "Audio operation failed", details: nil)
  }

  private func deactivateRecordingSession() {
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func finishRecording(_ result: @escaping FlutterResult) {
    guard let device = recorder, let raw = source else { return result(error("studio_audio")) }
    let requestedDuration = Int(device.currentTime * 1000)
    let (quality, limit, requestVersion) = (recordingQuality, recordingLimit, version)
    device.stop()
    recorder = nil
    source = nil
    encodingRecording = true
    deactivateRecordingSession()
    DispatchQueue.global(qos: .userInitiated).async {
      defer { try? FileManager.default.removeItem(at: raw) }
      var files: [URL] = []
      let output: [String: Any]?
      do {
        let audio = try AVAudioFile(forReading: raw)
        let capturedDuration = Int(Double(audio.length) * 1000 / audio.processingFormat.sampleRate)
        guard capturedDuration >= 250, abs(capturedDuration - requestedDuration) <= 500,
          self.version == requestVersion else { throw StudioFailure.operation }
        let encoded = try Self.encode(raw, quality: quality, limit: limit,
          makeOutput: { self.temporary() }, isCurrent: { self.version == requestVersion }, files: &files)
        guard encoded.count == 1 else { throw StudioFailure.operation }
        output = encoded[0]
      } catch {
        output = nil
      }
      let staged = files
      DispatchQueue.main.async {
        self.encodingRecording = false
        if self.version == requestVersion, let output {
          result(output)
        } else {
          staged.forEach { try? FileManager.default.removeItem(at: $0) }
          result(self.error("studio_audio"))
        }
      }
    }
  }

  private func discard() {
    versionLock.lock()
    cancellationVersion += 1
    versionLock.unlock()
    let pending = reply
    reply = nil
    activePicker?.dismiss(animated: false)
    activePicker = nil
    pending?([[String: Any]]())
    if let device = recorder {
      device.stop()
      recorder = nil
      deactivateRecordingSession()
    }
    if let source { try? FileManager.default.removeItem(at: source) }
    source = nil
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    guard activePicker === controller else { return }
    activePicker = nil
    let pending = reply
    reply = nil
    pending?([[String: Any]]())
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard activePicker === controller, let pending = reply else { return }
    activePicker = nil
    guard let input = urls.first else { reply = nil; return pending(error("audio_import")) }
    let quality = pickerQuality, limit = pickerLimit, requestVersion = version
    DispatchQueue.global(qos: .userInitiated).async {
      let access = input.startAccessingSecurityScopedResource()
      defer { if access { input.stopAccessingSecurityScopedResource() } }
      var files: [URL] = []
      do {
        let parts = try Self.encode(input, quality: quality, limit: limit,
          makeOutput: { self.temporary() }, isCurrent: { self.version == requestVersion }, files: &files)
        DispatchQueue.main.async {
          guard self.version == requestVersion else {
            files.forEach { try? FileManager.default.removeItem(at: $0) }
            return
          }
          self.reply = nil
          pending(parts)
        }
      } catch {
        files.forEach { try? FileManager.default.removeItem(at: $0) }
        DispatchQueue.main.async {
          guard self.version == requestVersion else { return }
          self.reply = nil
          pending(self.error("audio_import"))
        }
      }
    }
  }

  static func encode(_ input: URL, quality: Int, limit: Int,
    makeOutput: () -> URL, isCurrent: () -> Bool, files: inout [URL]
  ) throws -> [[String: Any]] {
    let size = try input.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
    guard (1...268_435_456).contains(size) else { throw StudioFailure.operation }
    let audio = try AVAudioFile(forReading: input)
    let format = audio.processingFormat
    let rate = format.sampleRate
    guard [44100.0, 48000.0].contains(rate), (1...2).contains(format.channelCount),
      audio.length > 0, Double(audio.length) * 1000 / rate <= Double(limit),
      let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192) else { throw StudioFailure.operation }
    let framesPerClip = AVAudioFramePosition(rate * 24 * 60)
    var parts: [[String: Any]] = []
    while audio.framePosition < audio.length {
      let start = audio.framePosition
      let end = min(audio.length, start + framesPerClip)
      let path = makeOutput()
      files.append(path)
      do {
        let output = try AVAudioFile(forWriting: path,
          settings: Self.settings(quality, rate: rate, channels: format.channelCount),
          commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        while audio.framePosition < end {
          guard isCurrent() else { throw StudioFailure.operation }
          try audio.read(into: buffer, frameCount: AVAudioFrameCount(min(8192, end - audio.framePosition)))
          guard buffer.frameLength > 0 else { throw StudioFailure.operation }
          try output.write(from: buffer)
        }
      }
      let bytes = try path.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
      guard (1...26_214_400).contains(bytes) else { throw StudioFailure.operation }
      parts.append(["path": path.path, "durationMs": Int(Double(end - start) * 1000 / rate)])
    }
    return parts
  }

  private static func settings(_ quality: Int, rate: Double, channels: AVAudioChannelCount) -> [String: Any] {
    [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: rate,
      AVNumberOfChannelsKey: channels, AVEncoderBitRateKey: 1000 * quality,
      AVEncoderBitRateStrategyKey: AVAudioBitRateStrategy_Constant]
  }

  private enum StudioFailure: Error { case operation }
}
