// just_audio's stream API keeps the certificate check in Dart for device tests.
// ignore_for_file: experimental_member_use

import 'dart:io';

import 'package:just_audio/just_audio.dart';

import '../membership/gateway.dart';

/// AVFoundation reads the local player proxy while Dart verifies the relay TLS.
class DeviceAudioSource extends StreamAudioSource {
  DeviceAudioSource(this._connection, this._client, this._allowed);

  final AudioConnection _connection;
  final HttpClient _client;
  final bool Function() _allowed;

  @override
  Future<StreamAudioResponse> request([int? start, int? end]) async {
    if (!_allowed()) throw const FormatException('Audio session expired');
    HttpClientRequest? request;
    HttpClientResponse? response;
    try {
      final outgoing = await _client.getUrl(_connection.uri);
      request = outgoing;
      if (!_allowed()) throw const FormatException('Audio session expired');
      outgoing.followRedirects = false;
      _connection.headers.forEach(outgoing.headers.set);
      if (start != null) {
        outgoing.headers.set(
          'range',
          'bytes=$start-${end == null ? '' : end - 1}',
        );
      }
      final incoming = await outgoing.close().timeout(
        const Duration(seconds: 8),
      );
      response = incoming;
      final length = incoming.contentLength;
      var total = length;
      if (start != null) {
        final range = RegExp(r'^bytes (\d+)-(\d+)/(\d+)$')
            .firstMatch(incoming.headers.value('content-range') ?? '');
        total = int.tryParse(range?.group(3) ?? '') ?? -1;
        if (range?.group(1) != '$start' ||
            range?.group(2) != '${start + length - 1}' ||
            start + length > total ||
            end != null && start + length > end) {
          throw const FormatException('Invalid audio range');
        }
      }
      if (incoming.statusCode != (start == null ? 200 : 206) ||
          incoming.headers.contentType?.mimeType != 'audio/mp4' ||
          length <= 0 ||
          total > 25 * 1024 * 1024 ||
          !_allowed()) {
        throw const FormatException('Invalid audio response');
      }
      return StreamAudioResponse(
        sourceLength: total,
        contentLength: length,
        offset: start,
        contentType: 'audio/mp4',
        stream: _read(incoming),
      );
    } on Object {
      if (response == null) {
        request?.abort();
      } else {
        await response.listen(null).cancel();
      }
      throw const FormatException('Audio relay unavailable');
    }
  }

  Stream<List<int>> _read(HttpClientResponse response) async* {
    await for (final chunk in response.timeout(const Duration(seconds: 15))) {
      if (!_allowed()) return;
      yield chunk;
    }
  }
}
