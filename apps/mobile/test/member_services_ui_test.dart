import 'dart:io';
import 'dart:ui' as ui;

import 'package:bootstrap/member_services/inbox.dart';
import 'package:bootstrap/member_services/push.dart';
import 'package:bootstrap/member_services/settings.dart';
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/ui/design.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'membership_test.dart' show Fixture, Vault;
import 'support.dart';

class ServicesFixture extends Fixture {
  @override
  Future<Json> api(
    String path, {
    String method = 'GET',
    String? idToken,
    String? appSession,
    Json? body,
    Map<String, String> headers = const {},
  }) async {
    if (path == '/v1/me/notification-preferences') {
      return {
        'version': 1,
        'enabled': true,
        'muted': ['reaction.added'],
      };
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

const _font = 'DEV13 preview Japanese';

Future<void> _capture(WidgetTester tester, String label) async {
  if (!const bool.fromEnvironment('CAPTURE_DEV13')) return;
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(frameKey),
  );
  await tester.runAsync(() async {
    final rendering = await boundary.toImage(pixelRatio: 1.5);
    try {
      final bytes = (await rendering.toByteData(
        format: ui.ImageByteFormat.png,
      ))!.buffer.asUint8List();
      final dir = await Directory('../../.local/dev-13-preview')
          .create(recursive: true);
      await File('${dir.path}/$label.png').writeAsBytes(bytes);
    } finally {
      rendering.dispose();
    }
  });
}

void main() {
  setUpAll(() async {
    await loadPreviewFont();
    final path = const bool.fromEnvironment('CAPTURE_DEV13')
        ? Platform.environment['SORAMARU_PREVIEW_JP_FONT']
        : null;
    if (path != null) {
      final loader = FontLoader(_font)
        ..addFont(File(path).readAsBytes().then(ByteData.sublistView));
      await loader.load();
    }
  });

  test('push and inbox navigation accept only known UUID targets', () {
    const id = '810b4c16-bf20-4339-9ca9-01d5e35ea21a';
    expect(
      pushNotificationId({
        'notificationId': id,
        'url': 'https://example.invalid',
      }),
      id,
    );
    expect(
      pushNotificationId({'notificationId': 'https://example.invalid'}),
      isNull,
    );
    expect(
      notificationDestination({'targetKind': 'external', 'targetId': id}),
      isNull,
    );
    expect(
      notificationDestination({'targetKind': 'card', 'targetId': id})?.id,
      id,
    );
    expect(
      notificationDestination({
        'targetKind': 'comment',
        'targetId': id,
        'postId': 'bad',
      }),
      isNull,
    );
  });

  for (final width in [320.0, 390.0, 430.0, 768.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets(
        'notification settings, support and deletion fit $width at $scale',
        (tester) async {
          configureView(tester, Size(width, 840), scale: scale);
          final fixture = MembershipController(ServicesFixture(), Vault());
          await tester.runAsync(() async {
            await fixture.signIn(
              'screen@example.invalid',
              'synthetic-password',
            );
          });
          Widget page(Widget child) => RepaintBoundary(
            key: frameKey,
            child: MaterialApp(
              theme: soramaruTheme(
                fontFamily: const bool.fromEnvironment('CAPTURE_DEV13')
                    ? _font
                    : null,
              ),
              home: Scaffold(body: SafeArea(child: child)),
            ),
          );
          try {
            await tester.pumpWidget(page(NotificationSettings(fixture)));
            await tester.pumpAndSettle();
            expect(find.text('プッシュ通知'), findsOneWidget);
            expect(tester.takeException(), isNull);
            if (width == 390 && scale == 1) {
              await _capture(tester, 'notification-settings');
            }
            await tester.pumpWidget(page(SupportForm(fixture)));
            await tester.pumpAndSettle();
            expect(find.text('お問い合わせ内容'), findsOneWidget);
            expect(tester.takeException(), isNull);
            if (width == 390 && scale == 1) await _capture(tester, 'support');
            await tester.pumpWidget(page(DeleteAccount(fixture)));
            await tester.pumpAndSettle();
            final confirmation = find.text('本人確認して続ける');
            await tester.scrollUntilVisible(
              confirmation,
              140,
              scrollable: find.byType(Scrollable).first,
            );
            await tester.pumpAndSettle();
            expect(confirmation, findsOneWidget);
            final button = find.ancestor(
              of: confirmation,
              matching: find.byType(FilledButton),
            );
            expect(
              tester
                  .getRect(button)
                  .overlaps(tester.getRect(find.byType(SafeArea))),
              isTrue,
            );
            expect(tester.takeException(), isNull);
            if (width == 390 && scale == 1) {
              await _capture(tester, 'account-deletion');
            }
          } finally {
            await tester.pumpWidget(const SizedBox.shrink());
            fixture.dispose();
          }
        },
      );
    }
  }
}
