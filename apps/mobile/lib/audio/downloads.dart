import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../membership/controller.dart';
import '../membership/gateway.dart';
import 'offline_proxy.dart';
import 'offline_rights.dart';
import 'offline_storage.dart';

enum DownloadState {
  queued,
  downloading,
  paused,
  verifying,
  ready,
  failed,
  expired,
}

class DownloadEntry {
  DownloadEntry(this.lease, this.state, this.received);
  OfflineLease lease;
  DownloadState state;
  int received;
  Json data() => {'lease': lease.envelope, 'state': state.name};
}

typedef DownloadDevice = ({bool wifi, int bytes});
final downloadsProvider = Provider<Downloads?>((ref) => null);

class Downloads extends ChangeNotifier {
  Downloads(
    this.member,
    this.storage, {
    Future<DownloadDevice> Function()? device,
    int Function()? now,
    this._securityContext,
  }) : device = device ?? _realDevice,
       clock = OfflineClock(
         now ?? (() => DateTime.now().millisecondsSinceEpoch),
       ) {
    member.addListener(_account);
    _account();
  }

  static const limits = [250 << 20, 500 << 20, 1 << 30, 2 << 30, 5 << 30];
  final MembershipController member;
  final OfflineStorage storage;
  final OfflineClock clock;
  final Future<DownloadDevice> Function() device;
  final SecurityContext? _securityContext;
  final proxy = OfflineAudioProxy();
  final _items = <String, DownloadEntry>{};
  final _keys = <String, String>{};
  final playlists = <String, Json>{};
  Future<void> _saved = Future.value();
  Future<void> _admissions = Future.value();
  Future<void>? _running;
  Future<void>? _loading;
  HttpClient? _http;
  String? _owner, _session;
  bool wifiOnly = true;
  int limit = 1 << 30;
  int? available;
  int _epoch = 0;
  bool _disposed = false;
  bool _renewing = false;
  bool _foreground = true;

  List<DownloadEntry> get items => List.unmodifiable(_items.values);
  DownloadEntry? entry(String id) => _items[id];
  String? get owner => _owner;
  bool get offline => member.phase == MemberPhase.offline;
  bool get online => member.phase == MemberPhase.active;
  int get allocated => items.fold(
    0,
    (value, item) => value + storage.diskBytes(item.lease.bytes),
  );
  int get used => items.fold(0, (value, item) => value + item.received);
  bool get canOpenOffline =>
      offline &&
      items.any(
        (entry) =>
            entry.state == DownloadState.ready && _permitted(entry.lease),
      );

  static Future<DownloadDevice> _realDevice() async {
    final data = await offlineMedium.invokeMapMethod<String, Object?>('status');
    return (
      wifi: data?['wifi'] == true,
      bytes: data?['available'] as int? ?? 0,
    );
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  bool _current(int epoch) => !_disposed && epoch == _epoch && _owner != null;

  void _account() {
    final next = online || offline ? member.offlineOwner : null;
    final session = next == null ? null : member.offlineSessionId;
    if (next == _owner && session == _session) return;
    _epoch++;
    _http?.close(force: true);
    unawaited(proxy.close());
    _owner = next;
    _session = session;
    _items.clear();
    _keys.clear();
    playlists.clear();
    if (next != null && session != null) {
      final epoch = _epoch;
      _loading = _restore(
        next,
        epoch,
      ).catchError((Object _) {}).whenComplete(_notify);
    }
    _notify();
  }

  Future<void> _restore(String owner, int epoch) async {
    final state = await storage.load(owner);
    if (!_current(epoch) || state == null) return;
    if (state['clock'] case final Json stamp) clock.restore(stamp);
    final savedLimit = state['limit'];
    limit = limits.contains(savedLimit) ? savedLimit as int : limits[2];
    wifiOnly = state['wifiOnly'] != false;
    if (state['keys'] case final Json map) {
      _keys.addAll(map.cast<String, String>());
    }
    for (final item in (state['items'] as List? ?? []).whereType<Json>().take(
      200,
    )) {
      try {
        final lease = OfflineLease(item['lease'] as Json);
        if (lease.member != owner) continue;
        final saved = await storage.received(lease);
        if (!_current(epoch)) return;
        final verified =
            saved == lease.bytes &&
            item['state'] == 'ready' &&
            await _verify(lease);
        if (!_current(epoch)) return;
        final status = verified
            ? DownloadState.ready
            : saved == lease.bytes
            ? DownloadState.expired
            : DownloadState.paused;
        _items[lease.track] = DownloadEntry(lease, status, saved);
      } on Object {
        continue;
      }
    }
    if (state['playlists'] case final Json saved) {
      playlists.addAll(saved.cast<String, Json>());
    }
    if (!_current(epoch)) return;
    await storage.reconcile(
      owner,
      _items.values.map((entry) => storage.fileName(entry.lease)).toSet(),
    );
  }

  Future<void> _persist() {
    final owner = _owner;
    if (owner == null) return Future.value();
    final epoch = _epoch;
    final snapshot = <String, Object?>{
      'clock': clock.checkpoint,
      'limit': limit,
      'wifiOnly': wifiOnly,
      'keys': Map.of(_keys),
      'items': items.map((item) => item.data()).toList(),
      'playlists': Map.of(playlists),
    };
    final next = _saved.catchError((Object _) {}).then((_) {
      if (_current(epoch)) return storage.persist(owner, snapshot);
    });
    _saved = next;
    return next;
  }

  bool _permitted(OfflineLease lease) {
    final now = clock.current();
    return now != null &&
        now < lease.expires &&
        lease.member == _owner &&
        lease.session == _session &&
        (online || offline);
  }

  Future<bool> _verify(OfflineLease lease) async {
    final key = _keys[lease.kid],
        at = clock.current(),
        session = _session,
        owner = _owner;
    if (key == null ||
        at == null ||
        session == null ||
        owner == null ||
        !_permitted(lease)) {
      return false;
    }
    return lease.verify(
      memberId: owner,
      sessionId: session,
      install: await storage.installation(),
      publicKey: key,
      now: at,
    );
  }

  Future<void> configure({bool? wifi, int? cap}) async {
    if (wifi != null) wifiOnly = wifi;
    if (cap != null && limits.contains(cap)) limit = cap;
    await _persist();
    _notify();
  }

  Future<void> measureDisk() async {
    try {
      available = (await device()).bytes;
    } on Object {
      available = null;
    }
    _notify();
  }

  Future<List<OfflineLease>> quote(List<String> ids) async {
    await _loading;
    if (!online || _owner == null) {
      throw const MembershipFailure('authentication_required');
    }
    final epoch = _epoch;
    final distinct = ids.toSet().take(200).toList();
    final results = <OfflineLease>[];
    final install = await storage.installation();
    for (var start = 0; start < distinct.length; start += 20) {
      final end = (start + 20).clamp(0, distinct.length);
      final response = await member.community(
        '/v1/audio/download-rights/renew',
        method: 'POST',
        body: {'install': install, 'trackIds': distinct.sublist(start, end)},
      );
      if (!_current(epoch)) throw const MembershipFailure('cancelled');
      final kid = response['kid'] as String,
          key = response['publicKey'] as String;
      if (_keys[kid] != null && _keys[kid] != key) {
        throw const FormatException('Conflicting offline key');
      }
      _keys[kid] = key;
      while (_keys.length > 3) {
        _keys.remove(_keys.keys.first);
      }
      clock.acceptOnline(response['serverTime'] as int);
      for (final item in (response['items'] as List).whereType<Json>()) {
        final permit = OfflineLease(item);
        if (permit.kid == kid &&
            distinct.contains(permit.track) &&
            await _verify(permit)) {
          results.add(permit);
        }
      }
    }
    return results;
  }

  bool _same(OfflineLease a, OfflineLease b) =>
      a.track == b.track && a.version == b.version && a.sha == b.sha;

  int additional(List<OfflineLease> leases) => leases.fold(0, (total, lease) {
    final old = _items[lease.track];
    return total +
        (old != null && _same(old.lease, lease)
            ? storage.diskBytes(lease.bytes) - storage.diskBytes(old.received)
            : storage.diskBytes(lease.bytes));
  });

  Future<void> enqueue(List<OfflineLease> leases) {
    final epoch = _epoch;
    final batch = List<OfflineLease>.of(leases);
    final result = _admissions.then((_) => _enqueue(batch, epoch));
    _admissions = result.catchError((Object _) {});
    return result;
  }

  Future<void> _enqueue(List<OfflineLease> leases, int epoch) async {
    await _loading;
    if (!online || !_current(epoch)) {
      throw const MembershipFailure('authentication_required');
    }
    final accepted = <String, OfflineLease>{};
    for (final lease in leases) {
      if (!await _verify(lease)) {
        throw const MembershipFailure('access_denied');
      }
      accepted[lease.track] = lease;
    }
    final disk = await device();
    if (!_current(epoch)) throw const MembershipFailure('cancelled');
    final projected = {
      for (final item in items) item.lease.track: item.lease,
      ...accepted,
    };
    var finalBytes = 0, pendingBytes = 0;
    for (final lease in projected.values) {
      final existing = _items[lease.track];
      final bytes = storage.diskBytes(lease.bytes);
      final currentBytes = existing != null && _same(existing.lease, lease)
          ? storage.diskBytes(existing.received)
          : 0;
      finalBytes += bytes;
      pendingBytes += bytes - currentBytes;
    }
    if (finalBytes > limit ||
        pendingBytes + (32 << 20) > disk.bytes ||
        projected.length > 200) {
      throw const MembershipFailure('storage_limit');
    }
    for (final lease in accepted.values) {
      if (!_current(epoch)) break;
      final prior = _items[lease.track];
      if (prior != null && _same(prior.lease, lease)) {
        prior.lease = lease;
        if (prior.state != DownloadState.ready &&
            prior.state != DownloadState.downloading &&
            prior.state != DownloadState.verifying) {
          prior.state = DownloadState.queued;
        }
        continue;
      }
      if (prior != null) {
        await pause(lease.track);
        if (!_current(epoch)) break;
        await storage.remove(prior.lease);
      }
      if (!_current(epoch)) break;
      _items[lease.track] = DownloadEntry(lease, DownloadState.queued, 0);
    }
    await _persist();
    _notify();
    _pump();
  }

  Future<void> pause(String id) async {
    final item = _items[id];
    if (item == null || item.state == DownloadState.ready) return;
    final running =
        item.state == DownloadState.downloading ||
        item.state == DownloadState.verifying;
    item.state = DownloadState.paused;
    if (running) {
      _http?.close(force: true);
      await _running;
    }
    await _persist();
    _notify();
  }

  Future<void> resume(String id) async {
    final leases = await quote([id]);
    if (leases.isEmpty) throw const MembershipFailure('access_denied');
    await enqueue(leases);
  }

  Future<void> prioritize(String id) async {
    final selected = _items[id];
    if (selected == null || selected.state != DownloadState.queued) return;
    final rest = Map<String, DownloadEntry>.of(_items)..remove(id);
    _items
      ..clear()
      ..[id] = selected
      ..addAll(rest);
    await _persist();
    _notify();
  }

  Future<void> cancelAll() async {
    final pending = items
        .where(
          (entry) =>
              entry.state != DownloadState.ready &&
              entry.state != DownloadState.expired,
        )
        .toList();
    for (final entry in pending) {
      entry.state = DownloadState.paused;
    }
    _http?.close(force: true);
    await _running;
    for (final entry in pending) {
      await remove(entry.lease.track);
    }
  }

  Future<void> remove(String id) async {
    await pause(id);
    final item = _items.remove(id);
    if (item == null) return;
    await proxy.close();
    await storage.remove(item.lease);
    await _persist();
    _notify();
  }

  void _pump() {
    if (_running != null || !_foreground || !online || _disposed) return;
    final next = _items.values
        .where((item) => item.state == DownloadState.queued)
        .firstOrNull;
    if (next == null) return;
    _running = _download(next, _epoch).catchError((Object _) {}).whenComplete(
      () {
        _running = null;
        _notify();
        _pump();
      },
    );
  }

  Future<void> _download(DownloadEntry item, int epoch) async {
    final lease = item.lease;
    bool active() =>
        _current(epoch) &&
        _foreground &&
        online &&
        _permitted(lease) &&
        (item.state == DownloadState.downloading ||
            item.state == DownloadState.verifying);
    HttpClient? client;
    try {
      item.state = DownloadState.downloading;
      final status = await device();
      available = status.bytes;
      if (!active() || wifiOnly && !status.wifi) {
        item.state = DownloadState.paused;
        return;
      }
      final start = await storage.received(lease);
      if (storage.diskBytes(lease.bytes) -
              storage.diskBytes(start) +
              (32 << 20) >
          status.bytes) {
        throw const MembershipFailure('storage_limit');
      }
      item.received = start;
      _notify();
      if (start < lease.bytes) {
        final connection = await member.audioConnection(
          lease.track,
          download: true,
        );
        if (!active()) return;
        client = HttpClient(context: _securityContext)
          ..connectionTimeout = const Duration(seconds: 8);
        _http = client;
        final request = await client.getUrl(connection.uri);
        request.followRedirects = false;
        connection.headers.forEach(request.headers.set);
        final etag = '"${lease.sha}"';
        request.headers.set('if-match', etag);
        if (start > 0) {
          request.headers.set('range', 'bytes=$start-');
          request.headers.set('if-range', etag);
        }
        final response = await request.close().timeout(
          const Duration(seconds: 10),
        );
        if (response.statusCode == 409 ||
            response.statusCode == 416 ||
            start > 0 && response.statusCode == 200) {
          await storage.remove(lease);
          item.received = 0;
          throw const FormatException('Version changed');
        }
        if ([401, 403, 404].contains(response.statusCode)) {
          await storage.remove(lease);
          item.received = 0;
          item.state = DownloadState.expired;
          unawaited(member.restore());
          return;
        }
        if (response.statusCode != (start == 0 ? 200 : 206) ||
            response.headers.value('etag') != etag ||
            response.headers.value('x-media-version') != '${lease.version}' ||
            response.headers.contentType?.mimeType != 'audio/mp4' ||
            response.contentLength != lease.bytes - start ||
            start > 0 &&
                response.headers.value('content-range') !=
                    'bytes $start-${lease.bytes - 1}/${lease.bytes}') {
          throw const FormatException('Unexpected download headers');
        }
        var lastCheck = 0;
        final guarded = response.timeout(const Duration(seconds: 15)).asyncMap((
          packet,
        ) async {
          if (wifiOnly && item.received - lastCheck >= offlineChunk) {
            lastCheck = item.received;
            if (!(await device()).wifi) {
              item.state = DownloadState.paused;
              throw const FormatException('Wi-Fi paused');
            }
          }
          return packet;
        });
        await storage.append(
          lease,
          start,
          guarded,
          active: active,
          progress: (bytes) {
            item.received = bytes;
            _notify();
          },
        );
      }
      if (!active()) return;
      item.state = DownloadState.verifying;
      _notify();
      try {
        if (!await _verify(lease) || !await storage.verifyFile(lease, active)) {
          throw const FormatException('Invalid media hash');
        }
      } on Object {
        if (active()) {
          await storage.remove(lease);
          item.received = 0;
          rethrow;
        }
        return;
      }
      if (active()) item.state = DownloadState.ready;
    } on Object {
      if (item.state == DownloadState.downloading ||
          item.state == DownloadState.verifying) {
        item.state = DownloadState.failed;
      }
    } finally {
      client?.close(force: true);
      if (identical(_http, client)) _http = null;
      if (_current(epoch)) await _persist();
    }
  }

  Future<void> renew({String? track}) async {
    await _loading;
    if (!online || _renewing) return;
    final epoch = _epoch;
    _renewing = true;
    try {
      final ids = track == null ? _items.keys.toList() : [track];
      if (ids.isEmpty) return;
      final leases = await quote(ids);
      if (!_current(epoch)) return;
      final byId = {for (final lease in leases) lease.track: lease};
      for (final id in ids) {
        final item = _items[id], next = byId[id];
        if (item == null) continue;
        if (next != null && _same(next, item.lease)) {
          item.lease = next;
          if (item.state == DownloadState.expired &&
              await storage.verifyFile(
                next,
                () => _current(epoch) && _permitted(next),
              )) {
            item.state = DownloadState.ready;
          }
        } else {
          await remove(id);
        }
      }
      await _persist();
    } finally {
      _renewing = false;
      _notify();
    }
  }

  Future<Uri?> source(String id, int version) async {
    await _loading;
    final epoch = _epoch;
    var item = _items[id];
    if (item == null ||
        item.lease.version != version ||
        item.state != DownloadState.ready) {
      return null;
    }
    if (online) {
      try {
        await renew(track: id);
      } on MembershipFailure catch (error) {
        if (error.status != 0) rethrow;
      }
      item = _items[id];
    }
    if (item == null ||
        !await _verify(item.lease) ||
        await storage.received(item.lease) != item.lease.bytes) {
      return null;
    }
    final lease = item.lease;
    if (!_current(epoch)) return null;
    await _persist();
    if (!_current(epoch) || !isPlayable(id, version)) return null;
    return proxy.start(storage, lease, () => isPlayable(id, version));
  }

  bool isPlayable(String id, int version) {
    final item = _items[id];
    return item != null &&
        item.state == DownloadState.ready &&
        item.lease.version == version &&
        _permitted(item.lease);
  }

  Future<void> cachePlaylist(Json playlist) async {
    if (playlist['owned'] != true || _owner == null) return;
    playlists[playlist['id'] as String] = playlist;
    while (playlists.length > 40) {
      playlists.remove(playlists.keys.first);
    }
    await _persist();
  }

  Future<void> forgetPlaylist(String id) async {
    playlists.remove(id);
    await _persist();
  }

  Future<void> purge(String owner) async {
    _http?.close(force: true);
    await proxy.close();
    await _running;
    await _saved.catchError((Object _) {});
    await storage.purge(owner);
  }

  void lifecycle(bool foreground) {
    _foreground = foreground;
    if (!foreground) {
      for (final item in items) {
        if (item.state == DownloadState.downloading ||
            item.state == DownloadState.verifying) {
          item.state = DownloadState.paused;
        }
      }
      _http?.close(force: true);
    } else {
      if (offline) unawaited(member.restore());
      if (online) unawaited(renew().catchError((Object _) {}));
      _pump();
    }
    unawaited(_persist().catchError((Object _) {}));
  }

  @override
  void dispose() {
    _disposed = true;
    _epoch++;
    member.removeListener(_account);
    _http?.close(force: true);
    unawaited(proxy.close());
    super.dispose();
  }
}
