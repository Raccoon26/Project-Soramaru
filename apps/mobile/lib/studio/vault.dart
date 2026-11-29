import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart' as hash;
import 'package:cryptography/cryptography.dart';
import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../community/drafts.dart';
import '../membership/gateway.dart';

const _chunk = 64 * 1024;
const _overhead = 28;
const _maxAsset = 25 * 1024 * 1024;
final _identifier = RegExp(r'^[0-9a-f-]{36}$');
final studioVaultProvider = Provider<StudioVault?>((ref) => null);

Future<Directory> _root() async => Directory(
  '${(await getApplicationSupportDirectory()).path}/soramaru-drafts/studio',
);

class StudioVault {
  StudioVault(this.repository, {Future<Directory> Function()? root})
    : directory = root ?? _root;

  final DraftRepository repository;
  final Future<Directory> Function() directory;
  final _cipher = AesGcm.with256bits();
  Future<void> _queue = Future.value();

  Future<T> _serialized<T>(Future<T> Function() task) {
    final result = _queue.then((_) => task());
    _queue = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  Future<Directory> _folder(String owner) async {
    if (!_identifier.hasMatch(owner)) {
      throw const FormatException('Unknown studio account');
    }
    return Directory('${(await directory()).path}/$owner');
  }

  Future<SecretKey?> _key(String owner, {bool create = false}) async {
    final name = 'studio:$owner';
    var value = await repository.keys.read(name);
    if (value == null && create) {
      value = base64Encode(await (await _cipher.newSecretKey()).extractBytes());
      await repository.keys.write(name, value);
    }
    return value == null ? null : SecretKey(base64Decode(value));
  }

  Future<void> save(String owner, String id, Json value) =>
      _serialized(() async {
        if (!_identifier.hasMatch(id)) {
          throw const FormatException('Unknown studio draft');
        }
        final key = (await _key(owner, create: true))!;
        final box = await _cipher.encrypt(
          utf8.encode(jsonEncode(value)),
          secretKey: key,
          aad: utf8.encode('studio-draft:$owner:$id'),
        );
        await repository.database.customStatement(
          'INSERT INTO studio_drafts VALUES(?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET updated=excluded.updated,data=excluded.data',
          [
            owner,
            id,
            DateTime.now().millisecondsSinceEpoch,
            Uint8List.fromList(box.concatenation()),
          ],
        );
      });

  Future<List<Json>> list(String owner) => _serialized(() async {
    final key = await _key(owner);
    if (key == null) return [];
    final rows = await repository.database
        .customSelect(
          'SELECT id,data FROM studio_drafts WHERE owner=? ORDER BY updated DESC LIMIT 50',
          variables: [Variable(owner)],
        )
        .get();
    final values = <Json>[];
    for (final row in rows) {
      try {
        final id = row.read<String>('id');
        final plain = await _cipher.decrypt(
          SecretBox.fromConcatenation(
            row.read<Uint8List>('data'),
            nonceLength: 12,
            macLength: 16,
          ),
          secretKey: key,
          aad: utf8.encode('studio-draft:$owner:$id'),
        );
        values.add(jsonDecode(utf8.decode(plain)) as Json);
      } on Object {
        continue;
      }
    }
    return values;
  });

  Future<File> _file(String owner, String id) async {
    if (!_identifier.hasMatch(id)) {
      throw const FormatException('Unknown studio file');
    }
    return File('${(await _folder(owner)).path}/$id.enc');
  }

  List<int> _aad(String owner, String id, int length, int index) =>
      utf8.encode('studio-file-v1:$owner:$id:$length:$index');

  Future<Json> seal(String owner, String id, File source) =>
      _serialized(() async {
        final length = await source.length();
        if (length < 1 || length > _maxAsset) {
          throw const FormatException('Studio file size');
        }
        final key = (await _key(owner, create: true))!;
        final target = await _file(owner, id);
        await target.parent.create(recursive: true);
        var allocated = 0;
        await for (final entry in target.parent.list(followLinks: false)) {
          if (entry is File && entry.path.endsWith('.enc')) {
            allocated += await entry.length();
          }
        }
        if (allocated + length + (length ~/ _chunk + 1) * _overhead >
            512 * 1024 * 1024) {
          throw const FormatException('Studio storage limit');
        }
        final input = await source.open();
        try {
          final writer = await target.open(mode: FileMode.write);
          try {
            for (var offset = 0; offset < length; offset += _chunk) {
              final expected = (length - offset).clamp(0, _chunk);
              final bytes = await input.read(expected);
              if (bytes.length != expected) {
                throw const FormatException('Studio file changed');
              }
              final box = await _cipher.encrypt(
                bytes,
                secretKey: key,
                aad: _aad(owner, id, length, offset ~/ _chunk),
              );
              await writer.writeFrom(box.concatenation());
            }
            await writer.flush();
          } finally {
            await writer.close();
          }
          final digest = await hash.sha256.bind(read(owner, id, length)).first;
          return {'file': id, 'bytes': length, 'sha256': digest.toString()};
        } on Object {
          if (await target.exists()) await target.delete();
          rethrow;
        } finally {
          await input.close();
        }
      });

  Stream<List<int>> read(String owner, String id, int length) async* {
    if (length < 1 || length > _maxAsset) {
      throw const FormatException('Studio file size');
    }
    final key = await _key(owner);
    if (key == null) throw const FormatException('Studio file unavailable');
    final reader = await (await _file(owner, id)).open();
    try {
      final expected = length + ((length + _chunk - 1) ~/ _chunk) * _overhead;
      if (await reader.length() != expected) {
        throw const FormatException('Studio file length changed');
      }
      for (var offset = 0; offset < length; offset += _chunk) {
        final bytes = await reader.read(
          (length - offset).clamp(0, _chunk) + _overhead,
        );
        yield await _cipher.decrypt(
          SecretBox.fromConcatenation(bytes, nonceLength: 12, macLength: 16),
          secretKey: key,
          aad: _aad(owner, id, length, offset ~/ _chunk),
        );
      }
    } finally {
      await reader.close();
    }
  }

  Future<void> remove(String owner, String id) => _serialized(() async {
    final file = await _file(owner, id);
    if (await file.exists()) await file.delete();
  });

  Future<void> discard(String owner, String id) => _serialized(
    () => repository.database.customStatement(
      'DELETE FROM studio_drafts WHERE owner=? AND id=?',
      [owner, id],
    ),
  );

  Future<void> purge(String owner) => _serialized(() async {
    await repository.keys.remove('studio:$owner');
    await repository.database.customStatement(
      'DELETE FROM studio_drafts WHERE owner=?',
      [owner],
    );
    final folder = await _folder(owner);
    if (!await folder.exists()) return;
    await for (final entry in folder.list(followLinks: false)) {
      if (entry is File && entry.uri.pathSegments.last.endsWith('.enc')) {
        await entry.delete();
      }
    }
  });
}
