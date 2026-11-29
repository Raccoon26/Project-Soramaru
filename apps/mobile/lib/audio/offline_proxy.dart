import 'dart:async';
import 'dart:io';

import 'offline_rights.dart';
import 'offline_storage.dart';

class OfflineAudioProxy {
  HttpServer? _server;
  int _epoch = 0;

  Future<Uri> start(
    OfflineStorage storage,
    OfflineLease lease,
    bool Function() permit,
  ) async {
    await close();
    final epoch = _epoch;
    final server = await HttpServer.bind(
      InternetAddress.loopbackIPv4,
      0,
      shared: false,
    );
    if (_epoch != epoch || !permit()) {
      await server.close(force: true);
      throw StateError('Offline playback expired');
    }
    _server = server;
    final capability = '/${offlineRandom()}/audio.m4a';
    final host = '127.0.0.1:${server.port}';
    var readers = 0;
    server.listen((req) async {
      final reply = req.response;
      unawaited(
        reply.done.then<void>((_) {}, onError: (Object _, StackTrace _) {}),
      );
      bool allowed() => _epoch == epoch && permit();
      if (req.headers.value('host') != host ||
          req.uri.path != capability ||
          req.uri.hasQuery ||
          !allowed()) {
        reply.statusCode = 404;
        await reply.close();
        return;
      }
      if (!['GET', 'HEAD'].contains(req.method) || readers >= 2) {
        reply.statusCode = readers >= 2 ? 429 : 405;
        await reply.close();
        return;
      }
      final size = lease.bytes;
      final range = req.headers.value('range');
      final bounds = range == null ? (0, size) : _range(range, size);
      reply.headers.set('accept-ranges', 'bytes');
      reply.headers.set('cache-control', 'private, no-store');
      if (bounds == null) {
        reply.statusCode = 416;
        reply.headers.set('content-range', 'bytes */$size');
        await reply.close();
        return;
      }
      final (start, end) = bounds;
      if (range != null) {
        reply.statusCode = 206;
        reply.headers.set('content-range', 'bytes $start-${end - 1}/$size');
      }
      reply.headers.contentType = ContentType('audio', 'mp4');
      reply.headers.contentLength = end - start;
      readers++;
      try {
        if (req.method == 'GET') {
          await reply.addStream(
            storage.read(lease, start, end, allowed: allowed),
          );
        }
      } on Object {
        // Abort a response on revocation, AEAD failure, or interrupted playback.
        try {
          final socket = await reply.detachSocket(writeHeaders: false);
          socket.destroy();
        } on Object {
          await server.close(force: true);
        }
      } finally {
        readers--;
        await reply.close().catchError((Object _) => reply);
      }
    });
    return Uri(
      scheme: 'http',
      host: '127.0.0.1',
      port: server.port,
      path: capability,
    );
  }

  Future<void> close() async {
    _epoch++;
    final server = _server;
    _server = null;
    await server?.close(force: true);
  }

  (int, int)? _range(String header, int size) {
    final match = RegExp(r'^bytes=(\d{0,10})-(\d{0,10})$').firstMatch(header);
    if (match == null || match[1]!.isEmpty && match[2]!.isEmpty) return null;
    final start = int.tryParse(match[1]!);
    final end = int.tryParse(match[2]!);
    if (start == null) {
      if (end == null || end == 0) return null;
      return ((size - end).clamp(0, size - 1), size);
    }
    final stop = end == null ? size : (end + 1).clamp(0, size);
    return start < stop ? (start, stop) : null;
  }
}
