import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../community/collections.dart';
import '../community/community.dart';
import '../community/discovery.dart';
import '../community/forum.dart';
import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../photos/photo_view.dart';
import '../ui/design.dart';
import 'playback.dart';
import '../studio/screens.dart' show jstDay;
import 'download_screens.dart';
import 'playlist_screens.dart';

String audioTime(Duration duration) {
  final seconds = duration.inSeconds;
  final minutes = seconds ~/ 60;
  final tail = (seconds % 60).toString().padLeft(2, '0');
  if (minutes < 60) return '$minutes:$tail';
  return '${minutes ~/ 60}:${(minutes % 60).toString().padLeft(2, '0')}:$tail';
}

String _kind(String? value) => switch (value) {
  'radio' => 'RADIO',
  'word' => '今日のヒトコト',
  _ => 'VOICE',
};

String audioPlaybackLabel(PlaybackPhase phase) => switch (phase) {
  PlaybackPhase.loading => '読み込み中',
  PlaybackPhase.buffering => '音声を読み込み中',
  PlaybackPhase.playing => '再生中',
  PlaybackPhase.paused => '一時停止中',
  PlaybackPhase.seeking => '再生位置を変更中',
  PlaybackPhase.interrupted => '音声の割り込みで一時停止しました',
  PlaybackPhase.reconnecting => '再接続しています',
  PlaybackPhase.completed => '再生が終了しました',
  PlaybackPhase.unavailable => 'この音声は再生できません',
  PlaybackPhase.error => '再生を続けられませんでした',
  PlaybackPhase.idle => '',
};

class AudioCatalogPage extends StatefulWidget {
  const AudioCatalogPage(this.navigation, {this.today = false, super.key});
  final NavigationController navigation;
  final bool today;
  @override
  State<AudioCatalogPage> createState() => _AudioCatalogPageState();
}

class _AudioCatalogPageState extends State<AudioCatalogPage> {
  final _search = TextEditingController();
  String _category = 'voice', _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final api = widget.navigation.community!;
    final kind = widget.today ? 'word' : _category;
    return DiscoveryPage(
      api,
      '/v1/content/$kind',
      params: _query.isEmpty ? const {} : {'q': _query},
      columns: 2,
      empty: _query.isEmpty ? '公開されている音声はありません。' : '該当する音声が見つかりませんでした。',
      header: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.today)
            const Padding(
              padding: EdgeInsets.only(bottom: Space.sm),
              child: Text('日本時間で公開された音声です。今日の音声がない日は過去の音声をお楽しみください。'),
            ),
          if (!widget.today)
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              children: [
                const _VoiceTabLabel(),
                TextButton(
                  onPressed: () => widget.navigation.open<void>(
                    const Destination(Screen.playlist),
                  ),
                  child: const Text('プレイリスト'),
                ),
                TextButton(
                  onPressed: () => widget.navigation.open<void>(
                    const Destination(Screen.downloads),
                  ),
                  child: const Text('ダウンロード'),
                ),
              ],
            ),
          if (!widget.today)
            Wrap(
              spacing: Space.sm,
              children: [
                for (final value in ['voice', 'radio'])
                  ChoiceChip(
                    label: Text(_kind(value)),
                    selected: _category == value,
                    selectedColor: const Color(0xffd8e8ff),
                    labelStyle: _category == value
                        ? const TextStyle(color: Color(0xff18345a))
                        : null,
                    onSelected: (_) => setState(() => _category = value),
                  ),
              ],
            ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: Space.sm),
            child: TextField(
              controller: _search,
              maxLength: 60,
              textInputAction: TextInputAction.search,
              onSubmitted: (value) => setState(() => _query = value.trim()),
              decoration: InputDecoration(
                labelText: '音声を検索',
                counterText: '',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  tooltip: '検索をクリア',
                  onPressed: () {
                    _search.clear();
                    setState(() => _query = '');
                  },
                  icon: const Icon(Icons.clear),
                ),
              ),
            ),
          ),
        ],
      ),
      row: (context, item) {
        final id = item['id'] as String;
        return Semantics(
          identifier: 'soramaru.audio.catalog.$id',
          child: InkWell(
            onTap: () => widget.navigation.open<void>(
              Destination(Screen.voiceDetail, id),
            ),
            borderRadius: BorderRadius.circular(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _AudioCover(api, item),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: Space.sm),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (widget.today && item['publishedAt'] is int)
                        Text(
                          jstDay(item['publishedAt'] as int) ==
                                  jstDay(DateTime.now().millisecondsSinceEpoch)
                              ? '今日の音声'
                              : '過去の音声',
                        ),
                      Text(
                        item['title'] as String,
                        style: Theme.of(context).textTheme.titleMedium,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      Text(whenPosted(item['publishedAt'])),
                      if (item['durationMs'] case final int duration)
                        Text(audioTime(Duration(milliseconds: duration))),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _VoiceTabLabel extends StatelessWidget {
  const _VoiceTabLabel();

  @override
  Widget build(BuildContext context) => Semantics(
    selected: true,
    child: const DecoratedBox(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0xff4475cb), width: 2)),
      ),
      child: Padding(
        padding: EdgeInsets.symmetric(
          horizontal: Space.sm,
          vertical: Space.gap,
        ),
        child: Text('VOICE'),
      ),
    ),
  );
}

class _AudioCover extends StatelessWidget {
  const _AudioCover(this.api, this.item);
  final Community api;
  final Json item;

  @override
  Widget build(BuildContext context) {
    final cover = item['coverId'];
    final id = item['id'] as String;
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: AspectRatio(
        aspectRatio: 16 / 9,
        child: cover is String && api.hasPhotos
            ? RemotePhoto(
                api,
                PhotoPointer('audio', id, cover),
                fit: BoxFit.cover,
              )
            : ColoredBox(
                color: Theme.of(context).colorScheme.surfaceContainerHighest,
                child: const Center(child: Icon(Icons.graphic_eq, size: 40)),
              ),
      ),
    );
  }
}

class AudioDetailsPage extends StatefulWidget {
  const AudioDetailsPage(this.navigation, this.id, {super.key});
  final NavigationController navigation;
  final String id;
  @override
  State<AudioDetailsPage> createState() => _AudioDetailsPageState();
}

class _AudioDetailsPageState extends State<AudioDetailsPage> {
  late Future<Json> _content = _load();

  Future<Json> _load() async {
    final api = widget.navigation.community!;
    final data = await api.read('/v1/audio/content/${widget.id}');
    if (mounted) unawaited(api.recordAlbum(widget.id));
    return data;
  }

  void _retry() => setState(() => _content = _load());

  @override
  Widget build(BuildContext context) => FutureBuilder<Json>(
    future: _content,
    builder: (context, result) {
      if (result.connectionState != ConnectionState.done) {
        return const Center(
          child: CircularProgressIndicator(semanticsLabel: '音声を読み込み中'),
        );
      }
      if (result.hasError || !result.hasData) {
        final error = result.error;
        if (error is MembershipFailure && error.code == 'not_found') {
          return const Center(child: Text('この音声は表示できません。'));
        }
        return Center(
          child: forumError(
            error ?? const MembershipFailure('unavailable'),
            _retry,
          ),
        );
      }
      final data = result.requireData, playback = widget.navigation.audio;
      final tracks = [
        for (final track in (data['tracks'] as List).whereType<Json>())
          (
            id: track['id'] as String,
            title: track['title'] as String,
            durationMs: track['durationMs'] as int,
            version: track['version'] as int,
          ),
      ];
      final title = (
        id: widget.id,
        title: data['title'] as String,
        coverId: data['coverId'] as String?,
        tracks: tracks,
      );
      final api = widget.navigation.community!;
      void open(int index) {
        if (playback == null) return;
        unawaited(playback.open(title, index));
        widget.navigation.open<void>(Destination(Screen.player, widget.id));
      }

      return RefreshIndicator(
        onRefresh: () async {
          _retry();
          try {
            await _content;
          } on Object {
            /* Shown by FutureBuilder. */
          }
        },
        child: ListView(
          padding: const EdgeInsets.all(Space.edge),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            _AudioCover(api, data),
            const SizedBox(height: Space.lg),
            Text(title.title, style: Theme.of(context).textTheme.headlineSmall),
            Text(
              '${_kind(data['kind'] as String?)}　・　公式　・　${whenPosted(data['publishedAt'])}',
            ),
            if (data['description'] case final String text when text.isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: Space.lg),
                child: Text(text),
              ),
            Wrap(
              spacing: Space.sm,
              runSpacing: Space.sm,
              children: [
                FilledButton.icon(
                  onPressed: tracks.isEmpty || playback == null
                      ? null
                      : () => open(0),
                  icon: const Icon(Icons.play_arrow),
                  label: const Text('再生する'),
                ),
                OutlinedButton.icon(
                  onPressed: () =>
                      saveReference(context, api, {'contentId': widget.id}),
                  icon: const Icon(Icons.bookmark_add_outlined),
                  label: const Text('コレクションに追加'),
                ),
              ],
            ),
            if (widget.navigation.downloads case final downloads?
                when tracks.isNotEmpty)
              AudioDownloadActions(
                downloads,
                tracks.map((track) => track.id).toList(),
                allowed: data['downloadAllowed'] == 1,
              ),
            if (tracks.isNotEmpty)
              TextButton.icon(
                onPressed: () => addToPlaylist(
                  context,
                  api,
                  tracks.map((track) => track.id).toList(),
                ),
                icon: const Icon(Icons.playlist_add),
                label: const Text('プレイリストに追加'),
              ),
            if (tracks.isEmpty) const Text('再生できるトラックはありません。'),
            if (playback == null && tracks.isNotEmpty)
              const Text('この端末では音声再生を利用できません。'),
            for (var index = 0; index < tracks.length; index++)
              Semantics(
                identifier: 'soramaru.audio.track.${tracks[index].id}',
                child: ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(tracks[index].title),
                  subtitle: Text(
                    audioTime(Duration(milliseconds: tracks[index].durationMs)),
                  ),
                  leading: const Icon(Icons.audiotrack),
                  onTap: playback == null ? null : () => open(index),
                  trailing:
                      data['downloadAllowed'] == 1 &&
                          widget.navigation.downloads != null
                      ? IconButton(
                          tooltip: 'このトラックをダウンロード',
                          icon: const Icon(Icons.download),
                          onPressed: () => requestAudioDownload(
                            context,
                            widget.navigation.downloads!,
                            [tracks[index].id],
                          ),
                        )
                      : const Icon(Icons.play_arrow),
                ),
              ),
          ],
        ),
      );
    },
  );
}

class AudioMiniPlayer extends StatelessWidget {
  const AudioMiniPlayer(this.navigation, this.audio, {super.key});
  final NavigationController navigation;
  final AudioPlayback audio;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: audio,
    builder: (context, _) {
      final title = audio.title, track = audio.track;
      if (title == null || track == null) return const SizedBox.shrink();
      final unavailable = audio.phase == PlaybackPhase.unavailable;
      return Material(
        color: Theme.of(context).colorScheme.surfaceContainer,
        child: Column(
          children: [
            ValueListenableBuilder<AudioProgress>(
              valueListenable: audio.progress,
              builder: (context, progress, _) => LinearProgressIndicator(
                value: audio.duration.inMilliseconds == 0
                    ? 0
                    : (progress.position.inMilliseconds /
                              audio.duration.inMilliseconds)
                          .clamp(0, 1),
                minHeight: 2,
                semanticsLabel: '音声の再生位置',
              ),
            ),
            Row(
              children: [
                Expanded(
                  child: Semantics(
                    identifier: 'soramaru.player.mini-open',
                    child: InkWell(
                      onTap: () => navigation.open<void>(
                        Destination(Screen.player, title.id),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: Space.edge,
                          vertical: Space.sm,
                        ),
                        child: Text(
                          unavailable ? 'この音声は再生できません' : track.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ),
                ),
                IconButton(
                  tooltip: audio.playing ? '一時停止' : '再生',
                  onPressed: unavailable
                      ? null
                      : audio.playing
                      ? audio.pause
                      : audio.resume,
                  icon: Icon(audio.playing ? Icons.pause : Icons.play_arrow),
                ),
                IconButton(
                  tooltip: 'ミニプレーヤーを閉じる',
                  onPressed: audio.close,
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
          ],
        ),
      );
    },
  );
}

class AudioPlayerPage extends StatelessWidget {
  const AudioPlayerPage(this.navigation, this.id, {super.key})
    : offlineAudio = null;
  const AudioPlayerPage.offline(this.offlineAudio, this.id, {super.key})
    : navigation = null;
  final NavigationController? navigation;
  final AudioPlayback? offlineAudio;
  final String id;

  @override
  Widget build(BuildContext context) {
    final audio = navigation?.audio ?? offlineAudio;
    return Theme(
      data: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: Palette.yellow,
          brightness: Brightness.dark,
        ),
        textTheme: Theme.of(context).textTheme.apply(
          bodyColor: const Color(0xfff8f4ee),
          displayColor: const Color(0xfff8f4ee),
        ),
      ),
      child: Scaffold(
        backgroundColor: const Color(0xff17181e),
        appBar: AppBar(
          backgroundColor: const Color(0xff17181e),
          title: const Text('音声プレーヤー'),
          leading: IconButton(
            tooltip: '閉じる',
            icon: const Icon(Icons.close),
            onPressed: navigation?.back ?? () => Navigator.maybePop(context),
          ),
        ),
        body: SafeArea(
          child: audio == null
              ? const Center(child: Text('音声再生を利用できません。'))
              : ListenableBuilder(
                  listenable: audio,
                  builder: (context, _) => _player(context, audio),
                ),
        ),
      ),
    );
  }

  Widget _player(BuildContext context, AudioPlayback audio) {
    final title = audio.title, track = audio.track;
    if (title == null || title.id != id || track == null) {
      return const Center(child: Text('音声詳細から再生するトラックを選んでください。'));
    }
    if (audio.phase == PlaybackPhase.unavailable) {
      return const Center(child: Text('この音声は再生できません。'));
    }
    final busy = const {
      PlaybackPhase.loading,
      PlaybackPhase.reconnecting,
      PlaybackPhase.seeking,
    }.contains(audio.phase);
    return ListView(
      padding: const EdgeInsets.all(Space.edge),
      children: [
        if (navigation?.community case final api?)
          _AudioCover(api, {'id': title.id, 'coverId': title.coverId})
        else
          const Padding(
            padding: EdgeInsets.all(Space.lg),
            child: Icon(Icons.download_done, size: 56),
          ),
        const SizedBox(height: Space.lg),
        Text(
          track.title,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        Text(title.title, textAlign: TextAlign.center),
        const SizedBox(height: Space.lg),
        if (busy || audio.phase == PlaybackPhase.buffering)
          LinearProgressIndicator(
            value: MediaQuery.disableAnimationsOf(context) ? 0.35 : null,
            semanticsLabel: audioPlaybackLabel(audio.phase),
          ),
        _AudioTimeline(audio, busy: busy, key: ValueKey(track.id)),
        Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            IconButton(
              tooltip: '前のトラック',
              onPressed: busy ? null : () => audio.skip(-1),
              icon: const Icon(Icons.skip_previous),
            ),
            IconButton.filled(
              tooltip: audio.playing ? '一時停止' : '再生',
              onPressed: audio.playing ? audio.pause : audio.resume,
              icon: Icon(audio.playing ? Icons.pause : Icons.play_arrow),
              iconSize: 32,
            ),
            IconButton(
              tooltip: '次のトラック',
              onPressed: busy ? null : () => audio.skip(1),
              icon: const Icon(Icons.skip_next),
            ),
          ],
        ),
        const SizedBox(height: Space.sm),
        Wrap(
          alignment: WrapAlignment.center,
          children: [
            Semantics(
              identifier: 'soramaru.player.repeat',
              child: IconButton(
                tooltip: switch (audio.repeat) {
                  RepeatAudio.off => 'リピートなし',
                  RepeatAudio.track => '1曲リピート',
                  RepeatAudio.queue => '全曲リピート',
                },
                isSelected: audio.repeat != RepeatAudio.off,
                onPressed: audio.changeRepeat,
                icon: const Icon(Icons.repeat),
                selectedIcon: Icon(
                  audio.repeat == RepeatAudio.track
                      ? Icons.repeat_one
                      : Icons.repeat_on,
                ),
              ),
            ),
            IconButton(
              tooltip: 'シャッフル',
              isSelected: audio.shuffle,
              onPressed: audio.changeShuffle,
              icon: const Icon(Icons.shuffle),
              selectedIcon: const Icon(Icons.shuffle_on),
            ),
            PopupMenuButton<double>(
              tooltip: '再生速度',
              onSelected: audio.changeSpeed,
              child: Padding(
                padding: const EdgeInsets.all(Space.sm),
                child: Text('${audio.speed}倍'),
              ),
              itemBuilder: (context) => [
                for (final speed in [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0])
                  CheckedPopupMenuItem(
                    value: speed,
                    checked: speed == audio.speed,
                    child: Text('$speed倍'),
                  ),
              ],
            ),
          ],
        ),
        Semantics(
          identifier: 'soramaru.player.state',
          liveRegion: true,
          child: Text(
            audio.failure == null
                ? audioPlaybackLabel(audio.phase)
                : MembershipFailure(audio.failure!).message,
            textAlign: TextAlign.center,
          ),
        ),
        if (audio.phase == PlaybackPhase.error)
          TextButton(onPressed: audio.resume, child: const Text('もう一度試す')),
        const SizedBox(height: Space.lg),
        for (var index = 0; index < title.tracks.length; index++)
          ListTile(
            leading: Text('${index + 1}'),
            selected: title.tracks[index].id == track.id,
            title: Text(title.tracks[index].title),
            subtitle: Text(
              audioTime(Duration(milliseconds: title.tracks[index].durationMs)),
            ),
            onTap: busy ? null : () => audio.select(index),
          ),
      ],
    );
  }
}

class _AudioTimeline extends StatefulWidget {
  const _AudioTimeline(this.audio, {required this.busy, super.key});

  final AudioPlayback audio;
  final bool busy;

  @override
  State<_AudioTimeline> createState() => _AudioTimelineState();
}

class _AudioTimelineState extends State<_AudioTimeline> {
  double? _drag;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AudioProgress>(
    valueListenable: widget.audio.progress,
    builder: (context, progress, _) {
      final duration = widget.audio.duration;
      final max = duration.inMilliseconds.toDouble();
      final current = (_drag ?? progress.position.inMilliseconds.toDouble())
          .clamp(0.0, max);
      return Column(
        children: [
          Semantics(
            identifier: 'soramaru.player.position',
            label: '再生位置',
            child: Slider(
              value: current,
              secondaryTrackValue: progress.buffered.inMilliseconds
                  .toDouble()
                  .clamp(current, max),
              max: max,
              semanticFormatterCallback: (value) =>
                  audioTime(Duration(milliseconds: value.round())),
              onChanged: widget.busy || max == 0
                  ? null
                  : (value) => setState(() => _drag = value),
              onChangeEnd: (value) {
                setState(() => _drag = null);
                unawaited(
                  widget.audio.seek(Duration(milliseconds: value.round())),
                );
              },
            ),
          ),
          Semantics(
            identifier: 'soramaru.player.elapsed',
            child: Text(
              '${audioTime(Duration(milliseconds: current.round()))} / ${audioTime(duration)}',
              textAlign: TextAlign.center,
            ),
          ),
        ],
      );
    },
  );
}
