import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:crypto/crypto.dart' as hashing;
import 'package:cryptography/cryptography.dart';
import 'package:drift/drift.dart';
import 'package:flutter/services.dart' show MethodChannel;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import '../community/drafts.dart';
import '../membership/gateway.dart';
import 'offline_rights.dart';

const offlineChunk = 256 * 1024;
const _overhead = 28;
const _chunkFrame = offlineChunk + _overhead;
const offlineMedium = MethodChannel('dev.soramaru/offline');

String offlineRandom() {
  final random = Random.secure();
  return base64UrlEncode(List.generate(32, (_) => random.nextInt(256)))
      .replaceAll('=', '');
}

abstract interface class OfflineKeys {
  Future<String?> read(String name);
  Future<void> write(String name, String content);
  Future<void> delete(String name);
}

class SecureOfflineKeys implements OfflineKeys {
  const SecureOfflineKeys();
  static const _storage = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.first_unlock_this_device,
    ),
  );
  String _name(String key) => 'offline-audio-v1-$key';
  @override
  Future<String?> read(String name) => _storage.read(key: _name(name));
  @override
  Future<void> write(String name, String content) =>
      _storage.write(key: _name(name), value: content);
  @override
  Future<void> delete(String name) => _storage.delete(key: _name(name));
}

class OfflineStorage {
  OfflineStorage(this.database, this.keys, this.root);
  factory OfflineStorage.local(DraftDatabase database) =>
      OfflineStorage(database, const SecureOfflineKeys(), () async {
        final support = await getApplicationSupportDirectory();
        final dir = Directory('${support.path}/soramaru-drafts/offline-audio');
        await dir.create(recursive: true);
        if (Platform.isIOS) {
          await const MethodChannel('dev.soramaru/drafts')
              .invokeMethod<void>('excludeFromBackup');
        }
        return dir;
      });
  final DraftDatabase database;
  final OfflineKeys keys;
  final Future<Directory> Function() root;
  final _cipher = AesGcm.with256bits();
  static final _hash = Hmac.sha256();
  Future<String>? _install;

  Future<String> installation() => _install ??= _createInstall();
  Future<String> _createInstall() async {
    final current = await keys.read('installation');
    if (current != null) return current;
    final id = offlineRandom();
    await keys.write('installation', id);
    return id;
  }

  String _account(String owner) =>
      hashing.sha256.convert(utf8.encode(owner)).toString();

  Future<SecretKey?> _key(
    String owner,
    String purpose, {
    bool create = false,
  }) async {
    final name = _account(owner);
    var secret = await keys.read(name);
    if (secret == null) {
      if (!create) return null;
      secret = offlineRandom();
      await keys.write(name, secret);
    }
    final derived = await _hash.calculateMac(
      utf8.encode('soramaru:$purpose:${await installation()}'),
      secretKey: SecretKey(decodeOffline(secret)),
    );
    return SecretKey(derived.bytes);
  }

  Future<Json?> load(String owner) async {
    final key = await _key(owner, 'metadata');
    if (key == null) return null;
    final record = await database
        .customSelect(
          'SELECT data FROM offline_audio WHERE account=?',
          variables: [Variable(_account(owner))],
        )
        .getSingleOrNull();
    if (record == null) return null;
    try {
      final box = SecretBox.fromConcatenation(
        record.read<Uint8List>('data'),
        nonceLength: 12,
        macLength: 16,
      );
      return jsonDecode(
        utf8.decode(
          await _cipher.decrypt(
            box,
            secretKey: key,
            aad: utf8.encode('metadata:$owner'),
          ),
        ),
      ) as Json;
    } on Object {
      return null;
    }
  }

  Future<void> persist(String owner, Json data) async {
    final key = (await _key(owner, 'metadata', create: true))!;
    final box = await _cipher.encrypt(
      utf8.encode(jsonEncode(data)),
      secretKey: key,
      aad: utf8.encode('metadata:$owner'),
    );
    await database.customStatement(
      'INSERT INTO offline_audio VALUES (?,?) ON CONFLICT(account) DO UPDATE SET data=excluded.data',
      [_account(owner), Uint8List.fromList(box.concatenation())],
    );
  }

  Future<Directory> _directory(String owner) async {
    final directory = await root();
    return Directory('${directory.path}/${_account(owner)}');
  }

  String fileName(OfflineLease lease) => hashing.sha256
      .convert(utf8.encode('${lease.track}:${lease.version}:${lease.sha}'))
      .toString();

  Future<File> file(OfflineLease lease) async =>
      File('${(await _directory(lease.member)).path}/${fileName(lease)}.enc');

  int diskBytes(int bytes) =>
      bytes + ((bytes + offlineChunk - 1) ~/ offlineChunk) * _overhead;

  Future<void> purge(String owner) async {
    await keys.delete(_account(owner));
    await database.customStatement(
      'DELETE FROM offline_audio WHERE account=?',
      [_account(owner)],
    );
    final directory = await _directory(owner);
    if (await directory.exists()) {
      for (final item in await directory.list(followLinks: false).toList()) {
        if (item is File && _isAudioFile(item)) await item.delete();
      }
    }
  }

  bool _isAudioFile(FileSystemEntity file) =>
      RegExp(r'^[a-f0-9]{64}\.enc$').hasMatch(file.uri.pathSegments.last);

  Future<void> reconcile(String owner, Set<String> retain) async {
    final directory = await _directory(owner);
    if (!await directory.exists()) return;
    await for (final item in directory.list(followLinks: false)) {
      if (item is File &&
          _isAudioFile(item) &&
          !retain.contains(item.uri.pathSegments.last.split('.').first)) {
        await item.delete();
      }
    }
  }

  Future<void> remove(OfflineLease lease) async {
    final target = await file(lease);
    if (await target.exists()) await target.delete();
  }

  Future<int> received(OfflineLease lease) async {
    final target = await file(lease);
    if (!await target.exists()) return 0;
    final size = await target.length();
    final expected = diskBytes(lease.bytes);
    if (size == expected) return lease.bytes;
    if (size > expected) return 0;
    return size ~/ _chunkFrame * offlineChunk;
  }

  Future<void> append(
    OfflineLease lease,
    int start,
    Stream<List<int>> stream, {
    required bool Function() active,
    required void Function(int) progress,
  }) async {
    final key = await _key(lease.member, 'chunks');
    if (key == null) throw StateError('Missing download key');
    final target = await file(lease);
    await target.parent.create(recursive: true);
    final out = await target.open(mode: FileMode.append);
    var offset = start;
    final buffer = Uint8List(offlineChunk);
    var filled = 0;
    try {
      await out.truncate(start ~/ offlineChunk * _chunkFrame);
      await out.setPosition(start ~/ offlineChunk * _chunkFrame);
      await for (final packet in stream) {
        if (!active() || packet.length > lease.bytes - offset - filled) {
          throw const FormatException('Invalid or cancelled download');
        }
        for (var at = 0; at < packet.length;) {
          final required = min(offlineChunk, lease.bytes - offset);
          final copy = min(packet.length - at, required - filled);
          buffer.setRange(filled, filled + copy, packet, at);
          at += copy;
          filled += copy;
          if (filled == required) {
            final box = await _cipher.encrypt(
              Uint8List.sublistView(buffer, 0, filled),
              secretKey: key,
              aad: _aad(lease, offset ~/ offlineChunk),
            );
            if (!active()) throw const FormatException('Cancelled download');
            await out.writeFrom(box.concatenation());
            offset += filled;
            filled = 0;
            progress(offset);
          }
        }
      }
      if (offset != lease.bytes) {
        throw const FormatException('Download response was truncated');
      }
      await out.flush();
    } finally {
      await out.close();
    }
  }

  List<int> _aad(OfflineLease lease, int chunk) => utf8.encode(
    'soramaru-audio-v1:${lease.member}:${lease.track}:${lease.version}:${lease.sha}:${lease.bytes}:$chunk',
  );

  Stream<List<int>> read(
    OfflineLease lease,
    int start,
    int end, {
    required bool Function() allowed,
  }) async* {
    if (start < 0 || end > lease.bytes || start >= end || !allowed()) {
      throw const FormatException('Unavailable range');
    }
    final key = await _key(lease.member, 'chunks');
    if (key == null) throw StateError('Missing download key');
    final handle = await (await file(lease)).open();
    try {
      for (var offset = start; offset < end;) {
        if (!allowed()) return;
        final index = offset ~/ offlineChunk;
        final begin = index * offlineChunk;
        final length = min(offlineChunk, lease.bytes - begin);
        await handle.setPosition(index * _chunkFrame);
        final data = await handle.read(length + _overhead);
        if (data.length != length + _overhead) {
          throw const FormatException('Missing encrypted frame');
        }
        final bytes = await _cipher.decrypt(
          SecretBox.fromConcatenation(data, nonceLength: 12, macLength: 16),
          secretKey: key,
          aad: _aad(lease, index),
        );
        if (!allowed()) return;
        final stop = min(end, begin + length);
        yield bytes.sublist(offset - begin, stop - begin);
        offset = stop;
      }
    } finally {
      await handle.close();
    }
  }

  Future<bool> verifyFile(OfflineLease lease, bool Function() active) async {
    if (await received(lease) != lease.bytes) return false;
    final source = read(lease, 0, lease.bytes, allowed: active);
    return (await hashing.sha256.bind(source).first).toString() == lease.sha;
  }
}
