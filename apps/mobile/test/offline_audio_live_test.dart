import 'dart:async';
import 'dart:io';

import 'package:bootstrap/audio/downloads.dart';
import 'package:bootstrap/audio/offline_storage.dart';
import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/community/discovery.dart' show discoveryId;
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

import 'discovery_local_test.dart' show getEmulatorVerification;
import 'membership_test.dart' show Vault;
import 'offline_audio_test.dart' show TestKeys;

class SwitchableTransport extends LoopbackMembership {
  SwitchableTransport() : super('127.0.0.1');

  bool connected = true;

  @override
  Future<FirebaseTokens> refresh(String token) {
    if (!connected) throw const MembershipFailure('unavailable');
    return super.refresh(token);
  }
}

Future<void> until(bool Function() test) async {
  for (var i = 0; i < 120; i++) {
    if (test()) return;
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  fail('Expected download state did not arrive');
}

void main() {
  test('real Firebase, Workers and R2 encrypted download survives a cold offline start and decoder seek', () async {
    final dir = await Directory.systemTemp.createTemp(
      'soramaru-download-live-',
    );
    final db = DraftDatabase(NativeDatabase.memory());
    final keys = TestKeys(), vault = Vault();
    final storage = OfflineStorage(db, keys, () async => dir);
    Downloads? manager, restored;
    MembershipController? account, cold;
    try {
      final transport = SwitchableTransport();
      account = MembershipController(transport, vault);
      final mail = 'offline-${offlineRandom().toLowerCase()}@example.invalid';
      await account.signIn(mail, 'Offline-${offlineRandom()}', signup: true);
      await account.sendVerification();
      final code = await getEmulatorVerification(mail);
      await account.verifyEmail(code['oobCode'] as String);
      await account.accept((await account.policies())['version'] as String);
      await account.edit({'nickname': '青空の試験'}, 1);
      expect(account.phase, MemberPhase.active);
      final content =
          (await account.community('/v1/content/voice'))['items'] as List;
      final selected = content.first as Json;
      final detail = await account.community(
        '/v1/audio/content/${selected['id']}',
      );
      final tracks = (detail['tracks'] as List).whereType<Json>().toList();
      final track = tracks.last;
      final id = track['id'] as String, version = track['version'] as int;
      final ids = tracks.map((item) => item['id'] as String).toList();
      var wifi = true;
      Future<DownloadDevice> disk() async => (wifi: wifi, bytes: 2 << 30);
      manager = Downloads(account, storage, device: disk);
      final grants = await manager.quote([id]);
      expect(grants, hasLength(1));
      final live = manager;
      final partial = Completer<void>();
      void disconnect() {
        final entry = live.entry(id);
        if (entry == null || entry.received < offlineChunk) return;
        live.removeListener(disconnect);
        wifi = false;
        unawaited(
          live.pause(id).then(partial.complete, onError: partial.completeError),
        );
      }

      live.addListener(disconnect);
      await live.enqueue(grants);
      await partial.future.timeout(const Duration(seconds: 15));
      expect(live.entry(id)?.state, DownloadState.paused);
      final savedBytes = await storage.received(grants.single);
      expect(savedBytes, offlineChunk);
      wifi = true;
      await live.resume(id);
      await until(() => live.entry(id)?.state == DownloadState.ready);
      await live.enqueue(await live.quote(ids));
      await until(
        () => ids.every(
          (value) => live.entry(value)?.state == DownloadState.ready,
        ),
      );
      final listId = discoveryId();
      final listPath = '/v1/playlists/$listId';
      await account.community(
        '/v1/playlists',
        method: 'POST',
        body: {'id': listId, 'title': '合成オフライン'},
      );
      await account.community(
        '$listPath/tracks',
        method: 'PATCH',
        headers: {'If-Match': '"1"'},
        body: {'trackIds': ids.reversed.toList()},
      );
      await live.cachePlaylist(await account.community(listPath));
      expect(live.playlists, contains(listId));
      await manager.configure(wifi: true);
      manager.dispose();
      manager = null;
      account.dispose();
      account = null;

      final coldTransport = SwitchableTransport()..connected = false;
      cold = MembershipController(
        coldTransport,
        vault,
        purgeDownloads: (owner) async {
          await restored?.purge(owner);
        },
      );
      restored = Downloads(cold, storage, device: disk);
      final offline = restored;
      await cold.restore();
      expect(cold.phase, MemberPhase.offline);
      await until(
        () => offline.canOpenOffline && offline.playlists.containsKey(listId),
      );
      final cachedTracks = (offline.playlists[listId]?['tracks'] as List)
          .whereType<Json>()
          .toList();
      expect(cachedTracks.map((item) => item['id']), ids.reversed);
      final ffmpeg = Platform.environment['SORAMARU_FFMPEG'] ?? 'ffmpeg';
      Future<void> decode(Uri uri, String position) async {
        late final ProcessResult decoded;
        try {
          decoded = await Process.run(ffmpeg, [
            '-v',
            'error',
            '-nostdin',
            '-progress',
            'pipe:1',
            '-nostats',
            '-ss',
            position,
            '-i',
            uri.toString(),
            '-t',
            '3',
            '-f',
            'null',
            '-',
          ]).timeout(const Duration(seconds: 15));
        } on ProcessException {
          fail('Local FFmpeg could not be started. Set SORAMARU_FFMPEG.');
        }
        expect(decoded.exitCode, 0);
        final frames = RegExp(
          r'^out_time_us=(\d+)\r?$',
          multiLine: true,
        ).allMatches(decoded.stdout as String);
        expect(
          (int.parse(frames.last[1]!) - 3000000).abs(),
          lessThanOrEqualTo(22000),
        );
      }

      for (final item in cachedTracks) {
        final next = await offline.source(
          item['id'] as String,
          item['version'] as int,
        );
        expect(next?.host, '127.0.0.1');
        await decode(next!, item['id'] == id ? '15' : '1');
      }
      final uri = await offline.source(id, version);
      expect(uri?.host, '127.0.0.1');
      for (var repeat = 1; repeat < 10; repeat++) {
        await decode(uri!, '15');
      }
      coldTransport.connected = true;
      await cold.restore();
      expect(cold.phase, MemberPhase.active);
      await restored.renew();
      expect(restored.isPlayable(id, version), isTrue);
      await cold.signOut();
      expect(await (await storage.file(grants.single)).exists(), isFalse);
      expect(restored.canOpenOffline, isFalse);
      expect(restored.allocated, 0);
      final otherMail =
          'offline-${offlineRandom().toLowerCase()}@example.invalid';
      await cold.signIn(otherMail, 'Offline-${offlineRandom()}', signup: true);
      await cold.sendVerification();
      await cold.verifyEmail(
        (await getEmulatorVerification(otherMail))['oobCode'] as String,
      );
      await cold.accept((await cold.policies())['version'] as String);
      await cold.edit({'nickname': 'もう一人の試験'}, 1);
      expect(cold.phase, MemberPhase.active);
      expect(restored.items, isEmpty);
      expect(restored.playlists, isEmpty);
      expect(await restored.source(id, version), isNull);
    } finally {
      manager?.dispose();
      restored?.dispose();
      cold?.dispose();
      account?.dispose();
      await db.close();
      await dir.delete(recursive: true);
    }
  }, skip: !const bool.fromEnvironment('DEV10_LOCAL'));
}
