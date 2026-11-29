package dev.soramaru.bootstrap

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Codec
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.UUID
import kotlin.concurrent.thread

@UnstableApi
internal class StudioAudio(private val activity: Activity) {
    companion object {
        const val microphoneRequest = 811
        const val fileRequest = 812
        private const val maxImport = 256L * 1024 * 1024
        private const val partMs = 24L * 60 * 1000
    }

    private var recorder: MediaRecorder? = null
    private var recording: File? = null
    private var started = 0L
    private var elapsed = 0L
    private var grant: Pair<MethodCall, MethodChannel.Result>? = null
    private var picker: Pair<MethodCall, MethodChannel.Result>? = null
    private var transformer: Transformer? = null
    private var cancelImport: (() -> Unit)? = null
    @Volatile
    private var importSession = 0
    private val cache get() = File(activity.cacheDir, "studio-audio").apply { mkdirs() }

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "start" -> {
                    check(recorder == null && picker == null && cancelImport == null && grant == null)
                    if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        grant = call to result
                        activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), microphoneRequest)
                    } else start(call, result)
                }
                "pause" -> { pause(); result.success(null) }
                "resume" -> {
                    check(started == 0L)
                    checkNotNull(recorder).resume()
                    started = SystemClock.elapsedRealtime()
                    result.success(null)
                }
                "meter" -> result.success(mapOf(
                    "level" to if (started == 0L) 0.0 else (recorder?.maxAmplitude ?: 0) / 32767.0,
                    "durationMs" to (elapsed + if (started == 0L) 0 else SystemClock.elapsedRealtime() - started)))
                "stop" -> {
                    updateTime()
                    val output = checkNotNull(recording)
                    val active = checkNotNull(recorder)
                    try { active.stop() } catch (failure: RuntimeException) {
                        output.delete()
                        throw failure
                    } finally { active.release(); recorder = null; recording = null }
                    result.success(mapOf("path" to output.path, "durationMs" to elapsed))
                }
                "discard" -> { discard(); result.success(null) }
                "openLink" -> {
                    val uri = Uri.parse(checkNotNull(call.argument<String>("url")))
                    check(uri.scheme == "https" && uri.host in setOf("t.pia.jp", "l-tike.com", "eplus.jp", "www.animate-onlineshop.jp") &&
                        uri.userInfo == null && uri.port == -1 && uri.fragment == null)
                    activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
                    result.success(null)
                }
                "pick" -> {
                    check(picker == null && recorder == null && cancelImport == null && grant == null)
                    picker = call to result
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
                    activity.startActivityForResult(intent, fileRequest)
                }
                else -> result.notImplemented()
            }
        } catch (_: Exception) {
            if (picker?.second === result) picker = null
            if (grant?.second === result) grant = null
            discard()
            result.error("studio_audio", "Audio operation failed", null)
        }
    }

    @Suppress("DEPRECATION")
    private fun start(call: MethodCall, result: MethodChannel.Result) {
        val quality = quality(call)
        val output = File(cache, UUID.randomUUID().toString() + ".m4a")
        val device = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(activity) else MediaRecorder()
        recording = output
        recorder = device
        device.setAudioSource(MediaRecorder.AudioSource.MIC)
        device.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        device.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        device.setAudioChannels(1)
        device.setAudioSamplingRate(48000)
        device.setAudioEncodingBitRate(quality)
        device.setOutputFile(output.path)
        device.prepare()
        device.start()
        elapsed = 0
        started = SystemClock.elapsedRealtime()
        result.success(null)
    }

    fun permission(granted: Boolean) {
        val request = grant ?: return
        grant = null
        if (!granted) request.second.error("microphone_denied", "Microphone access denied", null)
        else handle(request.first, request.second)
    }

    fun pause() {
        if (started == 0L) return
        recorder?.pause()
        updateTime()
    }

    private fun updateTime() {
        if (started != 0L) elapsed += SystemClock.elapsedRealtime() - started
        started = 0
    }

    fun discard() {
        recorder?.release()
        recorder = null
        recording?.delete()
        recording = null
        started = 0
        elapsed = 0
        importSession++
        val pending = cancelImport
        cancelImport = null
        pending?.invoke()
        picker?.second?.success(emptyList<Any>())
        picker = null
        grant?.second?.error("studio_audio", "Audio operation cancelled", null)
        grant = null
    }

    fun selection(resultCode: Int, uri: Uri?) {
        val request = picker ?: return
        picker = null
        if (resultCode != Activity.RESULT_OK || uri == null) {
            request.second.success(emptyList<Any>())
            return
        }
        val (call, result) = request
        val batch = ++importSession
        val input = File(cache, UUID.randomUUID().toString() + ".source")
        cancelImport = {
            input.delete()
            result.success(emptyList<Any>())
        }
        thread(name = "soramaru-audio-import") {
            try {
                activity.contentResolver.openInputStream(uri).use { stream ->
                    checkNotNull(stream)
                    input.outputStream().use { out ->
                        val chunk = ByteArray(65536)
                        var count = 0L
                        while (true) {
                            check(batch == importSession)
                            val length = stream.read(chunk)
                            if (length < 0) break
                            count += length
                            check(count <= maxImport)
                            out.write(chunk, 0, length)
                        }
                        check(count > 0)
                    }
                }
                val extractor = MediaExtractor()
                val duration = try {
                    extractor.setDataSource(input.path)
                    check(extractor.trackCount == 1)
                    val audio = extractor.getTrackFormat(0)
                    check(audio.getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true)
                    audio.getLong(MediaFormat.KEY_DURATION) / 1000
                } finally { extractor.release() }
                val limit = call.argument<Int>("limitMs")?.toLong() ?: partMs
                check(duration in 1..limit)
                activity.runOnUiThread {
                    if (batch == importSession) convert(input, duration, quality(call), batch, result)
                    else input.delete()
                }
            } catch (_: Exception) {
                input.delete()
                activity.runOnUiThread {
                    if (batch == importSession) {
                        cancelImport = null
                        result.error("audio_import", "Audio selection could not be converted", null)
                    }
                }
            }
        }
    }

    private fun quality(call: MethodCall): Int =
        if (call.argument<Int>("quality") == 128) 128000 else 96000

    private fun convert(input: File, duration: Long, quality: Int, batch: Int, reply: MethodChannel.Result) {
        val parts = mutableListOf<Map<String, Any>>()
        fun failed(part: File) {
            if (batch != importSession) return
            cancelImport = null
            transformer = null
            part.delete()
            input.delete()
            parts.forEach { File(it.getValue("path") as String).delete() }
            reply.error("audio_import", "Audio conversion failed", null)
        }
        fun next(start: Long) {
            if (start >= duration) {
                cancelImport = null
                input.delete()
                reply.success(parts)
                return
            }
            val end = minOf(start + partMs, duration)
            val output = File(cache, UUID.randomUUID().toString() + ".m4a")
            cancelImport = {
                transformer?.cancel()
                transformer = null
                output.delete()
                input.delete()
                parts.forEach { File(it.getValue("path") as String).delete() }
                reply.success(emptyList<Any>())
            }
            try {
                val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(start).setEndPositionMs(end).build()
                val source = MediaItem.Builder().setUri(Uri.fromFile(input)).setClippingConfiguration(clip).build()
                val rate = SonicAudioProcessor().apply { setOutputSampleRateHz(48000) }
                val item = EditedMediaItem.Builder(source).setRemoveVideo(true)
                    .setEffects(Effects(listOf(rate), emptyList())).build()
                val delegate = DefaultEncoderFactory.Builder(activity).build()
                val encoder = object : Codec.EncoderFactory {
                    override fun audioNeedsEncoding(): Boolean = true
                    override fun createForAudioEncoding(format: Format): Codec =
                        delegate.createForAudioEncoding(format.buildUpon().setAverageBitrate(quality).build())
                    override fun createForVideoEncoding(format: Format): Codec = error("Audio tracks only")
                }
                val engine = Transformer.Builder(activity).setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .setEncoderFactory(encoder).addListener(object : Transformer.Listener {
                        override fun onCompleted(composition: Composition, result: ExportResult) {
                            if (batch != importSession) return
                            transformer = null
                            if (!output.isFile || output.length() !in 1..26_214_400) {
                                failed(output)
                                return
                            }
                            parts.add(mapOf("path" to output.path, "durationMs" to (end - start)))
                            next(end)
                        }
                        override fun onError(composition: Composition, result: ExportResult, exception: ExportException) {
                            failed(output)
                        }
                    }).build()
                transformer = engine
                engine.start(item, output.path)
            } catch (_: Exception) { failed(output) }
        }
        next(0)
    }
}
