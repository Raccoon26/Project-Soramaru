import 'dart:io';

import 'package:bootstrap/audio/screens.dart';
import 'package:bootstrap/community/drafts.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';

class MemoryKeys implements DraftKeys {
  final values = <String, String>{};
  @override
  Future<String?> read(String owner) async => values[owner];
  @override
  Future<void> write(String owner, String key) async => values[owner] = key;
  @override
  Future<void> remove(String owner) async => values.remove(owner);
}

void main() {
  test('audio time covers under and over one hour', () {
    expect(audioTime(const Duration(seconds: 9)), '0:09');
    expect(audioTime(const Duration(minutes: 62, seconds: 4)), '1:02:04');
  });

  test(
    'position survives SQLite reopen and remains account and version scoped',
    () async {
      final folder = await Directory.systemTemp.createTemp(
        'soramaru-position-',
      );
      final dbFile = File('${folder.path}/audio.sqlite');
      final keys = MemoryKeys();
      DraftRepository open() =>
          DraftRepository(DraftDatabase(NativeDatabase(dbFile)), keys);
      var store = open();
      try {
        await store.saveAudioPosition('account-a', 'track-a', 1, 43000);
        await store.close();
        store = open();
        expect(await store.audioPosition('account-a', 'track-a', 1), 43000);
        expect(await store.audioPosition('account-b', 'track-a', 1), 0);
        expect(await store.audioPosition('account-a', 'track-a', 2), 0);
        final bytes = await dbFile.readAsBytes();
        expect(String.fromCharCodes(bytes), isNot(contains('track-a')));
        await store.saveAudioPosition('account-a', 'track-a', 1, 0);
        expect(await store.audioPosition('account-a', 'track-a', 1), 0);
        await store.saveAudioPosition('account-a', 'track-a', 2, 11000);
        await store.purge('account-a');
        expect(await store.audioPosition('account-a', 'track-a', 2), 0);
        expect(keys.values, isEmpty);
      } finally {
        await store.close();
        await folder.delete(recursive: true);
      }
    },
  );

  test('version four draft cache upgrades with its existing records', () async {
    final database = DraftDatabase(
      NativeDatabase.memory(
        setup: (db) {
          db.execute('PRAGMA user_version=4');
          db.execute(
            'CREATE TABLE drafts(owner TEXT NOT NULL,id TEXT NOT NULL,updated INTEGER NOT NULL,blob TEXT NOT NULL,PRIMARY KEY(owner,id))',
          );
          db.execute(DraftDatabase.createPhotos);
          db.execute(DraftDatabase.createSearchHistory);
          db.execute(
            "INSERT INTO drafts VALUES ('fixture','legacy',0,'synthetic')",
          );
        },
      ),
    );
    final store = DraftRepository(database, MemoryKeys());
    try {
      await store.saveAudioPosition('fixture', 'test-track', 1, 12000);
      expect(await store.audioPosition('fixture', 'test-track', 1), 12000);
      final old = await database
          .customSelect('SELECT id FROM drafts')
          .getSingle();
      expect(old.read<String>('id'), 'legacy');
    } finally {
      await store.close();
    }
  });
}
