import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../community/community.dart';
import '../community/discovery.dart';
import '../community/forum.dart';
import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../ui/design.dart';
import 'download_screens.dart';

Future<void> addToPlaylist(
  BuildContext context,
  Community api,
  List<String> ids,
) async {
  try {
    final owner = api.owner;
    final response = await api.read('/v1/playlists', {'limit': '50'});
    if (!context.mounted || owner != api.owner) return;
    final rows = (response['items'] as List? ?? []).whereType<Json>().toList();
    if (rows.isEmpty) {
      discoveryMessage(context, 'プレイリストを作成してください。');
      return;
    }
    final selected = await showDialog<Json>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('プレイリストに追加'),
        content: SizedBox(
          width: 400,
          child: ListView(
            shrinkWrap: true,
            children: [
              for (final row in rows)
                ListTile(
                  title: Text(row['title'] as String),
                  onTap: () => Navigator.pop(context, row),
                ),
            ],
          ),
        ),
      ),
    );
    if (selected == null || owner != api.owner) return;
    await api.write(
      '/v1/playlists/${selected['id']}/tracks',
      'POST',
      body: {'trackIds': ids},
      headers: {'if-match': '"${selected['version']}"'},
    );
    if (context.mounted) discoveryMessage(context, 'プレイリストに追加しました。');
  } on Object catch (error) {
    if (context.mounted) discoveryMessage(context, discoveryError(error));
  }
}

Future<Json?> _editPlaylist(BuildContext context, {Json? old}) async {
  final title = TextEditingController(text: old?['title'] as String?);
  final description = TextEditingController(
    text: old?['description'] as String?,
  );
  var shared = old?['visibility'] == 'members';
  try {
    return await showDialog<Json>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: Text(old == null ? '新規プレイリスト' : 'プレイリストを編集'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: title,
                  maxLength: 40,
                  decoration: const InputDecoration(labelText: 'タイトル'),
                ),
                TextField(
                  controller: description,
                  maxLength: 200,
                  decoration: const InputDecoration(labelText: '説明'),
                ),
                SwitchListTile(
                  value: shared,
                  onChanged: (value) => setState(() => shared = value),
                  title: const Text('会員に公開する'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('キャンセル'),
            ),
            TextButton(
              onPressed: () {
                if (title.text.trim().isEmpty) return;
                Navigator.pop(context, {
                  'title': title.text,
                  'description': description.text,
                  'visibility': shared ? 'members' : 'private',
                });
              },
              child: const Text('保存'),
            ),
          ],
        ),
      ),
    );
  } finally {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      title.dispose();
      description.dispose();
    });
  }
}

class PlaylistPage extends StatefulWidget {
  const PlaylistPage(this.navigation, {super.key});
  final NavigationController navigation;
  @override
  State<PlaylistPage> createState() => _PlaylistPageState();
}

class _PlaylistPageState extends State<PlaylistPage> {
  int _revision = 0;
  Community get api => widget.navigation.community!;

  Future<void> _new() async {
    final body = await _editPlaylist(context);
    if (body == null) return;
    try {
      await api.write(
        '/v1/playlists',
        'POST',
        body: {'id': discoveryId(), ...body},
      );
      if (mounted) setState(() => _revision++);
    } on Object catch (error) {
      if (mounted) discoveryMessage(context, discoveryError(error));
    }
  }

  @override
  Widget build(BuildContext context) => DiscoveryPage(
    api,
    '/v1/playlists',
    key: ValueKey(_revision),
    header: Column(
      children: [
        AudioTabs(widget.navigation, Screen.playlist),
        TextButton.icon(
          onPressed: _new,
          icon: const Icon(Icons.add),
          label: const Text('新規プレイリスト'),
        ),
      ],
    ),
    empty: 'プレイリストはありません。',
    row: (context, row) => ListTile(
      leading: const Icon(Icons.queue_music),
      title: Text(row['title'] as String),
      subtitle: Text(whenPosted(row['updatedAt'])),
      trailing: const Icon(Icons.chevron_right),
      onTap: () async {
        await Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (_) =>
                _PlaylistDetail(widget.navigation, row['id'] as String),
          ),
        );
        if (mounted) setState(() => _revision++);
      },
    ),
  );
}

class _PlaylistDetail extends StatefulWidget {
  const _PlaylistDetail(this.navigation, this.id);
  final NavigationController navigation;
  final String id;
  @override
  State<_PlaylistDetail> createState() => _PlaylistDetailState();
}

class _PlaylistDetailState extends State<_PlaylistDetail> {
  Community get api => widget.navigation.community!;
  String get path => '/v1/playlists/${widget.id}';
  late Future<Json> _request = _load();
  bool _busy = false;
  final _selected = <String>{};

  Future<Json> _load() async {
    final owner = api.owner;
    final row = await api.read(path);
    if (owner == api.owner) {
      await widget.navigation.downloads?.cachePlaylist(row);
    }
    return row;
  }

  Future<void> _write(
    Json row,
    String method, {
    Json? body,
    bool tracks = false,
  }) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await api.write(
        tracks ? '$path/tracks' : path,
        method,
        body: body,
        headers: {'if-match': '"${row['version']}"'},
      );
      if (method == 'DELETE') {
        await widget.navigation.downloads?.forgetPlaylist(widget.id);
        if (mounted) Navigator.pop(context);
      } else if (mounted) {
        setState(() {
          _request = _load();
          _selected.clear();
        });
      }
    } on Object catch (error) {
      if (mounted) {
        discoveryMessage(context, discoveryError(error));
        setState(() => _request = _load());
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('プレイリスト')),
    body: SafeArea(
      child: FutureBuilder<Json>(
        future: _request,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          if (!snapshot.hasData) {
            return Center(
              child: forumError(
                snapshot.error ?? const MembershipFailure('unavailable'),
                () => setState(() => _request = _load()),
              ),
            );
          }
          final row = snapshot.requireData;
          final tracks = (row['tracks'] as List? ?? [])
              .whereType<Json>()
              .toList();
          final ids = tracks.map((track) => track['id'] as String).toList();
          final title = (
            id: widget.id,
            title: row['title'] as String,
            coverId: null,
            tracks: [
              for (final track in tracks)
                (
                  id: track['id'] as String,
                  title: track['title'] as String,
                  durationMs: track['durationMs'] as int,
                  version: track['version'] as int,
                ),
            ],
          );
          void play(int at, {bool shuffle = false}) {
            final player = widget.navigation.audio;
            if (player == null || tracks.isEmpty) return;
            if (shuffle && !player.shuffle) player.changeShuffle();
            unawaited(player.open(title, at));
            unawaited(
              widget.navigation.open<void>(
                Destination(Screen.player, title.id),
              ),
            );
          }

          void move(int at, int by) {
            final order = List<String>.of(ids);
            final next = at + by;
            if (next < 0 || next >= order.length) return;
            order.insert(next, order.removeAt(at));
            unawaited(
              _write(row, 'PATCH', tracks: true, body: {'trackIds': order}),
            );
          }

          return ListView.builder(
            padding: const EdgeInsets.all(Space.edge),
            itemCount: tracks.length + 1,
            itemBuilder: (context, index) {
              if (index == 0) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      title.title,
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    if (row['description'] case final String detail
                        when detail.isNotEmpty)
                      Text(detail),
                    Text(row['visibility'] == 'members' ? '会員に公開' : '非公開'),
                    Wrap(
                      spacing: Space.sm,
                      children: [
                        TextButton(
                          onPressed: tracks.isEmpty ? null : () => play(0),
                          child: const Text('すべて再生'),
                        ),
                        TextButton(
                          onPressed: tracks.isEmpty
                              ? null
                              : () => play(0, shuffle: true),
                          child: const Text('シャッフル再生'),
                        ),
                        if (widget.navigation.downloads case final manager?)
                          TextButton(
                            onPressed: tracks.isEmpty
                                ? null
                                : () => requestAudioDownload(
                                    context,
                                    manager,
                                    ids,
                                  ),
                            child: const Text('まとめてダウンロード'),
                          ),
                        if (row['owned'] == true)
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () async {
                                    final body = await _editPlaylist(
                                      context,
                                      old: row,
                                    );
                                    if (body != null) {
                                      await _write(row, 'PATCH', body: body);
                                    }
                                  },
                            child: const Text('編集'),
                          ),
                        if (row['owned'] == true)
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () async {
                                    if (await confirmForum(
                                      context,
                                      'プレイリストを削除しますか？',
                                      '削除する',
                                    )) {
                                      await _write(row, 'DELETE');
                                    }
                                  },
                            child: const Text('削除'),
                          ),
                        if (_selected.isNotEmpty)
                          TextButton(
                            onPressed: _busy
                                ? null
                                : () => _write(
                                    row,
                                    'PATCH',
                                    tracks: true,
                                    body: {
                                      'trackIds': ids
                                          .where(
                                            (id) => !_selected.contains(id),
                                          )
                                          .toList(),
                                    },
                                  ),
                            child: const Text('選択した曲を外す'),
                          ),
                      ],
                    ),
                    if (tracks.isEmpty) const Text('音声詳細からトラックを追加できます。'),
                  ],
                );
              }
              final at = index - 1,
                  track = tracks[index - 1],
                  id = ids[index - 1];
              return Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  ListTile(
                    title: Text(track['title'] as String),
                    onTap: () => play(at),
                    leading: row['owned'] == true
                        ? Checkbox(
                            value: _selected.contains(id),
                            semanticLabel: 'トラックを選択',
                            onChanged: _busy
                                ? null
                                : (selected) => setState(() {
                                    if (selected == true) {
                                      _selected.add(id);
                                    } else {
                                      _selected.remove(id);
                                    }
                                  }),
                          )
                        : const Icon(Icons.audio_file),
                  ),
                  if (row['owned'] == true)
                    Wrap(
                      children: [
                        IconButton(
                          tooltip: '上へ移動',
                          onPressed: _busy || at == 0
                              ? null
                              : () => move(at, -1),
                          icon: const Icon(Icons.arrow_upward),
                        ),
                        IconButton(
                          tooltip: '下へ移動',
                          onPressed: _busy || at == tracks.length - 1
                              ? null
                              : () => move(at, 1),
                          icon: const Icon(Icons.arrow_downward),
                        ),
                      ],
                    ),
                  const Divider(height: 1),
                ],
              );
            },
          );
        },
      ),
    ),
  );
}
