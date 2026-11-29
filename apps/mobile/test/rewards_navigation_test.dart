import 'dart:io';
import 'dart:ui' as ui;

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

import 'membership_test.dart' show Fixture, Vault;
import 'support.dart';

const badgeId = 'cccccccc-aaaa-4000-8000-000000000001';
const cardId = 'cccccccc-aaaa-4000-8000-000000000002';

class RewardFixture extends Fixture {
  final badge = <String, Object?>{
    'id': badgeId,
    'label': '合成の星',
    'description': '合成の説明',
    'rule': 'welcome',
    'icon': 'star',
    'awardedAt': 1,
    'wearable': 1,
    'applied': 0,
  };
  final card = <String, Object?>{
    'id': cardId,
    'title': '合成のカード',
    'kind': 'welcome',
    'icon': 'flower',
    'day': '2026-11-30',
    'body': 'いつもありがとうございます。',
    'readAt': 1,
  };

  @override
  Future<Json> api(
    String path, {
    String method = 'GET',
    String? idToken,
    String? appSession,
    Json? body,
    Map<String, String> headers = const {},
  }) async {
    switch (path) {
      case '/v1/me/card':
        return {
          'nickname': '合成会員',
          'memberNumber': 'SM-0000000000',
          'joinedDay': '2026-11-30',
          'elapsedDays': 0,
          'status': 'active',
        };
      case '/v1/me/rewards/sync':
        return {};
      case '/v1/me/badges':
        return {
          'items': [badge],
        };
      case '/v1/me/badges/$badgeId':
        return badge;
      case '/v1/me/badges/applied':
        badge['applied'] = body?['badgeId'] == null ? 0 : 1;
        return {};
      case '/v1/me/message-cards':
        return {
          'items': [card],
        };
      case '/v1/me/message-cards/birthday-opt-in':
        return {'enabled': false, 'available': true};
      case '/v1/me/message-cards/$cardId':
        return card;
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
  if (!const bool.fromEnvironment('CAPTURE_DEV12')) return;
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(frameKey),
  );
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 1.5);
    try {
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      final output = Directory('../../.local/dev-12-preview');
      await output.create(recursive: true);
      await File('${output.path}/$name.png')
          .writeAsBytes(bytes!.buffer.asUint8List());
    } finally {
      image.dispose();
    }
  });
}

void main() {
  const permissionFont = 'DEV12 preview Japanese';
  final file = const bool.fromEnvironment('CAPTURE_DEV12')
      ? Platform.environment['SORAMARU_PREVIEW_JP_FONT']
      : null;
  setUpAll(() async {
    await loadPreviewFont();
    if (file != null) {
      final loader = FontLoader(permissionFont)
        ..addFont(File(file).readAsBytes().then(ByteData.sublistView));
      await loader.load();
    }
  });
  for (final width in [320.0, 390.0, 430.0, 768.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets(
        'member card, badges and private card detail fit $width at $scale',
        (tester) async {
          configureView(tester, Size(width, 840), scale: scale);
          final member = MembershipController(RewardFixture(), Vault());
          final drafts = DraftRepository(
            DraftDatabase(NativeDatabase.memory()),
            Keys(),
          );
          final container = ProviderContainer(
            overrides: [
              membershipProvider.overrideWithValue(member),
              draftRepositoryProvider.overrideWithValue(drafts),
              demoSessionProvider.overrideWith(() => EmulatorIdentity(member)),
            ],
          );
          await tester.runAsync(
            () => member.signIn('fixture@example.invalid', 'test-only'),
          );
          await tester.pumpWidget(
            RepaintBoundary(
              key: frameKey,
              child: UncontrolledProviderScope(
                container: container,
                child: NavigationApp(
                  fontFamily: file == null ? previewFont : permissionFont,
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          final nav = container.read(navigationProvider);
          final representative = width == 390 && scale == 1;
          nav.router.go(Screen.membership.pattern);
          await tester.pumpAndSettle();
          expect(find.textContaining('SM-0000000000'), findsOneWidget);
          expect(find.text('入会から 0日'), findsOneWidget);
          if (representative) await capture(tester, 'membership-card');
          nav.router.go(Screen.badges.pattern);
          await tester.pumpAndSettle();
          expect(find.text('合成の星'), findsOneWidget);
          if (representative) await capture(tester, 'badge-catalog');
          await tester.tap(find.text('合成の星'));
          await tester.pumpAndSettle();
          expect(find.text('バッジを装着する'), findsOneWidget);
          if (representative) {
            await tester.tap(find.text('バッジを装着する'));
            await tester.pumpAndSettle();
            expect(find.text('バッジを外す'), findsOneWidget);
          }
          expect(
            nav.receiveExternal('soramaru-dev://open/card/$cardId'),
            isTrue,
          );
          await tester.pumpAndSettle();
          expect(find.text('いつもありがとうございます。'), findsOneWidget);
          expect(tester.takeException(), isNull);
          if (representative) await capture(tester, 'message-card');
          await tester.pumpWidget(const SizedBox());
          container.dispose();
          member.dispose();
          await tester.runAsync(drafts.close);
        },
      );
    }
  }
}
