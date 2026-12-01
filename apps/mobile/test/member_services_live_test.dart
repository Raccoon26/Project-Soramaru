import 'dart:convert';
import 'dart:io';

import 'package:bootstrap/community/discovery.dart' show discoveryId;
import 'package:bootstrap/membership/controller.dart';
import 'package:bootstrap/membership/gateway.dart';
import 'package:flutter_test/flutter_test.dart';

import 'discovery_local_test.dart' show getEmulatorVerification;
import 'membership_test.dart' show Vault;

Future<void> invokeCron(String cron) async {
  final http = HttpClient();
  try {
    final uri = Uri.http('127.0.0.1:8787', '/cdn-cgi/local/scheduled', {
      'cron': cron,
      'format': 'json',
    });
    final request = await http.getUrl(uri);
    final response = await request.close();
    final json =
        jsonDecode(await response.transform(utf8.decoder).join()) as Json;
    expect(json['outcome'], 'ok');
  } finally {
    http.close(force: true);
  }
}

void main() {
  test(
    'actual emulators deliver an inbox and delete the Firebase identity and session',
    () async {
      final cleaned = <String>[];
      final transport = LoopbackMembership('127.0.0.1');
      final a = MembershipController(
        transport,
        Vault(),
        purgeDrafts: (id) async {
          cleaned.add('drafts:$id');
        },
        purgeDownloads: (id) async {
          cleaned.add('audio:$id');
        },
      );
      final b = MembershipController(LoopbackMembership('127.0.0.1'), Vault());
      final password = 'fixture-${discoveryId()}';
      Future<String> enroll(MembershipController member, String label) async {
        final email = 'dev13-${discoveryId()}@example.invalid';
        await member.signIn(email, password, signup: true);
        await member.sendVerification();
        await member.verifyEmail(
          (await getEmulatorVerification(email))['oobCode'] as String,
        );
        await member.accept((await member.policies())['version'] as String);
        await member.edit({'nickname': label}, 1);
        return email;
      }

      final headers = {'Idempotency-Key': discoveryId()};
      final mail = await enroll(a, '合成の通知会員');
      await enroll(b, '合成の別会員');
      try {
        final post = await a.community(
          '/v1/posts',
          method: 'POST',
          body: {'body': '合成の通知確認', 'tags': <String>[]},
          headers: headers,
        );
        await b.community(
          '/v1/posts/${post['id']}/comments',
          method: 'POST',
          body: {'body': 'お知らせの動作確認'},
          headers: {'Idempotency-Key': discoveryId()},
        );
        List<Json> inbox = [];
        for (var attempt = 0; attempt < 30; attempt++) {
          await invokeCron('*/2 * * * *');
          final data = await a.community('/v1/notifications');
          inbox = (data['items'] as List).whereType<Json>().toList();
          if (inbox.any((entry) => entry['postId'] == post['id'])) break;
        }
        final notification = inbox.singleWhere(
          (entry) => entry['postId'] == post['id'],
        );
        expect(notification['kind'], 'comment.created');
        await expectLater(
          b.community('/v1/notifications/${notification['id']}'),
          throwsA(isA<MembershipFailure>()),
        );
        final noticePath = '/v1/notifications/${notification['id']}';
        final blockPath = '/v1/me/blocks/${b.memberId}';
        await a.community(blockPath, method: 'PUT');
        await expectLater(
          a.community(noticePath),
          throwsA(isA<MembershipFailure>()),
        );
        await a.community(blockPath, method: 'DELETE');
        expect(
          (await a.community(noticePath))['targetId'],
          notification['targetId'],
        );
        await a.community('/v1/notifications/read-all', method: 'PUT');
        expect((await a.community('/v1/notifications/unread'))['unread'], 0);
        final ticket = await a.community(
          '/v1/help/tickets',
          method: 'POST',
          headers: {'Idempotency-Key': discoveryId()},
          body: {
            'category': 'notification',
            'title': '合成の受付',
            'body': '問い合わせの動作確認です。',
          },
        );
        expect(ticket['state'], 'received');
        final owner = a.memberId!;
        final receipt = a.newDeletionReceipt();
        await a.deleteAccount(mail, password, receipt);
        expect(a.phase, MemberPhase.deleting);
        expect(cleaned, ['audio:$owner', 'drafts:$owner']);
        await expectLater(
          b.community('/v1/posts/${post['id']}'),
          throwsA(isA<MembershipFailure>()),
        );
        Json progress = {};
        for (var attempt = 0; attempt < 53; attempt++) {
          await invokeCron('1-59/2 * * * *');
          if (attempt % 3 != 2) continue;
          progress = await transport.api(
            '/v1/public/deletion-status',
            idToken: receipt,
          );
          if (progress['stage'] == 'completed') break;
        }
        expect(progress['stage'], 'completed');
        await expectLater(
          transport.signIn(mail, password),
          throwsA(isA<MembershipFailure>()),
        );
      } finally {
        a.dispose();
        b.dispose();
      }
    },
    skip: !const bool.fromEnvironment('DEV13_LOCAL'),
    timeout: const Timeout(Duration(minutes: 3)),
  );
}
