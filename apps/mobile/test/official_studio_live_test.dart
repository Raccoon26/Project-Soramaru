import 'dart:convert';
import 'dart:io';

import 'package:bootstrap/audio/downloads.dart';
import 'package:bootstrap/audio/offline_storage.dart';
import 'package:bootstrap/community/discovery.dart' show discoveryId;
import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/network/api_client.dart';
import 'package:bootstrap/studio/vault.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

import 'discovery_local_test.dart' show getEmulatorVerification;
import 'membership_test.dart' show Vault;
import 'offline_audio_test.dart' show TestKeys;
import 'support.dart' show Keys;

Future<MembershipController> enroll(String nickname) async {
  final member = MembershipController(LoopbackMembership('127.0.0.1'), Vault());
  final mail = 'studio-${discoveryId()}@example.invalid';
  await member.signIn(mail, 'fixture-${discoveryId()}', signup: true);
  await member.sendVerification();
  await member.verifyEmail(
    (await getEmulatorVerification(mail))['oobCode'] as String,
  );
  await member.accept((await member.policies())['version'] as String);
  await member.edit({'nickname': nickname}, 1);
  return member;
}

void main() {
  test('actual Firebase and Flutter upload the encrypted studio draft to private R2 and download the published track', () async {
    final area = await Directory.systemTemp.createTemp(
      'soramaru-official-live-',
    );
    final drafts = DraftRepository(
      DraftDatabase(NativeDatabase.memory()),
      Keys(),
    );
    MembershipController? artist, viewer;
    Downloads? downloads;
    try {
      artist = await enroll('合成収録試験');
      final owner = artist.memberId!;
      final root = Directory.current.parent.parent.path;
      final fixture = await Process.run(
        'node',
        ['tools/studio-local.mjs', owner],
        workingDirectory: root,
        environment: {'SORAMARU_LOCAL_STUDIO_FIXTURE': '1'},
      );
      expect(fixture.exitCode, 0, reason: fixture.stderr.toString());
      final settings = jsonDecode(fixture.stdout as String) as Json;
      final caps =
          (await artist.community('/v1/official/access'))['capabilities']
              as List;
      expect(
        caps.whereType<Json>().any((cap) => cap['kind'] == 'word'),
        isTrue,
      );
      viewer = await enroll('合成の聴取者');
      expect(
        (await viewer.community('/v1/official/access'))['capabilities'],
        isEmpty,
      );
      final id = discoveryId(), idempotency = discoveryId();
      final create = {
        'id': id,
        'kind': 'voice',
        'identityId': settings['identity'],
      };
      await expectLater(
        viewer.community(
          '/v1/official/publications',
          method: 'POST',
          body: create,
          headers: {'Idempotency-Key': idempotency},
        ),
        throwsA(isA<MembershipFailure>()),
      );
      final row = await artist.community(
        '/v1/official/publications',
        method: 'POST',
        body: create,
        headers: {'Idempotency-Key': idempotency},
      );
      expect(row['version'], 1);
      final vault = StudioVault(
        drafts,
        root: () async => Directory('${area.path}/studio'),
      );
      final audio = await vault.seal(
        owner,
        discoveryId(),
        File(settings['source'] as String),
      );
      await vault.save(owner, id, {
        'id': id,
        'assets': [audio],
      });
      final stored = await artist.community(
        '/v1/official/publications/$id/uploads',
        method: 'POST',
        headers: {'Idempotency-Key': discoveryId()},
        body: {
          'purpose': 'audio',
          'bytes': audio['bytes'],
          'sha256': audio['sha256'],
        },
      );
      final track = stored['id'] as String;
      final path = '/v1/official/publications/$id/uploads/$track';
      await artist.studioUpload(
        '$path/body',
        'audio/mp4',
        audio['bytes'] as int,
        vault.read(owner, audio['file'] as String, audio['bytes'] as int),
        TransferCancel(),
        (_) {},
      );
      expect(
        (await artist.community(
          '$path/complete',
          method: 'POST',
          body: {'bitrateKbps': 96},
        ))['state'],
        'approved',
      );
      await artist.community(
        '/v1/official/publications/$id/release',
        method: 'POST',
        headers: {'Idempotency-Key': discoveryId(), 'If-Match': '"1"'},
        body: {
          'title': '合成の音声',
          'download': true,
          'tracks': [
            {'mediaId': track},
          ],
        },
      );
      final stream = await viewer.audioConnection(track);
      final http = HttpClient();
      try {
        final request = await http.getUrl(stream.uri);
        stream.headers.forEach(request.headers.set);
        request.headers.set('range', 'bytes=0-511');
        final response = await request.close();
        expect(response.statusCode, 206);
        expect(
          await response.fold<int>(0, (sum, chunk) => sum + chunk.length),
          512,
        );
      } finally {
        http.close(force: true);
      }
      final playlist = discoveryId();
      await viewer.community(
        '/v1/playlists',
        method: 'POST',
        body: {'id': playlist, 'title': '合成の再生リスト'},
      );
      await viewer.community(
        '/v1/playlists/$playlist/tracks',
        method: 'PATCH',
        headers: {'If-Match': '"1"'},
        body: {
          'trackIds': [track],
        },
      );
      Future<List<Json>> listedTracks() async =>
          ((await viewer!.community('/v1/playlists/$playlist'))['tracks']
                  as List)
              .cast<Json>();
      expect((await listedTracks()).single['id'], track);
      final storage = OfflineStorage(
        drafts.database,
        TestKeys(),
        () async => Directory('${area.path}/offline'),
      );
      final received = Downloads(
        viewer,
        storage,
        device: () async => (wifi: true, bytes: 2 << 30),
      );
      downloads = received;
      final grants = await received.quote([track]);
      expect(grants, hasLength(1));
      expect(grants.single.sha, audio['sha256']);
      await received.enqueue(grants);
      for (
        var attempt = 0;
        attempt < 100 && received.entry(track)?.state != DownloadState.ready;
        attempt++
      ) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(received.entry(track)?.state, DownloadState.ready);
      await artist.community(
        '/v1/official/publications/$id/withdraw',
        method: 'POST',
        headers: {'Idempotency-Key': discoveryId(), 'If-Match': '"2"'},
      );
      await received.renew(track: track);
      expect(received.entry(track), isNull);
      expect(await (await storage.file(grants.single)).exists(), isFalse);
      expect(await listedTracks(), isEmpty);
      await expectLater(
        viewer.community('/v1/audio/$track/grant'),
        throwsA(isA<MembershipFailure>()),
      );
    } finally {
      downloads?.dispose();
      artist?.dispose();
      viewer?.dispose();
      await drafts.close();
      await area.delete(recursive: true);
    }
  }, skip: !const bool.fromEnvironment('DEV11_LOCAL'));
}
