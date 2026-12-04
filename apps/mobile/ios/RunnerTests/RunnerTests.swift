import AVFoundation
import Foundation
import Testing
@testable import Runner

struct RunnerTests {
  @Test func syntheticToneEncodesAtBothStudioQualities() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let input = folder.appendingPathComponent("synthetic.wav")
    let format = try #require(AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1))
    let pcm = try #require(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 48_000))
    pcm.frameLength = 48_000
    let samples = try #require(pcm.floatChannelData?.pointee)
    for index in 0..<Int(pcm.frameLength) {
      samples[index] = Float(sin(2 * Double.pi * 880 * Double(index) / 48_000) * 0.25)
    }
    do {
      let wave = try AVAudioFile(forWriting: input, settings: format.settings)
      try wave.write(from: pcm)
    }

    for quality in [96, 128] {
      let path = folder.appendingPathComponent("tone-\(quality).m4a")
      var paths: [URL] = []
      let clips = try StudioAudio.encode(input, quality: quality, limit: 1440_000,
        makeOutput: { path }, isCurrent: { true }, files: &paths)
      #expect(paths == [path])
      #expect(clips.count == 1)
      #expect(clips.first?["durationMs"] as? Int == 1000)
      let audio = try AVAudioFile(forReading: path)
      #expect(audio.processingFormat.sampleRate == 48_000)
      #expect(audio.processingFormat.channelCount == 1)
      #expect(audio.fileFormat.streamDescription.pointee.mFormatID == kAudioFormatMPEG4AAC)
      let decoded = try #require(AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: 4096))
      try audio.read(into: decoded)
      #expect(decoded.frameLength > 0)
    }
  }
}
