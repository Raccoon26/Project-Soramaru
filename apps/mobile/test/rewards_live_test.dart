import 'dart:convert';
import 'dart:io';

import 'package:bootstrap/community/discovery.dart' show discoveryId;
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:bootstrap/network/api_client.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as image;

import 'official_studio_live_test.dart' show enroll;

void main() {
  test('local Firebase and Workers issue private rewards with approved R2 artwork', () async {
    final artist = await enroll('合成収録試験');
    final member = await enroll('合成の会員A');
    final stranger = await enroll('合成の会員B');
    final other = await enroll('合成の会員C');
    try {
      final fixture = await Process.run(
        'node',
        ['tools/studio-local.mjs', artist.memberId!],
        workingDirectory: Directory.current.parent.parent.path,
        environment: {'SORAMARU_LOCAL_STUDIO_FIXTURE': '1'},
      );
      expect(fixture.exitCode, 0, reason: fixture.stderr.toString());
      final identity =
          (jsonDecode(fixture.stdout as String) as Json)['identity'];
      Future<Json> write(
        MembershipController actor,
        String path,
        String method,
        Json body, {
        int? revision,
      }) => actor.community(
        path,
        method: method,
        body: body,
        headers: {
          'Idempotency-Key': discoveryId(),
          if (revision != null) 'If-Match': '"$revision"',
        },
      );
      const studio = '/v1/official/rewards';
      final card = await member.community('/v1/me/card');
      expect(card['memberNumber'], startsWith('SM-'));
      expect(card['joinedDay'], isA<String>());
      for (final key in ['birthMonth', 'birthDay', 'uid', 'email']) {
        expect(card.containsKey(key), isFalse);
      }
      await expectLater(
        stranger.community(studio),
        throwsA(isA<MembershipFailure>()),
      );
      final publication = discoveryId();
      await write(artist, '/v1/official/publications', 'POST', {
        'id': publication,
        'kind': 'gallery',
        'identityId': identity,
      });
      final bytes = image.encodeJpg(image.Image(width: 64, height: 64));
      final uploads = '/v1/official/publications/$publication/uploads';
      final media =
          (await write(artist, uploads, 'POST', {
                'purpose': 'gallery',
                'bytes': bytes.length,
                'sha256': sha256.convert(bytes).toString(),
              }))['id']
              as String;
      await artist.studioUpload(
        '$uploads/$media/body',
        'image/jpeg',
        bytes.length,
        Stream.value(bytes),
        TransferCancel(),
        (_) {},
      );
      final imageStatus = await write(
        artist,
        '$uploads/$media/complete',
        'POST',
        {},
      );
      expect(imageStatus['state'], 'approved');
      final badge = await write(artist, studio, 'POST', {
        'category': 'badge',
        'identityId': identity,
        'title': '合成の歓迎',
        'message': 'ようこそ',
        'icon': 'star',
        'rule': 'welcome',
        'mediaId': media,
      });
      await write(artist, '$studio/${badge['id']}', 'PATCH', {
        'action': 'release',
      }, revision: 1);
      final greeting = await write(artist, studio, 'POST', {
        'category': 'card',
        'identityId': identity,
        'title': '合成の歓迎',
        'message': 'ご参加ありがとうございます',
        'icon': 'sun',
        'rule': 'welcome',
        'mediaId': media,
        'personalize': true,
      });
      await write(artist, '$studio/${greeting['id']}', 'PATCH', {
        'action': 'release',
      }, revision: 1);
      await Future.wait(
        List.generate(
          2,
          (_) => member.community('/v1/me/rewards/sync', method: 'POST'),
        ),
      );
      final badges = (await member.community('/v1/me/badges'))['items'] as List;
      expect(
        badges.whereType<Json>().singleWhere(
          (row) => row['id'] == badge['id'],
        )['awardedAt'],
        isNotNull,
      );
      await member.community(
        '/v1/me/badges/applied',
        method: 'PUT',
        body: {'badgeId': badge['id']},
      );
      final post = await write(member, '/v1/posts', 'POST', {
        'body': '合成のバッジと投稿',
        'tags': <String>[],
      });
      final selected = await stranger.community('/v1/posts/${post['id']}');
      expect((selected['badge'] as Json)['id'], badge['id']);
      final comments = '/v1/posts/${post['id']}/comments';
      await write(member, comments, 'POST', {'body': '合成のコメント'});
      final replies = (await stranger.community(comments))['items'] as List;
      expect((replies.single['badge'] as Json)['id'], badge['id']);
      final cards =
          (await member.community('/v1/me/message-cards'))['items'] as List;
      final welcome = cards.whereType<Json>().singleWhere(
        (row) => row['kind'] == 'welcome',
      );
      final path = '/v1/me/message-cards/${welcome['id']}';
      final asset =
          '/v1/media/$media?parent=card&parent_id=${welcome['id']}&variant=full';
      expect(await member.photoBytes(asset), bytes);
      await expectLater(
        stranger.community(path),
        throwsA(isA<MembershipFailure>()),
      );
      await expectLater(
        other.photoBytes(asset),
        throwsA(isA<MembershipFailure>()),
      );
      await write(artist, '$studio/${greeting['id']}', 'PATCH', {
        'action': 'withdraw',
      }, revision: 2);
      await expectLater(
        member.community(path),
        throwsA(isA<MembershipFailure>()),
      );
      await expectLater(
        member.photoBytes(asset),
        throwsA(isA<MembershipFailure>()),
      );
      await write(artist, '$studio/${badge['id']}', 'PATCH', {
        'action': 'withdraw',
      }, revision: 2);
      expect(
        (await stranger.community('/v1/posts/${post['id']}'))['badge'],
        isNull,
      );
    } finally {
      for (final account in [artist, member, stranger, other]) {
        account.dispose();
      }
    }
  }, skip: !const bool.fromEnvironment('DEV12_LOCAL'));
}
