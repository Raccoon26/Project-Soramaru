import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../audio/playback.dart';
import '../audio/downloads.dart';
import '../audio/offline_storage.dart';
import '../audio/download_screens.dart';
import '../ui/design.dart';
import '../studio/vault.dart';
import '../community/drafts.dart';
import '../navigation/navigation_app.dart';
import '../navigation/session.dart';
import 'controller.dart';
import 'gateway.dart';

class MembershipPreview extends StatefulWidget {
  const MembershipPreview({super.key});
  @override
  State<MembershipPreview> createState() => _MembershipPreviewState();
}

class _MembershipPreviewState extends State<MembershipPreview>
    with WidgetsBindingObserver {
  MembershipController? _controller;
  DraftRepository? _drafts;
  AudioPlayback? _audio;
  Downloads? _downloads;
  StudioVault? _studio;

  @override
  void initState() {
    super.initState();
    if (!kDebugMode) return;
    const setting = String.fromEnvironment('DEV_MEMBERSHIP_HOST');
    final defaultHost = defaultTargetPlatform == TargetPlatform.android
        ? '10.0.2.2'
        : '127.0.0.1';
    try {
      final drafts = DraftRepository.local();
      _drafts = drafts;
      final studio = StudioVault(drafts);
      _studio = studio;
      final value = MembershipController(
        LoopbackMembership(setting.isEmpty ? defaultHost : setting),
        OSVault(),
        purgeDrafts: (owner) async {
          await studio.purge(owner);
          await drafts.purge(owner);
        },
        purgeDownloads: (owner) async => _downloads?.purge(owner),
        hasDrafts: (owner) async =>
            (await drafts.list(owner)).isNotEmpty ||
            (await studio.list(owner)).isNotEmpty,
      );
      _controller = value;
      if (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS) {
        final downloads = Downloads(
          value,
          OfflineStorage.local(drafts.database),
        );
        _downloads = downloads;
        _audio = AudioPlayback(value, drafts, downloads: downloads);
        WidgetsBinding.instance.addObserver(this);
      }
      unawaited(value.restore());
    } on ArgumentError {
      return;
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed ||
        state == AppLifecycleState.paused) {
      _downloads?.lifecycle(state == AppLifecycleState.resumed);
    }
    if (_audio case final audio? when state == AppLifecycleState.paused) {
      unawaited(audio.savePosition());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _audio?.dispose();
    _downloads?.dispose();
    _controller?.dispose();
    if (_drafts case final drafts?) unawaited(drafts.close());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller;
    if (controller == null) {
      return const MaterialApp(
        home: Scaffold(body: Center(child: Text('開発用の接続設定をご確認ください。'))),
      );
    }
    return ProviderScope(
      overrides: [
        membershipProvider.overrideWithValue(controller),
        audioPlaybackProvider.overrideWithValue(_audio),
        downloadsProvider.overrideWithValue(_downloads),
        studioVaultProvider.overrideWithValue(_studio),
        draftRepositoryProvider.overrideWithValue(_drafts),
        demoSessionProvider.overrideWith(() => EmulatorIdentity(controller)),
      ],
      child: _downloads == null || _audio == null
          ? const NavigationApp()
          : ListenableBuilder(
              listenable: Listenable.merge([controller, _downloads]),
              builder: (context, _) => _downloads!.canOpenOffline
                  ? MaterialApp(
                      theme: soramaruTheme(),
                      locale: const Locale('ja'),
                      home: OfflineAudioHome(_downloads!, _audio!),
                    )
                  : const NavigationApp(),
            ),
    );
  }
}
