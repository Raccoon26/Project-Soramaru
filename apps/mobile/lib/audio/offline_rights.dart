import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter/services.dart';

import '../membership/gateway.dart';

final offlineId = RegExp(r'^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$');
Uint8List decodeOffline(String value) =>
    base64Url.decode(base64Url.normalize(value));

class OfflineLease {
  OfflineLease(this.envelope)
    : _claims = jsonDecode(
        utf8.decode(decodeOffline(envelope['payload'] as String)),
      ) as Json;

  final Json envelope;
  final Json _claims;
  String get member => _claims['member'] as String;
  String get session => _claims['session'] as String;
  String get track => _claims['trackId'] as String;
  String get content => _claims['contentId'] as String;
  String get sha => _claims['sha256'] as String;
  int get version => _claims['version'] as int;
  int get bytes => _claims['bytes'] as int;
  int get issued => _claims['issuedAt'] as int;
  int get expires => _claims['expiresAt'] as int;
  String get kid => _claims['kid'] as String;
  String get title => envelope['title'] as String;
  int get duration => envelope['durationMs'] as int;

  Future<bool> verify({
    required String memberId,
    required String sessionId,
    required String install,
    required String publicKey,
    required int now,
  }) async {
    try {
      final rightsEnd = _claims['rightsExpiresAt'] as int?;
      if (_claims['iss'] != 'soramaru-offline-local' ||
          _claims['scope'] != 'audio-download' ||
          _claims['policy'] != memberPolicyVersion ||
          member != memberId ||
          session != sessionId ||
          _claims['install'] != install ||
          ![
            member,
            session,
            track,
            content,
            _claims['mediaId'] as String,
          ].every(offlineId.hasMatch) ||
          !RegExp(r'^[0-9a-f]{64}$').hasMatch(sha) ||
          _claims['mime'] != 'audio/mp4' ||
          version < 1 ||
          bytes < 1 ||
          bytes > 25 * 1024 * 1024 ||
          expires <= now ||
          issued > now + 30000 ||
          expires <= issued ||
          expires - issued > const Duration(hours: 72).inMilliseconds ||
          (rightsEnd != null && expires > rightsEnd)) {
        return false;
      }
      final data = decodeOffline(envelope['payload'] as String);
      final signature = decodeOffline(envelope['signature'] as String);
      final public = decodeOffline(publicKey);
      if (signature.length != 64 || public.length != 32) return false;
      return await Ed25519().verify(
        data,
        signature: Signature(
          signature,
          publicKey: SimplePublicKey(public, type: KeyPairType.ed25519),
        ),
      );
    } on Object {
      return false;
    }
  }
}

class OfflineClock {
  OfflineClock(this._wall);
  final int Function() _wall;
  final Stopwatch _elapsed = Stopwatch();
  int? _server, _wallAtAnchor, _monotonicWall;
  int _last = 0;

  void acceptOnline(int now) {
    _server = now;
    _wallAtAnchor = _wall();
    _last = now;
    _startElapsed(_wallAtAnchor!);
  }

  Json? get checkpoint => _server == null
      ? null
      : {'server': _server, 'wall': _wallAtAnchor, 'last': _last};

  void restore(Json data) {
    _server = data['server'] as int;
    _wallAtAnchor = data['wall'] as int;
    _last = data['last'] as int;
    _startElapsed(_wall());
  }

  void _startElapsed(int wall) {
    _monotonicWall = wall;
    _elapsed
      ..reset()
      ..start();
  }

  int? current() {
    final server = _server, anchor = _wallAtAnchor, monotonic = _monotonicWall;
    if (server == null || anchor == null || monotonic == null) return null;
    final wall = _wall();
    final projected = server + wall - anchor;
    if (wall + 30000 < anchor ||
        projected + 30000 < _last ||
        (wall - monotonic - _elapsed.elapsedMilliseconds).abs() > 120000) {
      return null;
    }
    if (projected > _last) _last = projected;
    return _last;
  }
}
