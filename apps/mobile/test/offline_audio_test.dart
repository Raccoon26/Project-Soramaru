import 'dart:convert';
import 'dart:io';

import 'package:bootstrap/audio/device_audio_source.dart';
import 'package:bootstrap/audio/offline_proxy.dart';
import 'package:bootstrap/audio/offline_rights.dart';
import 'package:bootstrap/audio/offline_storage.dart';
import 'package:bootstrap/community/drafts.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:crypto/crypto.dart' as hashing;
import 'package:cryptography/cryptography.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const session = '00000000-0000-4000-8000-000000000003';
const track = '00000000-0000-4000-8000-000000000004';
const content = '00000000-0000-4000-8000-000000000005';
const media = '00000000-0000-4000-8000-000000000006';
const stamp = 1795900000000;
final audio = List<int>.generate(
  offlineChunk * 2 + 137,
  (i) => (i * 29 + i ~/ 32) & 255,
);
String enc(List<int> value) => base64UrlEncode(value).replaceAll('=', '');

class TestKeys implements OfflineKeys {
  final values = <String, String>{};
  @override
  Future<String?> read(String name) async => values[name];
  @override
  Future<void> write(String name, String content) async =>
      values[name] = content;
  @override
  Future<void> delete(String name) async => values.remove(name);
}

Future<(OfflineLease, String)> signed(
  String installation, {
  int version = 1,
}) async {
  final key = await Ed25519().newKeyPair();
  final public = await key.extractPublicKey();
  final json = utf8.encode(
    jsonEncode({
      'iss': 'soramaru-offline-local',
      'scope': 'audio-download',
      'policy': memberPolicyVersion,
      'kid': 'fixture-public',
      'member': owner,
      'session': session,
      'install': installation,
      'trackId': track,
      'contentId': content,
      'mediaId': media,
      'sha256': hashing.sha256.convert(audio).toString(),
      'bytes': audio.length,
      'version': version,
      'mime': 'audio/mp4',
      'issuedAt': stamp - 1000,
      'expiresAt': stamp + 3600000,
      'rightsExpiresAt': stamp + 3600000,
    }),
  );
  final signature = await Ed25519().sign(json, keyPair: key);
  return (
    OfflineLease({
      'payload': enc(json),
      'signature': enc(signature.bytes),
      'title': '音声',
      'durationMs': 24000,
    }),
    enc(public.bytes),
  );
}

void main() {
  test(
    'media ranges reuse a connection and respect session invalidation',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      final ports = <int>[];
      final ranges = <String?>[];
      server.listen((request) async {
        ports.add(request.connectionInfo!.remotePort);
        final range = request.headers.value(HttpHeaders.rangeHeader);
        ranges.add(range);
        final start = range == 'bytes=0-1' ? 0 : 2;
        request.response
          ..statusCode = HttpStatus.partialContent
          ..headers.contentType = ContentType('audio', 'mp4')
          ..headers.set(
            HttpHeaders.contentRangeHeader,
            'bytes $start-${start + 1}/4',
          )
          ..contentLength = 2
          ..add([start, start + 1]);
        await request.response.close();
      });
      final client = HttpClient();
      var allowed = true;
      final source = DeviceAudioSource(
        (
          uri: Uri.http('127.0.0.1:${server.port}', '/audio'),
          headers: const {},
        ),
        client,
        () => allowed,
      );
      try {
        for (final offset in [0, 2]) {
          final part = await source.request(offset, offset + 2);
          final bytes = await part.stream.fold(
            <int>[],
            (all, next) => all..addAll(next),
          );
          expect(bytes, [offset, offset + 1]);
          expect(part.sourceLength, 4);
        }
        expect(ranges, ['bytes=0-1', 'bytes=2-3']);
        expect(ports.toSet(), hasLength(1));
        allowed = false;
        await expectLater(source.request(0, 2), throwsFormatException);
        expect(ranges, hasLength(2));
      } finally {
        client.close(force: true);
        await server.close(force: true);
      }
    },
  );

  test(
    'signed lease is bound to member, installation, device session and time',
    () async {
      final (lease, key) = await signed('installation-a');
      Future<bool> verify(
        OfflineLease value, {
        int now = stamp,
        String who = owner,
        String device = 'installation-a',
        String bound = session,
      }) => value.verify(
        memberId: who,
        sessionId: bound,
        install: device,
        publicKey: key,
        now: now,
      );
      expect(await verify(lease), isTrue);
      expect(await verify(lease, who: other), isFalse);
      expect(await verify(lease, device: 'installation-b'), isFalse);
      expect(await verify(lease, bound: other), isFalse);
      expect(await verify(lease, now: lease.expires), isFalse);
      final data = jsonDecode(
        utf8.decode(decodeOffline(lease.envelope['payload'] as String)),
      ) as Json;
      data['trackId'] = other;
      final changed = OfflineLease({
        ...lease.envelope,
        'payload': enc(utf8.encode(jsonEncode(data))),
      });
      expect(await verify(changed), isFalse);
    },
  );

  test('offline clock survives reload and rejects wall clock rollback', () {
    var wall = stamp;
    final clock = OfflineClock(() => wall)..acceptOnline(stamp);
    expect(clock.current(), stamp);
    wall += 300000;
    final restart = OfflineClock(() => wall)..restore(clock.checkpoint!);
    expect(restart.current(), stamp + 300000);
    wall += 180000;
    expect(restart.current(), isNull);
    wall -= 180000;
    final reopened = OfflineClock(() => wall)..restore(restart.checkpoint!);
    wall -= 240000;
    expect(reopened.current(), isNull);
  });

  test(
    'Drift v5 upgrades in place and preserves playback position table',
    () async {
      final db = DraftDatabase(
        NativeDatabase.memory(
          setup: (db) {
            db.execute('PRAGMA user_version=5');
            db.execute(DraftDatabase.createPlayback);
            db.execute(
              "INSERT INTO playback_positions VALUES ('fixture','position',1,x'01')",
            );
          },
        ),
      );
      try {
        expect(
          (await db
                  .customSelect('SELECT id FROM playback_positions')
                  .getSingle())
              .data['id'],
          'position',
        );
        await db.customStatement(
          "INSERT INTO offline_audio VALUES ('fixture',x'01')",
        );
        expect(
          (await db
                  .customSelect('SELECT count(*) AS total FROM offline_audio')
                  .getSingle())
              .data['total'],
          1,
        );
      } finally {
        await db.close();
      }
    },
  );

  test('partial encrypted download resumes by frame, authenticates seeks and purges account keys', () async {
    final folder = await Directory.systemTemp.createTemp('soramaru-offline-');
    final db = DraftDatabase(NativeDatabase.memory());
    final keys = TestKeys();
    final storage = OfflineStorage(db, keys, () async => folder);
    final proxy = OfflineAudioProxy();
    final http = HttpClient();
    try {
      final installation = await storage.installation();
      final (lease, _) = await signed(installation);
      await storage.persist(owner, {'offline': true});
      expect(await storage.load(other), isNull);
      final written = <int>[];
      await expectLater(
        storage.append(
          lease,
          0,
          Stream.value(audio.sublist(0, offlineChunk + 10)),
          active: () => true,
          progress: written.add,
        ),
        throwsFormatException,
      );
      expect(await storage.received(lease), offlineChunk);
      expect(written, [offlineChunk]);
      await storage.append(
        lease,
        offlineChunk,
        Stream.value(audio.sublist(offlineChunk)),
        active: () => true,
        progress: written.add,
      );
      expect(await storage.verifyFile(lease, () => true), isTrue);
      final file = await storage.file(lease);
      expect(await file.length(), storage.diskBytes(audio.length));
      var permit = true;
      final path = await proxy.start(storage, lease, () => permit);
      Future<HttpClientResponse> fetch(Uri uri, {String? range}) async {
        final request = await http.getUrl(uri);
        if (range != null) request.headers.set('range', range);
        return request.close();
      }

      final start = offlineChunk - 5;
      final part = await fetch(path, range: 'bytes=$start-${start + 37}');
      expect(part.statusCode, 206);
      expect(
        await part.expand((bytes) => bytes).toList(),
        audio.sublist(start, start + 38),
      );
      final invalid = await fetch(path.replace(path: '/audio.m4a'));
      expect(invalid.statusCode, 404);
      await invalid.drain<void>();
      permit = false;
      final expired = await fetch(path);
      expect(expired.statusCode, 404);
      await expired.drain<void>();
      final encrypted = await file.readAsBytes();
      await file.writeAsBytes([...encrypted, 0x58]);
      expect(await storage.verifyFile(lease, () => true), isFalse);
      encrypted[30] ^= 1;
      await file.writeAsBytes(encrypted);
      expect(
        await storage
            .verifyFile(lease, () => true)
            .catchError((Object _) => false),
        isFalse,
      );
      await storage.purge(owner);
      expect(await file.exists(), isFalse);
      expect(await storage.load(owner), isNull);
      expect(keys.values.keys, ['installation']);
    } finally {
      http.close(force: true);
      await proxy.close();
      await db.close();
      await folder.delete(recursive: true);
    }
  });
}
