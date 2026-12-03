import 'dart:io';
import 'dart:ui' as ui;

import 'package:bootstrap/audio/playback.dart';
import 'package:bootstrap/audio/screens.dart';
import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/navigation/destinations.dart';
import 'package:bootstrap/navigation/navigation_app.dart';
import 'package:bootstrap/navigation/session.dart';
import 'package:drift/native.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'membership_test.dart' show Fixture, Vault;
import 'support.dart';

const contentId = '09000000-0000-4000-8000-000000000006';
const trackId = '09000000-0000-4000-8000-000000000011';
const item = <String, Object?>{
  'id': contentId,
  'title': '空色の音声',
  'description': '音声の確認',
  'kind': 'voice',
  'publishedAt': 1795840000000,
  'durationMs': 65100,
};

class AudioFixture extends Fixture {
  @override
  Future<Json> api(
    String path, {
    String method = 'GET',
    String? idToken,
    String? appSession,
    Json? body,
    Map<String, String> headers = const {},
  }) async {
    final resource = Uri.parse(path).path;
    if (resource == '/v1/content/voice') {
      return {
        'items': [item],
      };
    }
    if (resource == '/v1/content/radio') return {'items': <Json>[]};
    if (resource == '/v1/audio/content/$contentId') {
      return {
        ...item,
        'tracks': [
          {'id': trackId, 'title': '音声トラック', 'durationMs': 65100, 'version': 1},
        ],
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

class PlaybackFixture extends ChangeNotifier implements AudioPlayback {
  @override
  AudioTitle? title;
  @override
  AudioTrack? track;
  @override
  bool playing = false;
  @override
  final ValueNotifier<AudioProgress> progress = ValueNotifier((
    position: const Duration(seconds: 15),
    buffered: const Duration(seconds: 32),
  ));
  @override
  Duration get position => progress.value.position;
  @override
  Duration get buffered => progress.value.buffered;
  @override
  Duration get duration => Duration(milliseconds: track?.durationMs ?? 0);
  @override
  PlaybackPhase get phase =>
      playing ? PlaybackPhase.playing : PlaybackPhase.paused;
  @override
  String? get failure => null;
  @override
  RepeatAudio repeat = RepeatAudio.off;
  @override
  bool shuffle = false;
  @override
  double speed = 1;
  @override
  Future<void> open(AudioTitle item, int selected) async {
    title = item;
    track = item.tracks[selected];
    playing = true;
    notifyListeners();
  }

  @override
  Future<void> pause() async {
    playing = false;
    notifyListeners();
  }

  @override
  Future<void> resume() async {
    playing = true;
    notifyListeners();
  }

  @override
  Future<void> seek(Duration target) async {
    progress.value = (position: target, buffered: buffered);
    notifyListeners();
  }

  @override
  Future<void> skip(int offset) async {}
  @override
  Future<void> select(int index) => open(title!, index);
  @override
  Future<void> changeSpeed(double value) async {
    speed = value;
    notifyListeners();
  }

  @override
  void changeRepeat() {
    repeat = RepeatAudio.values[(repeat.index + 1) % RepeatAudio.values.length];
    notifyListeners();
  }

  @override
  void changeShuffle() {
    shuffle = !shuffle;
    notifyListeners();
  }

  @override
  Future<void> close({bool keepPosition = true}) async {
    title = null;
    track = null;
    playing = false;
    notifyListeners();
  }

  @override
  void dispose() {
    progress.dispose();
    super.dispose();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> _save(WidgetTester tester, String name) async {
  if (!const bool.fromEnvironment('CAPTURE_DEV09')) return;
  final view = tester.renderObject<RenderRepaintBoundary>(find.byKey(frameKey));
  await tester.runAsync(() async {
    final image = await view.toImage(pixelRatio: 1.5);
    try {
      final png = await image.toByteData(format: ui.ImageByteFormat.png);
      final path = Directory('../../.local/dev-09-preview');
      await path.create(recursive: true);
      await File('${path.path}/$name.png')
          .writeAsBytes(png!.buffer.asUint8List());
    } finally {
      image.dispose();
    }
  });
}

void main() {
  testWidgets('audio progress and drag leave the player controls intact', (
    tester,
  ) async {
    final playback = PlaybackFixture();
    await playback.open((
      id: contentId,
      title: '合成音声',
      coverId: null,
      tracks: [(id: trackId, title: '合成トラック', durationMs: 65000, version: 1)],
    ), 0);
    await tester.pumpWidget(
      MaterialApp(home: AudioPlayerPage.offline(playback, contentId)),
    );
    await tester.pumpAndSettle();
    try {
      final playerList = tester.widget<ListView>(find.byType(ListView));
      final pause = find.byWidgetPredicate(
        (widget) => widget is IconButton && widget.tooltip == '一時停止',
      );
      final pauseButton = tester.widget<IconButton>(pause);
      final slider = find.byType(Slider);
      for (var i = 1; i <= 10; i++) {
        playback.progress.value = (
          position: Duration(milliseconds: 15000 + i * 500),
          buffered: const Duration(seconds: 40),
        );
        await tester.pump();
        expect(tester.widget<Slider>(slider).value, 15000 + i * 500);
        expect(
          tester.widget<ListView>(find.byType(ListView)),
          same(playerList),
        );
        expect(tester.widget<IconButton>(pause), same(pauseButton));
      }
      expect(tester.widget<Slider>(slider).secondaryTrackValue, 40000);
      tester.widget<Slider>(slider).onChanged!(24000);
      await tester.pump();
      expect(tester.widget<Slider>(slider).value, 24000);
      expect(tester.widget<ListView>(find.byType(ListView)), same(playerList));

      tester.widget<Slider>(slider).onChangeEnd!(24000);
      await tester.pump();
      expect(playback.position, const Duration(seconds: 24));
      await playback.pause();
      await tester.pump();
      expect(find.byTooltip('再生'), findsOneWidget);
    } finally {
      await tester.pumpWidget(const SizedBox.shrink());
      playback.dispose();
    }
  });

  setUpAll(loadPreviewFont);
  for (final width in [320.0, 390.0, 430.0, 768.0]) {
    for (final scale in [1.0, 1.3, 2.0]) {
      testWidgets(
        'real VOICE catalog and detail fit ${width.toInt()} at $scale',
        (tester) async {
          configureView(tester, Size(width, 840), scale: scale);
          final account = MembershipController(AudioFixture(), Vault());
          final drafts = DraftRepository(
            DraftDatabase(NativeDatabase.memory()),
            Keys(),
          );
          final playback = PlaybackFixture();
          final container = ProviderContainer(
            overrides: [
              membershipProvider.overrideWithValue(account),
              audioPlaybackProvider.overrideWithValue(playback),
              draftRepositoryProvider.overrideWithValue(drafts),
              demoSessionProvider.overrideWith(() => EmulatorIdentity(account)),
            ],
          );
          await tester.runAsync(
            () => account.signIn('fixture@example.invalid', 'synthetic-value'),
          );
          await tester.pumpWidget(
            RepaintBoundary(
              key: frameKey,
              child: UncontrolledProviderScope(
                container: container,
                child: const NavigationApp(fontFamily: previewFont),
              ),
            ),
          );
          await tester.pumpAndSettle();
          final navigation = container.read(navigationProvider);
          navigation.router.go(Screen.voice.pattern);
          await tester.pumpAndSettle();
          final voice = find.text('空色の音声');
          expect(voice, findsOneWidget);
          expect(find.text('RADIO'), findsOneWidget);
          expect(tester.takeException(), isNull);
          if (width == 390 && scale == 1) await _save(tester, 'voice-list');
          await tester.ensureVisible(voice);
          await tester.tap(voice);
          await tester.pumpAndSettle();
          expect(find.text('空色の音声'), findsOneWidget);
          final button = find.text('再生する');
          await tester.scrollUntilVisible(button, 160);
          await tester.pumpAndSettle();
          expect(button, findsOneWidget);
          expect(tester.takeException(), isNull);
          if (width == 390 && scale == 1) await _save(tester, 'voice-detail');
          await tester.tap(button);
          await tester.pumpAndSettle();
          expect(find.text('音声プレーヤー'), findsOneWidget);
          expect(find.byType(Slider), findsOneWidget);
          expect(tester.takeException(), isNull);
          if (width == 390 && scale == 1) await _save(tester, 'full-player');
          await tester.tap(find.byTooltip('閉じる'));
          await tester.pumpAndSettle();
          expect(find.byTooltip('ミニプレーヤーを閉じる'), findsOneWidget);
          expect(tester.takeException(), isNull);
          if (width == 390 && scale == 1) await _save(tester, 'mini-player');
          await tester.pumpWidget(const SizedBox());
          playback.dispose();
          container.dispose();
          account.dispose();
          await tester.runAsync(drafts.close);
        },
      );
    }
  }
}
