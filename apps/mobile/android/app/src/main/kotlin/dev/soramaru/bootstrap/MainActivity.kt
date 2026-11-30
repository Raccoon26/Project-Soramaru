package dev.soramaru.bootstrap

import android.content.Intent
import android.app.NotificationChannel
import android.app.NotificationManager
import android.net.Uri
import android.provider.Settings
import android.content.pm.PackageManager
import android.content.pm.ApplicationInfo
import androidx.media3.common.util.UnstableApi
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.StatFs
import android.graphics.Bitmap
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.os.Build
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.roundToInt

@UnstableApi
class MainActivity : AudioServiceActivity() {
    private val studio by lazy { StudioAudio(this) }

    override fun onStop() {
        super.onStop()
        runCatching { studio.pause() }
    }

    override fun onDestroy() {
        studio.discard()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code == StudioAudio.microphoneRequest) studio.permission(results.firstOrNull() == PackageManager.PERMISSION_GRANTED)
    }

    @Deprecated("System document picker result")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        super.onActivityResult(code, result, data)
        if (code == StudioAudio.fileRequest) studio.selection(result, data?.data)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "dev.soramaru/push")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "channels" -> {
                        if (Build.VERSION.SDK_INT >= 26) {
                            val titles = mapOf(
                                "official" to "公式からのお知らせ", "community" to "ファン投稿・コメント",
                                "audio" to "VOICE・RADIO", "rewards" to "バッジ・メッセージカード",
                                "service" to "サービスに関するお知らせ"
                            )
                            val manager = getSystemService(NotificationManager::class.java)
                            manager.createNotificationChannels(titles.map { (id, label) ->
                                NotificationChannel(id, label, NotificationManager.IMPORTANCE_DEFAULT)
                            })
                        }
                        result.success(null)
                    }
                    "settings" -> {
                        val intent = if (Build.VERSION.SDK_INT >= 26) {
                            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                        } else {
                            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
                        }
                        runCatching { startActivity(intent) }.onSuccess { result.success(null) }
                            .onFailure { result.error("settings_unavailable", null, null) }
                    }
                    else -> result.notImplemented()
                }
            }
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "dev.soramaru/studio-audio")
                .setMethodCallHandler(studio::handle)
        }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "dev.soramaru/offline")
            .setMethodCallHandler { call, result ->
                if (call.method != "status") {
                    result.notImplemented()
                } else {
                    val manager = getSystemService(ConnectivityManager::class.java)
                    val network = manager?.getNetworkCapabilities(manager.activeNetwork)
                    val wifi = network?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
                    result.success(mapOf("wifi" to wifi, "available" to StatFs(filesDir.path).availableBytes))
                }
            }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "dev.soramaru/photos")
            .setMethodCallHandler { call, result ->
                if (call.method != "convertHeic") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val bytes = call.arguments as? ByteArray
                if (bytes == null || bytes.size !in 16..20_971_520 || Build.VERSION.SDK_INT < 28) {
                    result.error("photo_decode", "HEIF is unavailable", null)
                    return@setMethodCallHandler
                }
                thread(name = "soramaru-photo-decode") {
                    try {
                        val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, info, _ ->
                            val (width, height) = info.size.width to info.size.height
                            check(!info.isAnimated)
                            check(width in 1..16384 && height in 1..16384 && width.toLong() * height <= 64_000_000)
                            val scale = minOf(1.0, 2048.0 / max(width, height))
                            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                            decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
                            decoder.setTargetSize(max(1, (width * scale).roundToInt()), max(1, (height * scale).roundToInt()))
                        }
                        val encoded = try {
                            ByteArrayOutputStream().use { output ->
                                check(bitmap.compress(Bitmap.CompressFormat.JPEG, 96, output))
                                output.toByteArray()
                            }
                        } finally {
                            bitmap.recycle()
                        }
                        runOnUiThread { result.success(encoded) }
                    } catch (_: Exception) {
                        runOnUiThread { result.error("photo_decode", "HEIF conversion failed", null) }
                    }
                }
            }
    }
}
