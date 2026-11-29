import 'dart:io';
import 'dart:ui' as ui;

import 'package:bootstrap/audio/downloads.dart';
import 'package:bootstrap/audio/offline_storage.dart';
import 'package:bootstrap/audio/playback.dart';
import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/navigation/destinations.dart';
import 'package:bootstrap/navigation/navigation_app.dart';
import 'package:bootstrap/navigation/session.dart';
import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'audio_catalog_test.dart' show PlaybackFixture;
import 'membership_test.dart' show Fixture, Vault;
import 'offline_audio_test.dart' show TestKeys;
import 'support.dart';

class PlaylistFixture extends Fixture {
  @override
  Future<Json> api(
    String path, {
    String method = 'GET',
    String? idToken,
    String? appSession,
    Json? body,
    Map<String, String> headers = const {},
  }) {
    if (path == '/v1/playlists') {
      return Future.value({
        'items': [
          {
            'id': '11111111-1111-1111-8111-111111111111',
            'title': '朝の音声',
            'updatedAt': 1795910000000,
          },
        ],
      });
    }
    return super.api(
      path,
      method: method,
      idToken: idToken,
      appSession: appSession,
      body: body,
      headers: headers,
    );
  }
}

Future<void> capture(WidgetTester tester, String name) async {
  if (!const bool.fromEnvironment('CAPTURE_DEV10')) return;
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(frameKey),
  );
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 1.5);
    try {
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      final output = Directory('../../.local/dev-10-preview');
      await output.create(recursive: true);
      await File('${output.path}/$name.png')
          .writeAsBytes(data!.buffer.asUint8List());
    } finally {
      image.dispose();
    }
  });
}

void main() {
  const captureFont = 'Soramaru DEV-10 capture JP';
  final fontPath = const bool.fromEnvironment('CAPTURE_DEV10')
      ? Platform.environment['SORAMARU_PREVIEW_JP_FONT']
      : null;
  setUpAll(() async {
    await loadPreviewFont();
    if (fontPath != null) {
      final font = FontLoader(captureFont)
        ..addFont(File(fontPath).readAsBytes().then(ByteData.sublistView));
      await font.load();
    }
  });
  for (final width in [320.0, 390.0, 430.0, 768.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets('C06 and C07 fit ${width.toInt()} at $scale', (tester) async {
        configureView(tester, Size(width, 840), scale: scale);
        final account = MembershipController(PlaylistFixture(), Vault());
        final drafts = DraftRepository(
          DraftDatabase(NativeDatabase.memory()),
          Keys(),
        );
        final player = PlaybackFixture();
        final downloads = Downloads(
          account,
          OfflineStorage(
            drafts.database,
            TestKeys(),
            () async => Directory.systemTemp,
          ),
          device: () async => (wifi: true, bytes: 5 << 30),
        );
        final container = ProviderContainer(
          overrides: [
            membershipProvider.overrideWithValue(account),
            audioPlaybackProvider.overrideWithValue(player),
            downloadsProvider.overrideWithValue(downloads),
            draftRepositoryProvider.overrideWithValue(drafts),
            demoSessionProvider.overrideWith(() => EmulatorIdentity(account)),
          ],
        );
        await tester.runAsync(
          () => account.signIn('fixture@example.invalid', 'test-only'),
        );
        await tester.pumpWidget(
          RepaintBoundary(
            key: frameKey,
            child: UncontrolledProviderScope(
              container: container,
              child: NavigationApp(
                fontFamily: fontPath == null ? previewFont : captureFont,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        final nav = container.read(navigationProvider);
        nav.router.go(Screen.playlist.pattern);
        await tester.pumpAndSettle();
        expect(find.text('朝の音声'), findsOneWidget);
        expect(tester.takeException(), isNull);
        if (width == 390 && scale == 1) await capture(tester, 'playlists');
        nav.router.go(Screen.downloads.pattern);
        await tester.pumpAndSettle();
        expect(find.text('Wi-Fi接続時のみダウンロード'), findsOneWidget);
        expect(tester.takeException(), isNull);
        if (width == 390 && scale == 1) await capture(tester, 'downloads');
        await tester.pumpWidget(const SizedBox());
        container.dispose();
        player.dispose();
        downloads.dispose();
        account.dispose();
        await tester.runAsync(drafts.close);
      });
    }
  }
}
