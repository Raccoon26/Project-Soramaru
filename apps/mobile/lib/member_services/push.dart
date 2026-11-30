import 'dart:async';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart' as fcm;
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../community/discovery.dart' show discoveryId;
import '../membership/controller.dart';
import '../membership/gateway.dart';

final pushClientProvider = Provider<MobilePush?>((ref) => null);
const pushPlatform = MethodChannel('dev.soramaru/push');
final _uuid = RegExp(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');

String? pushNotificationId(Map<String, Object?> data) {
  final value = data['notificationId'];
  return value is String && _uuid.hasMatch(value) ? value : null;
}

class MobilePush {
  MobilePush._(this._messaging);
  final fcm.FirebaseMessaging _messaging;
  final _storage = const FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  static const _installationKey = 'notifications-installation-v1';
  StreamSubscription<fcm.RemoteMessage>? _opened, _foreground;
  StreamSubscription<String>? _refreshed;
  String? _installation;

  // The app supplies this dependency only after an approved project is configured.
  // The local preview and authentication emulator use no provider SDK credentials.
  static Future<MobilePush> provision(FirebaseOptions options) async {
    if ((!Platform.isAndroid && !Platform.isIOS) ||
        options.projectId.startsWith('demo-')) {
      throw StateError('Push provider configuration required');
    }
    await Firebase.initializeApp(options: options);
    await pushPlatform.invokeMethod<void>('channels');
    final messaging = fcm.FirebaseMessaging.instance;
    await messaging.setAutoInitEnabled(false);
    await messaging.setForegroundNotificationPresentationOptions();
    return MobilePush._(messaging);
  }

  Future<void> attach(
    MembershipController member, {
    required Future<void> Function(String) open,
    required Future<void> Function() refresh,
  }) async {
    await detach();
    _opened = fcm.FirebaseMessaging.onMessageOpenedApp.listen((message) {
      final id = pushNotificationId(message.data);
      if (id != null) unawaited(open(id));
    });
    _foreground = fcm.FirebaseMessaging.onMessage.listen((message) {
      if (pushNotificationId(message.data) != null) unawaited(refresh());
    });
    // The configured HTTP v1 sender targets an FCM registration token.
    // ignore: deprecated_member_use
    _refreshed = _messaging.onTokenRefresh.listen((token) {
      unawaited(synchronize(member, token: token));
    }, onError: (Object _) {});
    final message = await _messaging.getInitialMessage();
    final id = message == null ? null : pushNotificationId(message.data);
    if (id != null) await open(id);
  }

  Future<void> detach() async {
    await _opened?.cancel();
    await _foreground?.cancel();
    await _refreshed?.cancel();
    _opened = null;
    _foreground = null;
    _refreshed = null;
  }

  Future<void> synchronize(
    MembershipController member, {
    String? token,
    bool request = false,
  }) async {
    final owner = member.memberId;
    if (owner == null || member.phase != MemberPhase.active) return;
    try {
      final prefs = await member.community('/v1/me/notification-preferences');
      if (member.memberId != owner) return;
      final settings = request && prefs['enabled'] == true
          ? await _messaging.requestPermission()
          : await _messaging.getNotificationSettings();
      final status = settings.authorizationStatus;
      final allowed =
          status == fcm.AuthorizationStatus.authorized ||
          status == fcm.AuthorizationStatus.provisional;
      _installation ??= await _storage.read(key: _installationKey);
      if (!allowed || prefs['enabled'] != true) {
        final installation = _installation;
        if (installation != null && member.memberId == owner) {
          await member.community(
            '/v1/push-installations/$installation',
            method: 'DELETE',
          );
        }
        return;
      }
      if (Platform.isIOS && await _messaging.getAPNSToken() == null) return;
      // ignore: deprecated_member_use
      final value = token ?? await _messaging.getToken();
      if (value == null || member.memberId != owner) return;
      final installation = _installation ??= discoveryId();
      await _storage.write(key: _installationKey, value: installation);
      if (member.memberId != owner) return;
      await member.community(
        '/v1/push-installations/$installation',
        method: 'PUT',
        body: {
          'platform': Platform.isIOS ? 'ios' : 'android',
          'permission': status.name,
          'token': value,
        },
      );
    } on MembershipFailure {
      // In-app notifications work independently of the operating system.
    } on FirebaseException {
      // Permission and provider failures leave the app usable.
    } on PlatformException {
      // A parent process may have disabled OS settings or protected storage.
    }
  }
}
