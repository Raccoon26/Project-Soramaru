import 'dart:async';
import 'dart:io';
import 'dart:typed_data' show BytesBuilder;

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:just_audio/just_audio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import '../audio/playback.dart';
import '../community/discovery.dart' show discoveryId;
import '../community/drafts.dart';
import '../membership/controller.dart';
import '../membership/gateway.dart';
import '../network/api_client.dart';
import '../photos/processing.dart';
import '../ui/design.dart';
import 'vault.dart';

const studioChannel = MethodChannel('dev.soramaru/studio-audio');
const labels = {
  'word': '今日のヒトコト',
  'voice': 'VOICE',
  'radio': 'RADIO',
  'post': '公式投稿',
  'notice': 'お知らせ',
  'gallery': '写真アルバム',
};

DateTime jstTime(int milliseconds) => DateTime.fromMillisecondsSinceEpoch(
  milliseconds,
  isUtc: true,
).add(const Duration(hours: 9));
String jstDay(int milliseconds) =>
    jstTime(milliseconds).toIso8601String().substring(0, 10);
int utcFromJst(int year, int month, int day, int hour, int minute) =>
    DateTime.utc(year, month, day, hour - 9, minute).millisecondsSinceEpoch;

class OfficialStudio extends StatefulWidget {
  const OfficialStudio(
    this.member,
    this.vault,
    this.audio, {
    super.key,
    required this.history,
  });
  final MembershipController member;
  final StudioVault vault;
  final AudioPlayback? audio;
  final bool history;

  @override
  State<OfficialStudio> createState() => _OfficialStudioState();
}

class _OfficialStudioState extends State<OfficialStudio> {
  late Future<({Json access, List<Json> entries, List<Json> local})> _data =
      _load();
  bool _startingWeek = false;

  Future<({Json access, List<Json> entries, List<Json> local})> _load() async {
    final member = widget.member, owner = member.memberId;
    if (owner == null) throw const MembershipFailure('access_denied');
    final access = await member.community('/v1/official/access');
    if (member.memberId != owner) {
      throw const MembershipFailure('access_denied');
    }
    final caps = (access['capabilities'] as List?) ?? [];
    if (caps.isEmpty) {
      return (access: access, entries: <Json>[], local: <Json>[]);
    }
    final values = await Future.wait([
      member.community('/v1/official/publications'),
      widget.vault.list(owner),
    ]);
    if (member.memberId != owner) {
      throw const MembershipFailure('access_denied');
    }
    final remote = ((values[0] as Json)['items'] as List)
        .whereType<Json>()
        .toList();
    return (access: access, entries: remote, local: values[1] as List<Json>);
  }

  Future<void> _open(Json row, List<Json> caps) async {
    final identity = row['identityId'], kind = row['kind'];
    if (!caps.any((cap) => cap['id'] == identity && cap['kind'] == kind)) {
      return;
    }
    if (row['version'] is int && !row.containsKey('assets')) {
      try {
        row = await widget.member.community(
          '/v1/official/publications/${row['id']}',
        );
      } on MembershipFailure catch (error) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(error.message)));
        }
        return;
      }
    }
    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => StudioEditor(
          widget.member,
          widget.vault,
          widget.audio,
          row,
          mayDownload: caps.any(
            (cap) => cap['id'] == identity && cap['kind'] == 'download',
          ),
        ),
      ),
    );
    if (mounted) setState(() => _data = _load());
  }

  Future<void> _week(String identity, Iterable<Json> entries) async {
    final owner = widget.member.memberId;
    if (owner == null || _startingWeek) return;
    _startingWeek = true;
    final now = DateTime.now().millisecondsSinceEpoch, today = jstTime(now);
    final occupied = entries
        .where((row) => row['kind'] == 'word' && row['state'] != 'cancelled')
        .map((row) => row['wordDate'])
        .toSet();
    try {
      for (var day = 1; day <= 7; day++) {
        if (widget.member.memberId != owner) return;
        final publishAt = utcFromJst(
          today.year,
          today.month,
          today.day + day,
          8,
          0,
        );
        final date = jstDay(publishAt);
        if (occupied.contains(date)) continue;
        final id = discoveryId();
        await widget.vault.save(owner, id, {
          'id': id,
          'kind': 'word',
          'identityId': identity,
          'state': 'draft',
          'publishAt': publishAt,
          'wordDate': date,
        });
      }
    } on Object {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('一部の下書きは保存できませんでした。')));
      }
    } finally {
      _startingWeek = false;
      if (mounted) setState(() => _data = _load());
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _data,
    builder: (context, waiting) {
      if (waiting.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      final result = waiting.data;
      if (result == null) {
        return Center(
          child: TextButton(
            onPressed: () => setState(() => _data = _load()),
            child: const Text('読み込めませんでした。再試行'),
          ),
        );
      }
      final caps = (result.access['capabilities'] as List)
          .whereType<Json>()
          .toList();
      if (caps.isEmpty) return const Center(child: Text('公式投稿の権限がありません。'));
      final pool = result.access['storage'] as Json?;
      final local = {for (final row in result.local) row['id']: row};
      final entries = {
        for (final row in result.entries) row['id']: row,
        ...local,
      };
      final now = DateTime.now().millisecondsSinceEpoch;
      return RefreshIndicator(
        onRefresh: () async {
          final next = _load();
          setState(() => _data = next);
          await next;
        },
        child: ListView(
          padding: const EdgeInsets.all(Space.edge),
          children: [
            if (pool != null)
              Text(
                '公式メディアの使用量  ${((pool['used'] as int) / 1000000).toStringAsFixed(1)} MB / ${(pool['limit'] as int) ~/ 1000000} MB',
              ),
            if (!widget.history) ...[
              const SizedBox(height: Space.gap),
              for (final cap in caps)
                if (labels.containsKey(cap['kind']))
                  ListTile(
                    leading: const Icon(Icons.add_circle_outline),
                    title: Text('${labels[cap['kind']]}を作成'),
                    onTap: () => _open({
                      'id': discoveryId(),
                      'kind': cap['kind'],
                      'identityId': cap['id'],
                      'state': 'draft',
                    }, caps),
                  ),
              if (caps.where((cap) => cap['kind'] == 'word').firstOrNull
                  case final word?)
                TextButton.icon(
                  onPressed: () => _week(word['id'] as String, entries.values),
                  icon: const Icon(Icons.calendar_view_week),
                  label: const Text('翌日から7日分の下書きを用意'),
                ),
            ],
            const Divider(),
            const Text('下書き・公開予定・公開履歴'),
            if (entries.isEmpty) const Text('まだ投稿はありません。'),
            for (final row in entries.values)
              if (caps.any(
                (cap) =>
                    cap['id'] == row['identityId'] &&
                    cap['kind'] == row['kind'],
              ))
                ListTile(
                  title: Text(
                    (row['title'] as String?)?.isNotEmpty == true
                        ? row['title'] as String
                        : labels[row['kind']] ?? '投稿',
                  ),
                  subtitle: Text(switch (row['state']) {
                    'released' when (row['publishAt'] as int? ?? 0) > now =>
                      '${jstTime(row['publishAt'] as int).toIso8601String().substring(0, 16).replaceFirst('T', ' ')} JST  公開予定',
                    'released' => '公開済み',
                    'withdrawn' => '公開終了',
                    'cancelled' => '取り消し済み',
                    _ => '下書き',
                  }),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _open(row, caps),
                ),
          ],
        ),
      );
    },
  );
}

class StudioEditor extends StatefulWidget {
  const StudioEditor(
    this.member,
    this.vault,
    this.sharedAudio,
    this.initial, {
    super.key,
    required this.mayDownload,
  });
  final MembershipController member;
  final StudioVault vault;
  final AudioPlayback? sharedAudio;
  final Json initial;
  final bool mayDownload;
  @override
  State<StudioEditor> createState() => _StudioEditorState();
}

class _StudioEditorState extends State<StudioEditor>
    with WidgetsBindingObserver {
  late final String owner = widget.member.memberId!;
  late final String id = widget.initial['id'] as String,
      kind = widget.initial['kind'] as String;
  late final String identity = widget.initial['identityId'] as String;
  late final title = TextEditingController(
    text: widget.initial['title'] as String? ?? '',
  );
  late final description = TextEditingController(
    text: widget.initial['description'] as String? ?? '',
  );
  late final link = TextEditingController(
    text: widget.initial['link'] as String? ?? '',
  );
  late final tags = TextEditingController(
    text: ((widget.initial['tags'] as List?) ?? []).join(' '),
  );
  late final List<Json> assets = ((widget.initial['assets'] as List?) ?? [])
      .whereType<Json>()
      .map(Map<String, Object?>.of)
      .toList();
  late List<Json> remoteTracks = ((widget.initial['tracks'] as List?) ?? [])
      .whereType<Json>()
      .toList();
  late List<String> remotePhotos = ((widget.initial['photos'] as List?) ?? [])
      .whereType<String>()
      .toList();
  late String? remoteCover = widget.initial['coverId'] as String?;
  late String? quotePost = widget.initial['quoteId'] as String?;
  late String? quoteAlbum = widget.initial['quoteAlbumId'] as String?;
  late int schedule = widget.initial['publishAt'] as int? ?? 0;
  late int revision = widget.initial['version'] as int? ?? 0;
  late String state = widget.initial['state'] as String? ?? 'draft';
  late bool download = widget.initial['download'] == true;
  late bool stream = widget.initial['stream'] != false;
  late bool important =
      widget.initial['important'] == true || widget.initial['important'] == 1;
  late int? rightsUntil = widget.initial['rightsUntil'] as int?;
  late String? mutation = widget.initial['pendingMutation'] as String?;
  late int quality = widget.initial['quality'] as int? ?? 96;
  late Json? pendingAudio = widget.initial['pendingAudio'] as Json?;
  late String? replacement = widget.initial['replacement'] as String?;
  String? recordingReplacement;
  bool busy = false, recording = false, paused = false, previewing = false;
  int milliseconds = 0;
  double level = 0, progress = 0;
  String? notice;
  Timer? meter, autosave;
  TransferCancel? transfer;
  AudioPlayer? preview;
  File? temporaryPreview;
  bool _disposed = false;
  bool _removed = false;

  bool get hasAudio => kind == 'word' || kind == 'voice' || kind == 'radio';
  bool get coverAsset => hasAudio || kind == 'notice';
  bool get canEdit => state == 'draft' || state == 'released';
  int get maxDuration => switch (kind) {
    'word' => 120000,
    'voice' => 600000,
    _ => 1440000,
  };
  int get itemLimit => switch (kind) {
    'word' => 1,
    'voice' => 10,
    'radio' => 20,
    'post' => 10,
    _ => 30,
  };
  String get path => '/v1/official/publications/$id';
  int get now => DateTime.now().millisecondsSinceEpoch;
  bool get accountMatches =>
      !_disposed &&
      widget.member.phase == MemberPhase.active &&
      widget.member.memberId == owner;

  @override
  void initState() {
    super.initState();
    // Evaluate when the route is created so an account switch cannot change the owner.
    final initialOwner = owner;
    if (initialOwner.isEmpty) return;
    WidgetsBinding.instance.addObserver(this);
    widget.member.addListener(_accountChanged);
    title.addListener(_queueSave);
    description.addListener(_queueSave);
    link.addListener(_queueSave);
    tags.addListener(_queueSave);
  }

  void _accountChanged() {
    if (accountMatches) return;
    transfer?.cancel();
    meter?.cancel();
    autosave?.cancel();
    unawaited(_stopPreview());
    unawaited(
      studioChannel.invokeMethod<void>('discard').catchError((Object _) {}),
    );
    if (mounted) {
      setState(() {
        recording = false;
        paused = false;
        notice = 'ログイン状態が変わりました。';
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState value) {
    if (value == AppLifecycleState.inactive ||
        value == AppLifecycleState.resumed) {
      return;
    }
    if (recording && !paused) {
      unawaited(
        studioChannel.invokeMethod<void>('pause').catchError((Object _) {}),
      );
      if (mounted) setState(() => paused = true);
    }
    unawaited(_stopPreview());
    unawaited(_save().catchError((Object _) {}));
  }

  Json _publication() => {
    'title': title.text.trim().isEmpty && kind == 'word'
        ? '今日のヒトコト ${jstDay(schedule == 0 ? now : schedule)}'
        : title.text,
    'description': description.text,
    if (hasAudio) ...{
      'stream': stream,
      'download': download,
      'rightsUntil': rightsUntil,
    },
    if (kind == 'notice') 'link': link.text,
    if (kind == 'notice' || kind == 'post') 'important': important,
    if (kind == 'post')
      'tags': tags.text
          .trim()
          .split(RegExp(r'[\s、,]+'))
          .where((value) => value.isNotEmpty)
          .toList(),
    if (kind == 'post') ...{'quoteId': quotePost, 'quoteAlbumId': quoteAlbum},
    'publishAt': schedule,
    if (kind == 'word') 'wordDate': jstDay(schedule == 0 ? now : schedule),
    'tracks': remoteTracks,
    'photos': remotePhotos,
    'coverId': remoteCover,
  };

  Future<void> _save() async {
    if (!accountMatches || _removed) return;
    await widget.vault.save(owner, id, {
      'id': id,
      'kind': kind,
      'identityId': identity,
      'state': state,
      'version': revision,
      ..._publication(),
      'quality': quality,
      'assets': assets,
      'pendingAudio': pendingAudio,
      'replacement': replacement,
      'pendingMutation': mutation,
    });
  }

  void _queueSave() {
    autosave?.cancel();
    autosave = Timer(
      const Duration(milliseconds: 500),
      () => unawaited(_save().catchError((Object _) {})),
    );
  }

  Future<void> _action(Future<void> Function() operation) async {
    if (busy || !accountMatches) return;
    setState(() {
      busy = true;
      notice = null;
      progress = 0;
    });
    try {
      await operation();
    } on PlatformException catch (error) {
      if (mounted) {
        setState(
          () => notice = error.code == 'microphone_denied'
              ? 'マイクの使用を許可してください。端末の設定から変更できます。'
              : '音声を処理できませんでした。別のファイルでお試しください。',
        );
      }
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => notice = error.message);
    } on Object {
      if (mounted) setState(() => notice = '処理できませんでした。下書きを確認してもう一度お試しください。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _record([String? replace]) => _action(() async {
    await _stopPreview();
    await widget.sharedAudio?.close();
    if (!accountMatches) return;
    if (replace == null &&
        assets.where((asset) => asset['purpose'] == 'audio').length +
                remoteTracks.length >=
            itemLimit) {
      throw const FormatException('Track limit');
    }
    await studioChannel.invokeMethod<void>('start', {
      'quality': quality,
      'limitMs': maxDuration,
    });
    if (!accountMatches) {
      await studioChannel.invokeMethod<void>('discard');
      return;
    }
    setState(() {
      recording = true;
      recordingReplacement = replace;
      paused = false;
      milliseconds = 0;
      level = 0;
    });
    meter?.cancel();
    meter = Timer.periodic(
      const Duration(milliseconds: 250),
      (_) => unawaited(_meter()),
    );
  });

  bool meterBusy = false;
  Future<void> _meter() async {
    if (meterBusy || !mounted || !recording) return;
    meterBusy = true;
    try {
      final result = await studioChannel.invokeMapMethod<String, Object?>(
        'meter',
      );
      if (!mounted || !recording) return;
      setState(() {
        milliseconds = result?['durationMs'] as int? ?? milliseconds;
        level = ((result?['level'] as num?)?.toDouble() ?? 0).clamp(0, 1);
      });
      if (milliseconds >= maxDuration - 500 && !busy) unawaited(_stop());
    } on PlatformException {
      meter?.cancel();
      if (mounted && recording) {
        setState(() {
          recording = false;
          paused = false;
          notice = '録音を続けられませんでした。マイクと空き容量をご確認ください。';
        });
      }
      await studioChannel
          .invokeMethod<void>('discard')
          .catchError((Object _) {});
    } finally {
      meterBusy = false;
    }
  }

  Future<void> _toggle() => _action(() async {
    await studioChannel.invokeMethod<void>(paused ? 'resume' : 'pause');
    if (mounted) setState(() => paused = !paused);
  });

  Future<void> _stop() => _action(() async {
    meter?.cancel();
    final Map<String, Object?>? data;
    try {
      data = await studioChannel.invokeMapMethod<String, Object?>('stop');
    } finally {
      if (mounted) {
        setState(() {
          recording = false;
          paused = false;
        });
      }
    }
    if (data == null) return;
    final source = File(data['path'] as String);
    try {
      if (accountMatches) {
        final duration = data['durationMs'] as int;
        if (duration < 250 || duration > maxDuration) {
          throw const FormatException('Recording duration');
        }
        final candidate = await _seal(source, 'audio', duration, add: false);
        if (mounted && accountMatches) {
          setState(() {
            pendingAudio = candidate;
            replacement = recordingReplacement;
          });
        } else {
          await widget.vault.remove(owner, candidate['file'] as String);
        }
      }
    } finally {
      if (await source.exists()) await source.delete();
    }
    await _save();
  });

  Future<void> _cancelRecording() => _action(() async {
    meter?.cancel();
    await studioChannel.invokeMethod<void>('discard');
    if (!mounted) return;
    setState(() {
      recording = false;
      paused = false;
      recordingReplacement = null;
    });
  });

  Future<void> _chooseRecording({required bool keep}) => _action(() async {
    final candidate = pendingAudio;
    if (candidate == null) return;
    await _stopPreview();
    if (!accountMatches || !mounted) return;
    final prior = replacement == null
        ? null
        : assets.where((item) => item['file'] == replacement).firstOrNull;
    final existing = replacement == null
        ? null
        : remoteTracks
              .where((item) => item['mediaId'] == replacement)
              .firstOrNull;
    final oldAssets = List<Json>.of(assets),
        oldTracks = List<Json>.of(remoteTracks);
    final oldReplacement = replacement;
    setState(() {
      if (keep) {
        if (prior == null) {
          assets.add(candidate);
        } else {
          assets[assets.indexOf(prior)] = candidate;
        }
        if (existing != null) remoteTracks.remove(existing);
        candidate['title'] =
            prior?['title'] ?? existing?['title'] ?? candidate['title'];
      }
      pendingAudio = null;
      replacement = null;
    });
    try {
      await _save();
    } on Object {
      if (mounted) {
        setState(() {
          assets
            ..clear()
            ..addAll(oldAssets);
          remoteTracks = oldTracks;
          pendingAudio = candidate;
          replacement = oldReplacement;
        });
      }
      rethrow;
    }
    final discarded = keep ? prior : candidate;
    if (discarded != null) {
      await widget.vault.remove(owner, discarded['file'] as String);
    }
  });

  Future<Json> _seal(
    File file,
    String purpose,
    int duration, {
    String? variant,
    bool add = true,
  }) async {
    final key = discoveryId();
    final sealed = await widget.vault.seal(owner, key, file);
    final asset = {
      ...sealed,
      'purpose': purpose,
      'durationMs': duration,
      'quality': quality,
      'request': draftId(),
      'title':
          'トラック ${assets.where((asset) => asset['purpose'] == 'audio').length + remoteTracks.length + 1}',
      'variant': variant,
    };
    if (!accountMatches) {
      await widget.vault.remove(owner, key);
      throw const MembershipFailure('cancelled');
    }
    if (add && mounted) setState(() => assets.add(asset));
    return asset;
  }

  Future<void> _pickAudio() => _action(() async {
    await _stopPreview();
    await widget.sharedAudio?.close();
    final data =
        await studioChannel.invokeListMethod<Object?>('pick', {
          'quality': quality,
          'limitMs': kind == 'radio' ? 5400000 : maxDuration,
        }) ??
        [];
    final parts = data
        .whereType<Map>()
        .map((value) => value.cast<String, Object?>())
        .toList();
    try {
      if (assets.where((asset) => asset['purpose'] == 'audio').length +
              parts.length +
              remoteTracks.length >
          itemLimit) {
        throw const FormatException('Track limit');
      }
      for (final part in parts) {
        if (!accountMatches) break;
        await _seal(
          File(part['path'] as String),
          'audio',
          part['durationMs'] as int,
        );
        await _save();
      }
    } finally {
      for (final part in parts) {
        final file = File(part['path'] as String);
        if (await file.exists()) await file.delete();
      }
    }
  });

  Future<void> _pickImage(ImageSource source) => _action(() async {
    final purpose = kind == 'post' ? 'post' : 'gallery';
    final count =
        assets.where((asset) => asset['purpose'] == purpose).length +
        (coverAsset ? (remoteCover == null ? 0 : 1) : remotePhotos.length);
    if (count >= (coverAsset ? 1 : itemLimit)) {
      throw const FormatException('Photo limit');
    }
    final picker = ImagePicker();
    final remaining = (coverAsset ? 1 : itemLimit) - count;
    final chosen = source == ImageSource.gallery && !coverAsset
        ? await picker.pickMultiImage(
            limit: remaining,
            requestFullMetadata: false,
          )
        : [?await picker.pickImage(source: source, requestFullMetadata: false)];
    if (chosen.length > remaining) throw const FormatException('Photo limit');
    for (final input in chosen) {
      if (!accountMatches) break;
      await _sealPhoto(input, purpose);
      await _save();
    }
  });

  Future<void> _sealPhoto(XFile chosen, String purpose) async {
    final photo = await processPicked(chosen);
    final tmp = await getTemporaryDirectory();
    final file = File('${tmp.path}/${discoveryId()}.jpg');
    try {
      await file.writeAsBytes(photo.full);
      final large = await _seal(file, purpose, 0);
      await file.writeAsBytes(photo.thumb);
      await _seal(file, 'thumbnail', 0, variant: large['file'] as String);
    } finally {
      if (await file.exists()) await file.delete();
    }
  }

  Future<void> _pickQuote({required bool album}) => _action(() async {
    final result = await widget.member.community(
      album ? '/v1/gallery?limit=20' : '/v1/posts?limit=20',
    );
    if (!mounted || !accountMatches) return;
    final rows = (result['items'] as List).whereType<Json>();
    final selected = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: ListView(
          children: [
            if (rows.isEmpty) const ListTile(title: Text('引用できる項目はありません。')),
            for (final row in rows)
              if (row['id'] != id)
                ListTile(
                  title: Text(
                    (row[album ? 'title' : 'body'] as String?) ?? '',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  onTap: () => Navigator.pop(sheet, row['id'] as String),
                ),
          ],
        ),
      ),
    );
    if (selected == null || !mounted) return;
    setState(() {
      quotePost = album ? null : selected;
      quoteAlbum = album ? selected : null;
    });
    await _save();
  });

  Future<void> _stopPreview() async {
    final current = preview;
    preview = null;
    previewing = false;
    await current?.dispose();
    final file = temporaryPreview;
    temporaryPreview = null;
    if (file != null && await file.exists()) await file.delete();
    if (mounted) setState(() {});
  }

  Future<void> _viewPhoto(Json asset) async {
    final thumbnail = assets
        .where((item) => item['variant'] == asset['file'])
        .firstOrNull;
    final source = thumbnail ?? asset;
    final bytes = BytesBuilder(copy: false);
    await for (final part in widget.vault.read(
      owner,
      source['file'] as String,
      source['bytes'] as int,
    )) {
      bytes.add(part);
    }
    if (!mounted || !accountMatches) return;
    final photoBytes = bytes.takeBytes();
    await showDialog<void>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('写真のプレビュー'),
        content: Image.memory(photoBytes, fit: BoxFit.contain),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('閉じる'),
          ),
        ],
      ),
    );
  }

  Future<void> _listen(Json asset) => _action(() async {
    if (recording) return;
    await _stopPreview();
    await widget.sharedAudio?.close();
    if (!accountMatches) return;
    final tmp = await getTemporaryDirectory();
    final file = File('${tmp.path}/${discoveryId()}.m4a');
    temporaryPreview = file;
    try {
      final writer = file.openWrite();
      try {
        await writer.addStream(
          widget.vault.read(
            owner,
            asset['file'] as String,
            asset['bytes'] as int,
          ),
        );
      } finally {
        await writer.close();
      }
      if (!accountMatches || !mounted) {
        await _stopPreview();
        return;
      }
      final player = AudioPlayer();
      preview = player;
      await player.setFilePath(file.path);
      if (!mounted || !accountMatches) {
        await _stopPreview();
        return;
      }
      setState(() => previewing = true);
      _playPreview(player);
    } on Object {
      await _stopPreview();
      rethrow;
    }
  });

  void _playPreview(AudioPlayer player) {
    unawaited(
      player.play().catchError((Object _) async {
        if (!identical(preview, player)) return;
        await _stopPreview();
        if (mounted) setState(() => notice = '試聴できませんでした。');
      }),
    );
  }

  Widget _previewControls(AudioPlayer player) {
    final duration = player.duration?.inMilliseconds ?? 0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        StreamBuilder<Duration>(
          stream: player.positionStream,
          initialData: player.position,
          builder: (_, position) => Semantics(
            label: '試聴の再生位置',
            child: Slider(
              max: duration > 0 ? duration.toDouble() : 1,
              value: (position.data?.inMilliseconds ?? 0)
                  .clamp(0, duration)
                  .toDouble(),
              onChanged: duration > 0
                  ? (value) => unawaited(
                      player
                          .seek(Duration(milliseconds: value.round()))
                          .catchError((Object _) {}),
                    )
                  : null,
            ),
          ),
        ),
        Wrap(
          children: [
            StreamBuilder<PlayerState>(
              stream: player.playerStateStream,
              initialData: player.playerState,
              builder: (_, snapshot) {
                final completed =
                    snapshot.data?.processingState == ProcessingState.completed;
                final playing = snapshot.data?.playing == true && !completed;
                return TextButton(
                  onPressed: () async {
                    if (playing) {
                      await player.pause();
                    } else {
                      if (completed) await player.seek(Duration.zero);
                      if (identical(preview, player)) _playPreview(player);
                    }
                  },
                  child: Text(playing ? '試聴を一時停止' : '試聴を再生'),
                );
              },
            ),
            TextButton(onPressed: _stopPreview, child: const Text('試聴を閉じる')),
          ],
        ),
      ],
    );
  }

  Future<void> _removeAsset(Json asset) => _action(() async {
    await _stopPreview();
    final matches = assets
        .where(
          (value) =>
              identical(value, asset) || value['variant'] == asset['file'],
        )
        .toList();
    for (final value in matches) {
      final media = value['mediaId'];
      if (media is String) {
        try {
          await widget.member.community(
            '$path/uploads/$media',
            method: 'DELETE',
          );
        } on MembershipFailure catch (error) {
          if (error.status != 404 && error.status != 409) rethrow;
        }
      }
      await widget.vault.remove(owner, value['file'] as String);
    }
    if (mounted) setState(() => assets.removeWhere(matches.contains));
    await _save();
  });

  Future<void> _rename(Json asset) async {
    var value = asset['title'] as String;
    final changed = await showDialog<String>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('トラック名'),
        content: TextFormField(
          initialValue: value,
          maxLength: 120,
          onChanged: (next) => value = next,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('キャンセル'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialog, value),
            child: const Text('保存'),
          ),
        ],
      ),
    );
    if (changed == null || !mounted) return;
    setState(() => asset['title'] = changed);
    await _save();
  }

  Future<void> _move(Json asset, int direction) async {
    final peers = assets
        .where((item) => item['purpose'] == asset['purpose'])
        .toList();
    final next = peers.indexOf(asset) + direction;
    if (next < 0 || next >= peers.length) return;
    final index = assets.indexOf(asset);
    final target = assets.indexOf(peers[next]);
    setState(() {
      assets[index] = assets[target];
      assets[target] = asset;
    });
    await _save();
  }

  void _changeOrder<T>(List<T> items, T item, String action) {
    final index = items.indexOf(item);
    if (index < 0) return;
    final next = index + (action == 'up' ? -1 : 1);
    if (action != 'remove' && (next < 0 || next >= items.length)) return;
    setState(() {
      items.removeAt(index);
      if (action != 'remove') items.insert(next, item);
    });
    _queueSave();
  }

  PopupMenuButton<String> _orderMenu<T>(List<T> items, T item, bool enabled) =>
      PopupMenuButton<String>(
        enabled: enabled,
        onSelected: (action) => _changeOrder(items, item, action),
        itemBuilder: (_) => const [
          PopupMenuItem(value: 'up', child: Text('前へ移動')),
          PopupMenuItem(value: 'down', child: Text('後ろへ移動')),
          PopupMenuItem(value: 'remove', child: Text('取り除く')),
        ],
      );

  Future<void> _setSchedule() async {
    final today = jstTime(now);
    final selected = await showDatePicker(
      context: context,
      initialDate: jstTime(schedule == 0 ? now : schedule),
      firstDate: DateTime(today.year, today.month, today.day),
      lastDate: today.add(const Duration(days: 179)),
    );
    if (selected == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: const TimeOfDay(hour: 8, minute: 0),
    );
    if (time == null || !mounted) return;
    final value = utcFromJst(
      selected.year,
      selected.month,
      selected.day,
      time.hour,
      time.minute,
    );
    if (value < now) {
      setState(() => notice = 'これからの日時を指定してください。');
      return;
    }
    setState(() => schedule = value);
    await _save();
  }

  Future<void> _setRightsEnd() async {
    final today = jstTime(schedule > now ? schedule : now);
    final end = await showDatePicker(
      context: context,
      initialDate: today.add(const Duration(days: 1)),
      firstDate: today,
      lastDate: today.add(const Duration(days: 365)),
    );
    if (end == null || !mounted) return;
    setState(
      () => rightsUntil = utcFromJst(end.year, end.month, end.day + 1, 0, 0),
    );
    await _save();
  }

  Future<Json> _create() async {
    if (revision > 0) return widget.member.community(path);
    final result = await widget.member.community(
      '/v1/official/publications',
      method: 'POST',
      headers: {'Idempotency-Key': id},
      body: {'id': id, 'identityId': identity, 'kind': kind},
    );
    revision = result['version'] as int;
    await _save();
    return result;
  }

  Future<String> _upload(Json asset, TransferCancel cancel) async {
    final mime = asset['purpose'] == 'audio' ? 'audio/mp4' : 'image/jpeg';
    final length = asset['bytes'] as int;
    final variant = assets
        .where((value) => value['file'] == asset['variant'])
        .firstOrNull;
    Future<Json> reserve() => widget.member.community(
      '$path/uploads',
      method: 'POST',
      headers: {'Idempotency-Key': asset['request'] as String},
      body: {
        'bytes': length,
        'sha256': asset['sha256'],
        'purpose': asset['purpose'],
        if (variant != null) 'variantId': variant['mediaId'],
      },
    );
    Json row;
    try {
      row = await reserve();
    } on MembershipFailure catch (error) {
      if (error.status != 409) rethrow;
      asset['request'] = draftId();
      await _save();
      row = await reserve();
    }
    final media = row['id'] as String;
    asset['mediaId'] = media;
    await _save();
    final route = '$path/uploads/$media';
    if (cancel.cancelled || !accountMatches) {
      throw const MembershipFailure('cancelled');
    }
    if (row['state'] == 'reserved') {
      await widget.member.studioUpload(
        '$route/body',
        mime,
        length,
        widget.vault.read(owner, asset['file'] as String, length),
        cancel,
        (value) {
          if (mounted) setState(() => progress = value);
        },
      );
    }
    if (cancel.cancelled || !accountMatches) {
      throw const MembershipFailure('cancelled');
    }
    if (!['approved', 'attached'].contains(row['state'])) {
      final completed = await widget.member.community(
        '$route/complete',
        method: 'POST',
        body: {if (mime == 'audio/mp4') 'bitrateKbps': asset['quality']},
      );
      if (!['approved', 'attached'].contains(completed['state'])) {
        throw const FormatException('Approval failed');
      }
    }
    return media;
  }

  Future<bool> _confirm(String prompt, String label) async =>
      await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: Text(prompt),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialog, false),
              child: const Text('戻る'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(dialog, true),
              child: Text(label),
            ),
          ],
        ),
      ) ??
      false;

  Future<void> _publish() async {
    if (recording || busy || !canEdit) return;
    final upcoming = schedule > now;
    final editing = state == 'released' && !upcoming;
    final label = upcoming
        ? '予約する'
        : editing
        ? '変更を保存'
        : '公開する';
    if (!await _confirm(
      upcoming
          ? 'この日時に公開しますか？'
          : editing
          ? '公開中の投稿を更新しますか？'
          : '今すぐ公開しますか？',
      label,
    )) {
      return;
    }
    await _action(() async {
      await _stopPreview();
      final remote = await _create();
      if (remote['version'] != revision && mutation == null) {
        throw const MembershipFailure('conflict', 409);
      }
      final cancel = TransferCancel();
      transfer = cancel;
      try {
        final tracks = List<Json>.of(remoteTracks),
            photos = List<String>.of(remotePhotos);
        var cover = remoteCover;
        for (final asset in [
          ...assets.where((item) => item['purpose'] != 'thumbnail'),
          ...assets.where((item) => item['purpose'] == 'thumbnail'),
        ]) {
          if (cancel.cancelled) throw const MembershipFailure('cancelled');
          final media = await _upload(asset, cancel);
          if (asset['purpose'] == 'audio') {
            tracks.add({'mediaId': media, 'title': asset['title']});
          } else if (asset['purpose'] != 'thumbnail') {
            if (coverAsset) {
              cover = media;
            } else {
              photos.add(media);
            }
          }
        }
        if (cancel.cancelled || !accountMatches) {
          throw const MembershipFailure('cancelled');
        }
        final payload = {
          ..._publication(),
          'tracks': tracks,
          'photos': photos,
          'coverId': cover,
        };
        final current = mutation ??= draftId();
        await _save();
        final published = await widget.member.community(
          editing ? path : '$path/release',
          method: editing ? 'PATCH' : 'POST',
          headers: {'If-Match': '"$revision"', 'Idempotency-Key': current},
          body: payload,
        );
        revision = published['version'] as int;
        state = published['state'] as String;
        mutation = null;
        remoteTracks = tracks;
        remotePhotos = photos;
        remoteCover = cover;
        for (final asset in assets) {
          await widget.vault.remove(owner, asset['file'] as String);
        }
        assets.clear();
        await widget.vault.discard(owner, id);
        if (mounted) {
          setState(() => notice = upcoming ? '予約を登録しました。' : '保存しました。');
        }
      } finally {
        transfer = null;
      }
    });
  }

  Future<void> _end({required bool withdraw}) async {
    final prompt = withdraw ? 'この投稿の公開を終了しますか？' : 'この下書き・予約を取り消しますか？';
    if (!await _confirm(prompt, withdraw ? '公開を終了' : '取り消す')) return;
    await _action(() async {
      final key = mutation ??= draftId();
      if (revision > 0) {
        await _save();
        await widget.member.community(
          withdraw ? '$path/withdraw' : path,
          method: withdraw ? 'POST' : 'DELETE',
          headers: {'If-Match': '"$revision"', 'Idempotency-Key': key},
        );
      }
      await _stopPreview();
      for (final asset in assets) {
        await widget.vault.remove(owner, asset['file'] as String);
      }
      if (pendingAudio case final candidate?) {
        await widget.vault.remove(owner, candidate['file'] as String);
      }
      await widget.vault.discard(owner, id);
      _removed = true;
      if (mounted) Navigator.of(context).pop();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.member.removeListener(_accountChanged);
    meter?.cancel();
    autosave?.cancel();
    unawaited(_save().catchError((Object _) {}));
    _disposed = true;
    transfer?.cancel();
    unawaited(_stopPreview());
    if (recording || busy) {
      unawaited(
        studioChannel.invokeMethod<void>('discard').catchError((Object _) {}),
      );
    }
    title.dispose();
    description.dispose();
    link.dispose();
    tags.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!accountMatches) {
      return Scaffold(
        appBar: AppBar(title: const Text('公式投稿')),
        body: const Center(child: Text('ログイン状態を確認してください。')),
      );
    }
    final enabled = !busy && !recording && canEdit && accountMatches;
    final upcoming = schedule > now;
    final editableAssets = assets.where(
      (asset) => asset['purpose'] != 'thumbnail',
    );
    final loadedAudio = editableAssets
        .where((asset) => asset['purpose'] == 'audio')
        .toList();
    final audioEnabled = enabled && pendingAudio == null;
    final seconds = milliseconds ~/ 1000;
    return Scaffold(
      appBar: AppBar(title: Text(labels[kind] ?? '公式投稿')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(Space.edge),
          children: [
            if (notice != null)
              Semantics(liveRegion: true, child: Text(notice!)),
            if (hasAudio && canEdit) ...[
              if (!recording && pendingAudio == null)
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: audioEnabled ? _record : null,
                      icon: const Icon(Icons.mic),
                      label: const Text('録音する'),
                    ),
                    OutlinedButton(
                      onPressed: audioEnabled ? _pickAudio : null,
                      child: const Text('音声ファイルを選ぶ'),
                    ),
                  ],
                )
              else if (recording) ...[
                Text(paused ? '一時停止中' : '録音中'),
                Semantics(
                  liveRegion: false,
                  label: '録音時間',
                  child: Text(
                    '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}',
                  ),
                ),
                Semantics(
                  label: 'マイク入力の大きさ',
                  child: LinearProgressIndicator(value: level),
                ),
                Text(
                  '残り ${(maxDuration - milliseconds).clamp(0, maxDuration) ~/ 1000} 秒',
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    TextButton(
                      onPressed: busy ? null : _toggle,
                      child: Text(paused ? '再開' : '一時停止'),
                    ),
                    FilledButton(
                      onPressed: busy ? null : _stop,
                      child: const Text('録音を終了'),
                    ),
                    TextButton(
                      onPressed: busy ? null : _cancelRecording,
                      child: const Text('録音をキャンセル'),
                    ),
                  ],
                ),
              ] else if (pendingAudio case final candidate?) ...[
                Text(
                  '録音した音声を確認（${(candidate['durationMs'] as int) ~/ 1000} 秒）',
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    TextButton(
                      onPressed: enabled ? () => _listen(candidate) : null,
                      child: const Text('試聴する'),
                    ),
                    FilledButton(
                      onPressed: enabled
                          ? () => _chooseRecording(keep: true)
                          : null,
                      child: const Text('この音声を使用する'),
                    ),
                    TextButton(
                      onPressed: enabled
                          ? () => _chooseRecording(keep: false)
                          : null,
                      child: const Text('この録音を取り消す'),
                    ),
                  ],
                ),
              ],
              if (previewing && preview != null) _previewControls(preview!),
              DropdownButton<int>(
                value: quality,
                items: const [
                  DropdownMenuItem(value: 96, child: Text('標準の音質')),
                  DropdownMenuItem(value: 128, child: Text('高音質')),
                ],
                onChanged: enabled
                    ? (value) {
                        setState(() => quality = value!);
                        _queueSave();
                      }
                    : null,
              ),
              if (loadedAudio.isNotEmpty)
                Text(
                  '合計 ${loadedAudio.fold<int>(0, (total, value) => total + (value['durationMs'] as int)) ~/ 1000} 秒・${(loadedAudio.fold<int>(0, (total, value) => total + (value['bytes'] as int)) / 1000000).toStringAsFixed(1)} MB',
                ),
            ],
            if (canEdit)
              Wrap(
                spacing: 8,
                children: [
                  TextButton(
                    onPressed: enabled
                        ? () => _pickImage(ImageSource.gallery)
                        : null,
                    child: Text(coverAsset ? '表紙を選ぶ' : '写真を選ぶ'),
                  ),
                  TextButton(
                    onPressed: enabled
                        ? () => _pickImage(ImageSource.camera)
                        : null,
                    child: const Text('写真を撮る'),
                  ),
                ],
              ),
            for (final asset in editableAssets)
              ListTile(
                leading: Icon(
                  asset['purpose'] == 'audio'
                      ? Icons.audiotrack
                      : Icons.image_outlined,
                ),
                title: Text(
                  asset['purpose'] == 'audio' ? asset['title'] as String : '写真',
                ),
                subtitle: Text(
                  '${((asset['bytes'] as int) / 1024).round()} KB',
                ),
                trailing: PopupMenuButton<String>(
                  enabled: asset['purpose'] == 'audio' ? audioEnabled : enabled,
                  onSelected: (value) async {
                    if (value == 'listen') await _listen(asset);
                    if (value == 'rerecord') {
                      await _record(asset['file'] as String);
                    }
                    if (value == 'view') await _action(() => _viewPhoto(asset));
                    if (value == 'rename') await _rename(asset);
                    if (value == 'up') await _move(asset, -1);
                    if (value == 'down') await _move(asset, 1);
                    if (value == 'remove') await _removeAsset(asset);
                  },
                  itemBuilder: (_) => [
                    if (asset['purpose'] == 'audio') ...const [
                      PopupMenuItem(value: 'listen', child: Text('試聴')),
                      PopupMenuItem(value: 'rerecord', child: Text('録り直す')),
                      PopupMenuItem(value: 'rename', child: Text('名前を変更')),
                    ] else
                      const PopupMenuItem(value: 'view', child: Text('プレビュー')),
                    if (asset['purpose'] == 'audio' || !coverAsset) ...const [
                      PopupMenuItem(value: 'up', child: Text('前へ移動')),
                      PopupMenuItem(value: 'down', child: Text('後ろへ移動')),
                    ],
                    const PopupMenuItem(value: 'remove', child: Text('取り除く')),
                  ],
                ),
              ),
            for (final track in remoteTracks)
              ListTile(
                title: Text(track['title'] as String),
                subtitle: TextButton(
                  onPressed: audioEnabled
                      ? () => _record(track['mediaId'] as String)
                      : null,
                  child: const Text('録り直す'),
                ),
                trailing: _orderMenu(remoteTracks, track, audioEnabled),
              ),
            for (final (index, photo) in remotePhotos.indexed)
              ListTile(
                title: Text('登録済みの写真 ${index + 1}'),
                trailing: _orderMenu(remotePhotos, photo, enabled),
              ),
            if (remoteCover != null)
              ListTile(
                title: const Text('登録済みのカバー写真'),
                trailing: IconButton(
                  tooltip: '取り除く',
                  onPressed: enabled
                      ? () {
                          setState(() => remoteCover = null);
                          _queueSave();
                        }
                      : null,
                  icon: const Icon(Icons.remove_circle_outline),
                ),
              ),
            TextField(
              controller: title,
              enabled: enabled,
              maxLength: 120,
              decoration: InputDecoration(
                labelText: kind == 'word' ? 'タイトル（空欄で日付を設定）' : 'タイトル',
              ),
            ),
            TextField(
              controller: description,
              enabled: enabled,
              maxLength: kind == 'post' ? 10000 : 2000,
              maxLines: 4,
              decoration: InputDecoration(
                labelText: kind == 'post' ? '本文' : '説明',
              ),
            ),
            if (kind == 'notice')
              TextField(
                controller: link,
                enabled: enabled,
                keyboardType: TextInputType.url,
                decoration: const InputDecoration(
                  labelText: '承認済みのチケット・グッズのリンク（任意）',
                ),
              ),
            if (kind == 'post')
              TextField(
                controller: tags,
                enabled: enabled,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: 'タグ（空白で区切り、10個まで）',
                ),
              ),
            if (kind == 'post')
              Wrap(
                spacing: 8,
                children: [
                  TextButton(
                    onPressed: enabled ? () => _pickQuote(album: false) : null,
                    child: const Text('投稿を引用'),
                  ),
                  TextButton(
                    onPressed: enabled ? () => _pickQuote(album: true) : null,
                    child: const Text('アルバムを引用'),
                  ),
                  if (quotePost != null || quoteAlbum != null)
                    TextButton(
                      onPressed: enabled
                          ? () {
                              setState(() {
                                quotePost = null;
                                quoteAlbum = null;
                              });
                              _queueSave();
                            }
                          : null,
                      child: const Text('引用を外す'),
                    ),
                ],
              ),
            if (kind == 'post' || kind == 'notice')
              SwitchListTile(
                value: important,
                title: Text(kind == 'post' ? '投稿を固定する' : '重要なお知らせ'),
                onChanged: enabled
                    ? (value) {
                        setState(() => important = value);
                        _queueSave();
                      }
                    : null,
              ),
            if (hasAudio)
              SwitchListTile(
                value: stream,
                title: const Text('再生を許可'),
                onChanged: enabled
                    ? (value) {
                        setState(() {
                          stream = value;
                          if (!value) download = false;
                        });
                        _queueSave();
                      }
                    : null,
              ),
            if (hasAudio && widget.mayDownload)
              SwitchListTile(
                value: download && stream,
                title: const Text('ダウンロードを許可'),
                onChanged: enabled && stream
                    ? (value) {
                        setState(() => download = value);
                        _queueSave();
                      }
                    : null,
              ),
            if (hasAudio)
              Wrap(
                spacing: 8,
                children: [
                  TextButton(
                    onPressed: enabled ? _setRightsEnd : null,
                    child: Text(
                      rightsUntil == null
                          ? '公開期限を設定（任意）'
                          : '${jstDay(rightsUntil! - 1)} まで公開',
                    ),
                  ),
                  if (rightsUntil != null)
                    TextButton(
                      onPressed: enabled
                          ? () {
                              setState(() => rightsUntil = null);
                              _queueSave();
                            }
                          : null,
                      child: const Text('期限を外す'),
                    ),
                ],
              ),
            if (canEdit) ...[
              if (state != 'released' || upcoming)
                TextButton.icon(
                  onPressed: enabled ? _setSchedule : null,
                  icon: const Icon(Icons.calendar_month_outlined),
                  label: Text(
                    upcoming
                        ? '${jstTime(schedule).toIso8601String().substring(0, 16).replaceFirst('T', ' ')} JST'
                        : '公開日時を予約（日本時間）',
                  ),
                ),
              if (upcoming)
                TextButton(
                  onPressed: enabled
                      ? () {
                          setState(() => schedule = 0);
                          _queueSave();
                        }
                      : null,
                  child: const Text('今すぐ公開に変更'),
                ),
              if (busy)
                LinearProgressIndicator(value: progress > 0 ? progress : null),
              if (transfer != null)
                TextButton(
                  onPressed: transfer!.cancel,
                  child: const Text('送信を中断'),
                ),
              OutlinedButton(
                onPressed: enabled
                    ? () => _action(() async {
                        await _save();
                        if (mounted) setState(() => notice = '下書きを保存しました。');
                      })
                    : null,
                child: const Text('下書きを保存'),
              ),
              FilledButton(
                onPressed: audioEnabled ? _publish : null,
                child: Text(
                  upcoming
                      ? '予約する'
                      : state == 'released'
                      ? '変更を保存'
                      : '公開する',
                ),
              ),
              TextButton(
                onPressed: enabled
                    ? () => _end(withdraw: state == 'released' && !upcoming)
                    : null,
                child: Text(
                  state == 'released' && !upcoming ? '公開を終了' : '下書き・予約を取り消す',
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
