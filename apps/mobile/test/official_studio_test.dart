import 'dart:io';
import 'dart:ui' as ui;

import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/studio/screens.dart';
import 'package:bootstrap/studio/vault.dart';
import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:bootstrap/ui/design.dart';

import 'membership_test.dart' show Fixture, Vault;
import 'support.dart';

const owner = '11000000-0000-4000-8000-000000000001';
const other = '11000000-0000-4000-8000-000000000002';
const id = '11000000-0000-4000-8000-000000000003';
const identity = '11000000-0000-4000-8000-000000000004';

class Publisher extends Fixture {
  Publisher({required this.authorized}) {
    profile = {...profile, 'id': owner};
  }
  final bool authorized;

  @override
  Json get context => {
    ...super.context,
    'role': authorized ? 'artist' : 'member',
  };

  @override
  Future<Json> api(
    String path, {
    String method = 'GET',
    String? idToken,
    String? appSession,
    Json? body,
    Map<String, String> headers = const {},
  }) {
    if (path == '/v1/official/access') {
      return Future.value({
        'capabilities': [
          if (authorized)
            for (final kind in ['word', 'radio', 'download'])
              {'id': identity, 'kind': kind, 'name': '合成公式'},
        ],
        'storage': {'used': 0, 'limit': 3000000000},
      });
    }
    if (path == '/v1/official/publications') return Future.value({'items': []});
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
  if (!const bool.fromEnvironment('CAPTURE_DEV11')) return;
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(frameKey),
  );
  await tester.runAsync(() async {
    final image = await boundary.toImage(pixelRatio: 1.5);
    try {
      final data = await image.toByteData(format: ui.ImageByteFormat.png);
      final output = Directory('../../.local/dev-11-preview');
      await output.create(recursive: true);
      await File('${output.path}/$name.png')
          .writeAsBytes(data!.buffer.asUint8List());
    } finally {
      image.dispose();
    }
  });
}

void main() {
  const captureFont = 'Studio capture Japanese';
  final fontFile = const bool.fromEnvironment('CAPTURE_DEV11')
      ? Platform.environment['SORAMARU_PREVIEW_JP_FONT']
      : null;
  setUpAll(() async {
    await loadPreviewFont();
    if (fontFile != null) {
      final loader = FontLoader(captureFont)
        ..addFont(File(fontFile).readAsBytes().then(ByteData.sublistView));
      await loader.load();
    }
  });

  test('JST publication day crosses UTC 15:00 and is independent of device time zone', () {
    final midnight = utcFromJst(2026, 11, 30, 0, 0);
    expect(
      DateTime.fromMillisecondsSinceEpoch(midnight, isUtc: true),
      DateTime.utc(2026, 11, 29, 15),
    );
    expect(jstDay(midnight - 1), '2026-11-29');
    expect(jstDay(midnight), '2026-11-30');
  });

  test('encrypted studio media and metadata are account-scoped and Drift v6 survives upgrade', () async {
    final temp = await Directory.systemTemp.createTemp('soramaru-studio-');
    final repo = DraftRepository(
      DraftDatabase(
        NativeDatabase.memory(
          setup: (db) {
            db.execute('PRAGMA user_version = 6');
            db.execute(DraftDatabase.createOfflineAudio);
            db.execute("INSERT INTO offline_audio VALUES ('fixture',x'01')");
          },
        ),
      ),
      Keys(),
    );
    try {
      final vault = StudioVault(repo, root: () async => temp);
      final source = File('${temp.path}/backing-tone.bin');
      final data = List<int>.generate(138_000, (index) => index % 251);
      await source.writeAsBytes(data);
      final asset = await vault.seal(owner, id, source);
      await vault.save(owner, id, {
        'id': id,
        'title': '合成の下書き',
        'assets': [asset],
      });
      expect((await vault.list(owner)).single['title'], '合成の下書き');
      expect(await vault.list(other), isEmpty);
      expect(
        await vault
            .read(owner, id, data.length)
            .expand((item) => item)
            .toList(),
        data,
      );
      final encrypted = File('${temp.path}/$owner/$id.enc');
      final contents = await encrypted.readAsBytes();
      expect(contents.length, greaterThan(data.length));
      contents[27] ^= 1;
      await encrypted.writeAsBytes(contents);
      await expectLater(
        vault.read(owner, id, data.length).toList(),
        throwsA(anything),
      );
      await vault.purge(owner);
      expect(await encrypted.exists(), isFalse);
      expect(await vault.list(owner), isEmpty);
      final before = await repo.database
          .customSelect('SELECT account FROM offline_audio')
          .getSingle();
      expect(before.read<String>('account'), 'fixture');
    } finally {
      await repo.close();
      await temp.delete(recursive: true);
    }
  });

  testWidgets(
    'rerecording preserves the existing encrypted track until the new recording is accepted',
    (tester) async {
      configureView(tester, const Size(430, 1500));
      final setup = (await tester.runAsync(() async {
        final member = MembershipController(
          Publisher(authorized: true),
          Vault(),
        );
        final repo = DraftRepository(
          DraftDatabase(NativeDatabase.memory()),
          Keys(),
        );
        final temp = await Directory.systemTemp.createTemp(
          'soramaru-rerecord-',
        );
        final vault = StudioVault(repo, root: () async => temp);
        await member.signIn('official-fixture@example.invalid', 'test-only');
        final source = await File('${temp.path}/previous.bin')
            .writeAsBytes([7, 8, 9]);
        final original = await vault.seal(owner, id, source);
        return (member, repo, temp, vault, original);
      }))!;
      final (member, repo, temp, vault, original) = setup;
      final operations = <String>[];
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(studioChannel, (call) async {
            operations.add(call.method);
            if (call.method != 'stop') return null;
            final source = File('${temp.path}/native-recording.bin')
              ..writeAsBytesSync([1, 2, 3, 4]);
            return {'path': source.path, 'durationMs': 3100};
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(studioChannel, null);
      });
      Future<void> tap(Finder target, bool Function() ready) async {
        await tester.ensureVisible(target);
        await tester.runAsync(() => tester.tap(target));
        for (var frame = 0; frame < 250; frame++) {
          await tester.pump(const Duration(milliseconds: 32));
          if (ready()) return;
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 20)),
          );
        }
        fail('Expected studio state after tapping $target');
      }

      bool shown(String label) => find.text(label).evaluate().isNotEmpty;
      bool enabled(String label) => find
          .ancestor(
            of: find.text(label),
            matching: find.byWidgetPredicate(
              (widget) =>
                  widget is ButtonStyleButton && widget.onPressed != null,
            ),
          )
          .evaluate()
          .isNotEmpty;

      try {
        await tester.pumpWidget(
          MaterialApp(
            home: StudioEditor(member, vault, null, {
              'id': id,
              'kind': 'word',
              'identityId': identity,
              'assets': [
                {
                  ...original,
                  'purpose': 'audio',
                  'title': '以前の音声',
                  'durationMs': 1000,
                },
              ],
            }, mayDownload: true),
          ),
        );
        for (final (index, keep) in [false, true].indexed) {
          await tap(
            find.byType(PopupMenuButton<String>).first,
            () => shown('録り直す'),
          );
          await tester.pumpAndSettle();
          await tap(find.text('録り直す'), () => shown('録音中') && enabled('録音を終了'));
          expect(
            operations.where((operation) => operation == 'start').length,
            index + 1,
          );
          expect(find.text('録音中'), findsOneWidget);
          await tap(find.text('録音を終了'), () => enabled('この音声を使用する'));
          expect(find.text('以前の音声'), findsOneWidget);
          final before = await tester.runAsync(
            () => vault.read(owner, id, 3).expand((chunk) => chunk).toList(),
          );
          expect(before, [7, 8, 9]);
          await tap(
            find.text(keep ? 'この音声を使用する' : 'この録音を取り消す'),
            () => enabled('録音する'),
          );
        }
        final updated = await tester.runAsync(
          () async => (await vault.list(owner)).single,
        );
        final assets = updated!['assets'] as List;
        expect(assets.single['title'], '以前の音声');
        expect(assets.single['durationMs'], 3100);
        final originalRemains = await tester.runAsync(
          () => File('${temp.path}/$owner/$id.enc').exists(),
        );
        expect(originalRemains, isFalse);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.runAsync(() async {
          await repo.close();
          await temp.delete(recursive: true);
        });
        member.dispose();
      }
    },
  );

  for (final width in [320.0, 390.0, 430.0, 768.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets('publisher layout ${width.toInt()} at $scale', (
        tester,
      ) async {
        configureView(tester, Size(width, 840), scale: scale);
        final backend = Publisher(authorized: true);
        final account = MembershipController(backend, Vault());
        final repo = DraftRepository(
          DraftDatabase(NativeDatabase.memory()),
          Keys(),
        );
        final studio = StudioVault(repo);
        await tester.runAsync(
          () => account.signIn('official-fixture@example.invalid', 'test-only'),
        );
        await tester.pumpWidget(
          RepaintBoundary(
            key: frameKey,
            child: MaterialApp(
              debugShowCheckedModeBanner: false,
              theme: soramaruTheme(
                fontFamily: fontFile == null ? previewFont : captureFont,
              ),
              home: Scaffold(
                appBar: AppBar(title: const Text('公式投稿・収録')),
                body: OfficialStudio(account, studio, null, history: false),
              ),
            ),
          ),
        );
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 20)),
        );
        await tester.pumpAndSettle();
        expect(find.text('今日のヒトコトを作成'), findsOneWidget);
        if (width == 390 && scale == 1) {
          await capture(tester, 'official-studio');
        }
        await tester.tap(find.text('今日のヒトコトを作成'));
        await tester.pumpAndSettle();
        expect(find.widgetWithText(FilledButton, '録音する'), findsOneWidget);
        expect(tester.takeException(), isNull);
        if (width == 390 && scale == 1) {
          await capture(tester, 'daily-word-editor');
        }
        await tester.pumpWidget(const SizedBox());
        await tester.runAsync(repo.close);
        account.dispose();
      });
    }
  }

  testWidgets(
    'ordinary member with no capability never sees the studio editor',
    (tester) async {
      final account = MembershipController(
        Publisher(authorized: false),
        Vault(),
      );
      final repo = DraftRepository(
        DraftDatabase(NativeDatabase.memory()),
        Keys(),
      );
      await tester.runAsync(
        () => account.signIn('member-fixture@example.invalid', 'test-only'),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: OfficialStudio(
              account,
              StudioVault(repo),
              null,
              history: false,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('公式投稿の権限がありません。'), findsOneWidget);
      expect(find.text('録音する'), findsNothing);
      account.dispose();
      await tester.runAsync(repo.close);
    },
  );
}
