import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../community/discovery.dart';
import '../community/forum.dart';
import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../ui/design.dart';
import 'downloads.dart';
import 'playback.dart';
import 'screens.dart';

String storageSize(int bytes) => bytes >= 1 << 30
    ? '${(bytes / (1 << 30)).toStringAsFixed(2)} GiB'
    : '${(bytes / (1 << 20)).toStringAsFixed(1)} MiB';

Future<void> requestAudioDownload(
  BuildContext context,
  Downloads downloads,
  List<String> ids,
) async {
  try {
    final owner = downloads.owner;
    final rights = await downloads.quote(ids);
    if (!context.mounted || owner == null || owner != downloads.owner) return;
    if (rights.isEmpty) {
      discoveryMessage(context, 'ダウンロードできる音声はありません。');
      return;
    }
    final ready = rights
        .where((lease) => downloads.isPlayable(lease.track, lease.version))
        .length;
    final message =
        '全${ids.length}件・ダウンロード可能${rights.length}件・保存済み$ready件\n'
        '追加 ${storageSize(downloads.additional(rights))}・対象外${ids.length - rights.length}件';
    if (await confirmForum(context, message, 'ダウンロードする') &&
        owner == downloads.owner) {
      await downloads.enqueue(rights);
    }
  } on Object catch (error) {
    if (context.mounted) discoveryMessage(context, discoveryError(error));
  }
}

class AudioDownloadActions extends StatelessWidget {
  const AudioDownloadActions(
    this.downloads,
    this.ids, {
    required this.allowed,
    super.key,
  });
  final Downloads downloads;
  final List<String> ids;
  final bool allowed;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: downloads,
    builder: (context, _) {
      if (!allowed) return const Text('この音声はダウンロードできません。');
      final saved = ids
          .where((id) => downloads.entry(id)?.state == DownloadState.ready)
          .length;
      return Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: Space.sm,
        children: [
          TextButton.icon(
            onPressed: () => requestAudioDownload(context, downloads, ids),
            icon: const Icon(Icons.download),
            label: const Text('まとめてダウンロード'),
          ),
          if (saved > 0) Text('$saved件 保存済み'),
        ],
      );
    },
  );
}

class AudioTabs extends StatelessWidget {
  const AudioTabs(this.navigation, this.active, {super.key});
  final NavigationController navigation;
  final Screen active;
  @override
  Widget build(BuildContext context) => Wrap(
    alignment: WrapAlignment.spaceBetween,
    children: [
      for (final (label, screen) in const [
        ('VOICE', Screen.voice),
        ('プレイリスト', Screen.playlist),
        ('ダウンロード', Screen.downloads),
      ])
        screen == active
            ? Semantics(
                selected: true,
                child: DecoratedBox(
                  decoration: const BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: Color(0xff4475cb), width: 2),
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: Space.sm,
                      vertical: Space.gap,
                    ),
                    child: Text(label),
                  ),
                ),
              )
            : TextButton(
                onPressed: () => navigation.open<void>(Destination(screen)),
                child: Text(label),
              ),
    ],
  );
}

class DownloadPage extends StatefulWidget {
  const DownloadPage(this.navigation, {super.key});
  final NavigationController navigation;
  @override
  State<DownloadPage> createState() => _DownloadPageState();
}

class _DownloadPageState extends State<DownloadPage> {
  @override
  void initState() {
    super.initState();
    unawaited(widget.navigation.downloads?.measureDisk());
  }

  @override
  Widget build(BuildContext context) {
    final downloads = widget.navigation.downloads,
        player = widget.navigation.audio;
    if (downloads == null || player == null) {
      return const Center(child: Text('この端末ではダウンロードを利用できません。'));
    }
    return DownloadShelf(downloads, player, navigation: widget.navigation);
  }
}

class OfflineAudioHome extends StatelessWidget {
  const OfflineAudioHome(this.downloads, this.player, {super.key});
  final Downloads downloads;
  final AudioPlayback player;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('オフライン'),
      actions: [
        IconButton(
          tooltip: '利用状況を確認する',
          onPressed: downloads.member.restore,
          icon: const Icon(Icons.sync),
        ),
        IconButton(
          tooltip: 'ログアウト',
          icon: const Icon(Icons.logout),
          onPressed: () async {
            if (await confirmForum(context, '保存した音声は端末から削除されます。', 'ログアウト')) {
              await downloads.member.signOut();
            }
          },
        ),
      ],
    ),
    body: SafeArea(child: DownloadShelf(downloads, player)),
  );
}

class DownloadShelf extends StatelessWidget {
  const DownloadShelf(
    this.downloads,
    this.player, {
    this.navigation,
    super.key,
  });
  final Downloads downloads;
  final AudioPlayback player;
  final NavigationController? navigation;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: downloads,
    builder: (context, _) {
      final items = downloads.items;
      final online = downloads.online;
      return ListView.builder(
        padding: const EdgeInsets.all(Space.edge),
        itemCount: items.length + 1,
        itemBuilder: (context, index) {
          if (index > 0) return _entry(context, items[index - 1]);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (navigation case final nav?) AudioTabs(nav, Screen.downloads),
              if (!online)
                const Text('ダウンロード済みの音声を再生できます。新しい音声にはインターネット接続が必要です。'),
              Text(
                '使用済み ${storageSize(downloads.used)} ・ 上限 ${storageSize(downloads.limit)}',
              ),
              Text(
                '保存予定 ${storageSize(downloads.allocated)} ・ 端末の空き ${downloads.available == null ? '未確認' : storageSize(downloads.available!)}',
              ),
              if (online) ...[
                SwitchListTile(
                  title: const Text('Wi-Fi接続時のみダウンロード'),
                  value: downloads.wifiOnly,
                  subtitle: downloads.wifiOnly
                      ? null
                      : const Text('モバイルデータ通信を使用する'),
                  onChanged: (value) => downloads.configure(wifi: value),
                ),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    const Text('保存容量の上限'),
                    DropdownButton<int>(
                      value: downloads.limit,
                      onChanged: (value) => downloads.configure(cap: value),
                      items: Downloads.limits
                          .map(
                            (cap) => DropdownMenuItem(
                              value: cap,
                              child: Text(storageSize(cap)),
                            ),
                          )
                          .toList(),
                    ),
                  ],
                ),
                TextButton.icon(
                  icon: const Icon(Icons.sync),
                  label: const Text('再生期限を更新'),
                  onPressed: () => _action(context, downloads.renew),
                ),
                if (items.any(
                  (item) =>
                      item.state != DownloadState.ready &&
                      item.state != DownloadState.expired,
                ))
                  TextButton(
                    onPressed: () async {
                      if (await confirmForum(
                        context,
                        '未完了のダウンロードを取り消しますか？',
                        '取り消す',
                      )) {
                        await downloads.cancelAll();
                      }
                    },
                    child: const Text('未完了をすべて取り消す'),
                  ),
              ] else
                for (final playlist in downloads.playlists.values)
                  ListTile(
                    leading: const Icon(Icons.queue_music),
                    title: Text(playlist['title'] as String),
                    onTap: () => _playOfflinePlaylist(context, playlist),
                  ),
              if (items.isEmpty) const Text('ダウンロード済みの音声はありません。'),
            ],
          );
        },
      );
    },
  );

  Future<void> _action(
    BuildContext context,
    Future<void> Function() action,
  ) async {
    try {
      await action();
    } on Object catch (error) {
      if (context.mounted) discoveryMessage(context, discoveryError(error));
    }
  }

  Widget _entry(BuildContext context, DownloadEntry entry) {
    final lease = entry.lease;
    final ready = downloads.isPlayable(lease.track, lease.version);
    final running =
        entry.state == DownloadState.downloading ||
        entry.state == DownloadState.verifying;
    final label = switch (entry.state) {
      DownloadState.queued => '待機中',
      DownloadState.downloading => 'ダウンロード中',
      DownloadState.paused => '一時停止中',
      DownloadState.verifying => '確認中',
      DownloadState.ready => ready ? '保存済み' : '再生期限が切れています',
      DownloadState.failed => 'ダウンロードできませんでした',
      DownloadState.expired => '再生期限が切れています',
    };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Space.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(lease.title, style: Theme.of(context).textTheme.titleMedium),
          Text(
            '$label ・ ${storageSize(entry.received)} / ${storageSize(lease.bytes)}',
          ),
          if (running)
            LinearProgressIndicator(
              value: entry.received / lease.bytes,
              semanticsLabel: 'ダウンロードの進行状況',
            ),
          Wrap(
            children: [
              if (ready)
                TextButton.icon(
                  icon: const Icon(Icons.play_arrow),
                  label: const Text('再生'),
                  onPressed: () => _play(context, (
                    id: lease.content,
                    title: lease.title,
                    coverId: null,
                    tracks: [
                      (
                        id: lease.track,
                        title: lease.title,
                        durationMs: lease.duration,
                        version: lease.version,
                      ),
                    ],
                  )),
                ),
              if (running || entry.state == DownloadState.queued)
                TextButton(
                  onPressed: () => downloads.pause(lease.track),
                  child: const Text('一時停止'),
                )
              else if (!ready && downloads.online)
                TextButton(
                  onPressed: () =>
                      _action(context, () => downloads.resume(lease.track)),
                  child: const Text('再開'),
                ),
              if (entry.state == DownloadState.queued)
                TextButton(
                  onPressed: () => downloads.prioritize(lease.track),
                  child: const Text('先にダウンロード'),
                ),
              TextButton(
                onPressed: () async {
                  if (await confirmForum(context, '端末の音声を削除しますか？', '削除する')) {
                    await downloads.remove(lease.track);
                  }
                },
                child: Text(ready ? '削除' : '取り消す'),
              ),
            ],
          ),
          const Divider(height: 1),
        ],
      ),
    );
  }

  void _playOfflinePlaylist(BuildContext context, Json playlist) {
    final tracks = [
      for (final track in (playlist['tracks'] as List? ?? []).whereType<Json>())
        if (downloads.isPlayable(
          track['id'] as String,
          track['version'] as int,
        ))
          (
            id: track['id'] as String,
            title: track['title'] as String,
            durationMs: track['durationMs'] as int,
            version: track['version'] as int,
          ),
    ];
    if (tracks.isEmpty) {
      discoveryMessage(context, '再生できる保存済み音声がありません。');
      return;
    }
    _play(context, (
      id: playlist['id'] as String,
      title: playlist['title'] as String,
      coverId: null,
      tracks: tracks,
    ));
  }

  void _play(BuildContext context, AudioTitle title) {
    unawaited(player.open(title, 0));
    if (navigation case final nav?) {
      unawaited(nav.open<void>(Destination(Screen.player, title.id)));
    } else {
      unawaited(
        Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (_) => AudioPlayerPage.offline(player, title.id),
          ),
        ),
      );
    }
  }
}
