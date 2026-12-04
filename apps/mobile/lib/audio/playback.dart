import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:audio_service/audio_service.dart' as system;
import 'package:audio_session/audio_session.dart' as focus;
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:just_audio/just_audio.dart' as engine;

import '../community/drafts.dart';
import '../membership/controller.dart';
import '../membership/gateway.dart';
import '../membership/preview_mode.dart';
import 'downloads.dart';
import 'device_audio_source.dart';

typedef AudioTrack = ({String id, String title, int durationMs, int version});
typedef AudioTitle = ({
  String id,
  String title,
  String? coverId,
  List<AudioTrack> tracks,
});
typedef AudioProgress = ({Duration position, Duration buffered});

enum RepeatAudio { off, track, queue }

enum PlaybackPhase {
  idle,
  loading,
  buffering,
  playing,
  paused,
  seeking,
  interrupted,
  reconnecting,
  completed,
  unavailable,
  error,
}

final audioPlaybackProvider = Provider<AudioPlayback?>((ref) => null);

class AudioPlayback extends ChangeNotifier {
  AudioPlayback(
    this._member,
    this._store, {
    this.downloads,
    SecurityContext? securityContext,
  }) : _deviceClient =
           (kDebugMode || membershipPreviewEnabled) && securityContext != null
           ? (HttpClient(context: securityContext)
               ..connectionTimeout = const Duration(seconds: 8))
           : null,
       _player = engine.AudioPlayer(
         useProxyForRequestHeaders: false,
         handleInterruptions: false,
         handleAudioSessionActivation: false,
         audioLoadConfiguration: const engine.AudioLoadConfiguration(
           androidLoadControl: engine.AndroidLoadControl(
             minBufferDuration: Duration(seconds: 8),
             maxBufferDuration: Duration(seconds: 30),
             bufferForPlaybackDuration: Duration(milliseconds: 900),
             bufferForPlaybackAfterRebufferDuration: Duration(seconds: 3),
             targetBufferBytes: 1024 * 1024,
           ),
           darwinLoadControl: engine.DarwinLoadControl(
             preferredForwardBufferDuration: Duration(seconds: 24),
           ),
         ),
       ) {
    _member.addListener(_accountChanged);
    _listeners.addAll([
      _player.playerStateStream.listen(_engineState),
      _player.errorStream.listen((_) => _recover()),
      _player.bufferedPositionStream.listen((value) {
        if (_disposed || _switching || _current == null) return;
        _progress.value = (position: position, buffered: value);
      }),
      _player
          .createPositionStream(
            steps: 1000,
            minPeriod: const Duration(milliseconds: 500),
            maxPeriod: const Duration(milliseconds: 500),
          )
          .listen((value) {
            final track = _current;
            if (_disposed || track == null || _switching) return;
            if (_localSource &&
                downloads?.isPlayable(track.id, track.version) != true) {
              _problem(const MembershipFailure('not_found', 404));
              return;
            }
            _position = value;
          }),
    ]);
  }

  final Downloads? downloads;
  final HttpClient? _deviceClient;
  bool _localSource = false;
  final MembershipController _member;
  final DraftRepository _store;
  final engine.AudioPlayer _player;
  final _listeners = <StreamSubscription<dynamic>>[];
  final _random = Random();
  Future<void> _operations = Future.value();
  Future<focus.AudioSession>? _initializing;
  _SystemPlayback? _system;
  Timer? _checkpoint, _rights;
  AudioTitle? _title;
  String? _owner;
  int _epoch = 0;
  List<int> _order = [];
  int _index = 0;
  bool _switching = false, _sourceReady = false, _recovering = false;
  bool _wantPlay = false, _resumeAfterInterruption = false, _disposed = false;
  final _progress = ValueNotifier<AudioProgress>((
    position: Duration.zero,
    buffered: Duration.zero,
  ));
  String? _failure;
  double _speed = 1;
  RepeatAudio _repeat = RepeatAudio.off;
  bool _shuffle = false;
  PlaybackPhase _phase = PlaybackPhase.idle;

  AudioTitle? get title => _title;
  AudioTrack? get track => _current;
  AudioTrack? get _current => _title?.tracks[_order[_index]];
  PlaybackPhase get phase => _phase;
  ValueListenable<AudioProgress> get progress => _progress;
  Duration get position => _progress.value.position;
  set _position(Duration value) =>
      _progress.value = (position: value, buffered: _player.bufferedPosition);
  Duration get duration => Duration(milliseconds: _current?.durationMs ?? 0);
  Duration get buffered => _progress.value.buffered;
  String? get failure => _failure;
  double get speed => _speed;
  RepeatAudio get repeat => _repeat;
  bool get shuffle => _shuffle;
  bool get playing => _wantPlay;
  bool get available => _title != null;

  void _emit() {
    if (!_disposed) notifyListeners();
  }

  void _state(PlaybackPhase value, [String? failure]) {
    _phase = value;
    _failure = failure;
    _publish();
    _emit();
  }

  bool _valid(int epoch) =>
      !_disposed &&
      epoch == _epoch &&
      _owner != null &&
      _owner == _member.offlineOwner;

  Future<void> _run(Future<void> Function() operation) {
    final next = _operations.then((_) => operation());
    _operations = next.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return next;
  }

  Future<focus.AudioSession> _initialize() async {
    final handler = _SystemPlayback(this);
    await system.AudioService.init(
      builder: () => handler,
      config: const system.AudioServiceConfig(
        androidNotificationChannelId: 'dev.soramaru.audio',
        androidNotificationChannelName: '音声の再生',
        androidNotificationOngoing: true,
      ),
    );
    _system = handler;
    final session = await focus.AudioSession.instance;
    await session.configure(const focus.AudioSessionConfiguration.speech());
    if (_disposed) return session;
    _listeners.addAll([
      session.becomingNoisyEventStream.listen((_) => unawaited(pause())),
      session.interruptionEventStream.listen(_interrupt),
    ]);
    return session;
  }

  void _interrupt(focus.AudioInterruptionEvent event) {
    if (event.begin) {
      if (!_wantPlay) return;
      _resumeAfterInterruption = true;
      unawaited(_pause(interrupted: true));
    } else if (_resumeAfterInterruption) {
      _resumeAfterInterruption = false;
      if (event.type != focus.AudioInterruptionType.unknown) {
        unawaited(resume());
      }
    }
  }

  Future<void> open(AudioTitle item, int selected) {
    final owner = _member.offlineOwner;
    if (owner == null || selected < 0 || selected >= item.tracks.length) {
      return Future.value();
    }
    final epoch = ++_epoch;
    return _run(() async {
      if (_disposed || epoch != _epoch || owner != _member.offlineOwner) return;
      await _savePosition();
      _stopTimers();
      _switching = true;
      _sourceReady = false;
      await _player.stop();
      if (_disposed || epoch != _epoch || owner != _member.offlineOwner) return;
      _owner = owner;
      _title = item;
      _order = List<int>.generate(item.tracks.length, (index) => index);
      _index = selected;
      _setShuffle(_shuffle);
      _position = Duration.zero;
      _wantPlay = true;
      _resumeAfterInterruption = false;
      _state(PlaybackPhase.loading);
      await _load(epoch, restore: true);
    });
  }

  Future<void> _load(int epoch, {bool restore = false}) async {
    final current = _current;
    if (!_valid(epoch) || current == null) return;
    _switching = true;
    _sourceReady = false;
    try {
      final session = await (_initializing ??= _initialize());
      if (!_valid(epoch)) return;
      await downloads?.proxy.close();
      final local = await downloads?.source(current.id, current.version);
      if (!_valid(epoch)) return;
      _localSource = local != null;
      final AudioConnection connection;
      if (local != null) {
        connection = (uri: local, headers: const {});
      } else {
        if (_member.phase != MemberPhase.active) {
          throw const MembershipFailure('not_found', 404);
        }
        await _authorize(current);
        if (!_valid(epoch)) return;
        connection = await _member.audioConnection(current.id);
        if (!_valid(epoch)) return;
      }
      if (restore) {
        final saved = await _store
            .audioPosition(_owner!, current.id, current.version)
            .catchError((Object _) => 0);
        if (!_valid(epoch)) return;
        if (saved >= 3000 && saved < current.durationMs - 5000) {
          _position = Duration(milliseconds: saved);
        }
      }
      final source = _deviceClient != null && local == null
          ? DeviceAudioSource(connection, _deviceClient, () => _valid(epoch))
          : engine.AudioSource.uri(connection.uri, headers: connection.headers);
      await _player
          .setAudioSource(source, initialPosition: position)
          .timeout(const Duration(seconds: 15));
      if (!_valid(epoch)) return;
      _sourceReady = true;
      await _player.setSpeed(_speed);
      if (!_valid(epoch)) return;
      _switching = false;
      _progress.value = (
        position: position,
        buffered: _player.bufferedPosition,
      );
      if (_wantPlay && await session.setActive(true) && _valid(epoch)) {
        _beginPlaying();
      } else if (_valid(epoch)) {
        _wantPlay = false;
        _state(PlaybackPhase.paused);
      }
    } on Object catch (error) {
      _switching = false;
      if (_valid(epoch)) {
        if (_recovering || error is MembershipFailure && error.status != 0) {
          _problem(error);
        } else {
          _recover();
        }
      }
    }
  }

  Future<void> _authorize(AudioTrack current) async {
    if (_localSource) {
      if (_member.phase == MemberPhase.active) {
        await downloads?.renew(track: current.id);
      }
      if (downloads?.isPlayable(current.id, current.version) != true) {
        throw const MembershipFailure('not_found', 404);
      }
      return;
    }
    final reply = await _member.community('/v1/audio/${current.id}/grant');
    if (reply['trackId'] != current.id ||
        reply['version'] != current.version ||
        reply['mode'] != 'relay') {
      throw const MembershipFailure('not_found', 404);
    }
  }

  void _beginPlaying() {
    unawaited(_player.play().catchError((Object _) => _recover()));
    _state(PlaybackPhase.playing);
    _stopTimers();
    _checkpoint = Timer.periodic(const Duration(seconds: 20), (_) {
      if (_player.playing && !_switching) unawaited(_savePosition());
    });
    _rights = Timer.periodic(const Duration(minutes: 3), (_) {
      final at = _epoch;
      final current = _current;
      if (current == null || !_valid(at) || _switching || !_wantPlay) return;
      unawaited(
        _authorize(current).catchError((Object error) {
          if (!_valid(at) || _current != current) return;
          if (error is MembershipFailure && error.status != 0) {
            _problem(error);
          } else {
            _recover();
          }
        }),
      );
    });
  }

  void _engineState(engine.PlayerState state) {
    if (_disposed ||
        _switching ||
        _current == null ||
        _recovering ||
        _phase == PlaybackPhase.interrupted ||
        _phase == PlaybackPhase.error ||
        _phase == PlaybackPhase.unavailable) {
      return;
    }
    switch (state.processingState) {
      case engine.ProcessingState.loading:
        _state(PlaybackPhase.loading);
      case engine.ProcessingState.buffering:
        _state(PlaybackPhase.buffering);
      case engine.ProcessingState.ready:
        _state(state.playing ? PlaybackPhase.playing : PlaybackPhase.paused);
      case engine.ProcessingState.completed:
        if (_phase != PlaybackPhase.completed) {
          _state(PlaybackPhase.completed);
          unawaited(_complete(_epoch));
        }
      case engine.ProcessingState.idle:
        break;
    }
  }

  Future<void> _complete(int epoch) => _run(() async {
    if (!_valid(epoch)) return;
    _stopTimers();
    await _savePosition(completed: true);
    final next = _repeat == RepeatAudio.track ? _index : _neighbor(1);
    if (next != null && _wantPlay) {
      await _changeTrack(epoch, next, save: false);
    } else {
      _wantPlay = false;
      await _player.pause();
      _state(PlaybackPhase.completed);
    }
  });

  int? _neighbor(int offset) {
    final candidate = _index + offset;
    if (candidate >= 0 && candidate < _order.length) return candidate;
    if (_repeat == RepeatAudio.queue && _order.isNotEmpty) {
      return candidate % _order.length;
    }
    return null;
  }

  Future<void> _changeTrack(int epoch, int index, {bool save = true}) async {
    if (!_valid(epoch)) return;
    _switching = true;
    if (save) await _savePosition();
    _stopTimers();
    await _player.stop();
    if (!_valid(epoch)) return;
    _index = index;
    _position = Duration.zero;
    _state(PlaybackPhase.loading);
    await _load(epoch);
  }

  Future<void> skip(int offset) {
    final at = _epoch;
    return _run(() async {
      if (!_valid(at)) return;
      if (offset < 0 && position.inSeconds >= 3) {
        await _seek(Duration.zero);
        return;
      }
      final next = _neighbor(offset);
      if (next != null) await _changeTrack(at, next);
    });
  }

  Future<void> select(int originalIndex) {
    final at = _epoch;
    return _run(() async {
      final index = _order.indexOf(originalIndex);
      if (_valid(at) && index >= 0) {
        _wantPlay = true;
        await _changeTrack(at, index);
      }
    });
  }

  Future<void> seek(Duration value) {
    final at = _epoch;
    return _run(() async {
      if (_valid(at)) await _seek(value);
    });
  }

  Future<void> _seek(Duration value) async {
    if (!_sourceReady) return;
    final at = _epoch;
    if (_phase == PlaybackPhase.completed) _phase = PlaybackPhase.paused;
    _state(PlaybackPhase.seeking);
    try {
      await _player.seek(
        Duration(
          milliseconds: value.inMilliseconds.clamp(0, duration.inMilliseconds),
        ),
      );
      if (!_valid(at)) return;
      _position = _player.position;
      await _savePosition();
      _engineState(_player.playerState);
    } on Object {
      if (_valid(at)) _recover();
    }
  }

  Future<void> pause() {
    _resumeAfterInterruption = false;
    return _pause();
  }

  Future<void> _pause({bool interrupted = false}) {
    _wantPlay = false;
    final at = _epoch;
    _stopTimers();
    if (_player.playing) {
      unawaited(_player.pause().catchError((Object _) {}));
    }
    return _run(() async {
      if (!_valid(at)) return;
      await _player.pause();
      await _savePosition();
      _state(interrupted ? PlaybackPhase.interrupted : PlaybackPhase.paused);
    });
  }

  Future<void> resume() {
    final at = _epoch;
    return _run(() async {
      final current = _current;
      if (!_valid(at) || current == null || _wantPlay) return;
      _wantPlay = true;
      try {
        if (!_sourceReady ||
            _phase == PlaybackPhase.error ||
            _phase == PlaybackPhase.unavailable ||
            _phase == PlaybackPhase.completed) {
          if (_phase == PlaybackPhase.completed) _position = Duration.zero;
          _state(PlaybackPhase.loading);
          await _load(at);
          return;
        }
        await _authorize(current);
        if (!_valid(at) || !_wantPlay) return;
        final session = await (_initializing ??= _initialize());
        if (await session.setActive(true) && _valid(at) && _wantPlay) {
          _state(PlaybackPhase.playing);
          _beginPlaying();
        } else {
          _wantPlay = false;
          _state(PlaybackPhase.paused);
        }
      } on Object catch (error) {
        if (_valid(at)) _problem(error);
      }
    });
  }

  void _recover() {
    final at = _epoch;
    if (!_valid(at) || !_wantPlay || _recovering) return;
    _recovering = true;
    unawaited(
      _run(() async {
        try {
          for (final delay in [1, 3]) {
            if (!_valid(at) || !_wantPlay) return;
            _stopTimers();
            _state(PlaybackPhase.reconnecting);
            await _player.stop();
            await Future<void>.delayed(Duration(seconds: delay));
            if (!_valid(at) || !_wantPlay) return;
            await _load(at);
            if (_sourceReady ||
                _phase == PlaybackPhase.unavailable ||
                const [
                  'cost_limited',
                  'rate_limited',
                  'maintenance',
                ].contains(_failure)) {
              return;
            }
            if (_phase == PlaybackPhase.error) _wantPlay = true;
          }
          if (_valid(at)) {
            _wantPlay = false;
            _state(PlaybackPhase.error, 'unavailable');
          }
        } finally {
          _recovering = false;
          if (_valid(at) && _sourceReady && _wantPlay) {
            _engineState(_player.playerState);
          }
        }
      }),
    );
  }

  void _problem(Object error) {
    final code = error is MembershipFailure ? error.code : 'unavailable';
    final denied =
        error is MembershipFailure &&
        const [401, 403, 404].contains(error.status);
    _wantPlay = false;
    _localSource = false;
    _sourceReady = false;
    _stopTimers();
    unawaited(_discardSource().catchError((Object _) {}));
    if (denied) _system?.mediaItem.add(null);
    _state(denied ? PlaybackPhase.unavailable : PlaybackPhase.error, code);
  }

  Future<void> _savePosition({bool completed = false}) async {
    final current = _current;
    final owner = _owner;
    if (current == null || owner == null || !_valid(_epoch)) return;
    final value = position.inMilliseconds;
    if (!completed && value < 3000) return;
    await _store
        .saveAudioPosition(
          owner,
          current.id,
          current.version,
          completed || value >= current.durationMs - 5000 ? 0 : value,
        )
        .catchError((Object _) {});
  }

  Future<void> savePosition() => _savePosition();

  Future<void> changeSpeed(double value) async {
    if (!const [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0].contains(value)) return;
    _speed = value;
    if (_sourceReady) await _player.setSpeed(value);
    _publish();
    _emit();
  }

  void changeRepeat() {
    _repeat =
        RepeatAudio.values[(_repeat.index + 1) % RepeatAudio.values.length];
    _publish();
    _emit();
  }

  void _setShuffle(bool value) {
    _shuffle = value;
    if (_order.length < 2) return;
    final current = _order[_index];
    _order.sort();
    if (_shuffle) {
      _order.remove(current);
      _order.shuffle(_random);
      _order.insert(0, current);
    }
    _index = _order.indexOf(current);
  }

  void changeShuffle() {
    _setShuffle(!_shuffle);
    _publish();
    _emit();
  }

  void _stopTimers() {
    _checkpoint?.cancel();
    _rights?.cancel();
  }

  void _accountChanged() {
    if (_owner == null) return;
    if (_member.offlineOwner != _owner) {
      unawaited(close(keepPosition: false));
    }
  }

  Future<void> _discardSource() async {
    await _player.stop();
    await _player.clearAudioSources();
    await downloads?.proxy.close();
  }

  Future<void> close({bool keepPosition = true}) async {
    final save = keepPosition ? _savePosition() : Future<void>.value();
    ++_epoch;
    _stopTimers();
    _wantPlay = false;
    _resumeAfterInterruption = false;
    _owner = null;
    _localSource = false;
    unawaited(downloads?.proxy.close());
    _title = null;
    _order = [];
    _index = 0;
    _position = Duration.zero;
    _sourceReady = false;
    _system?.mediaItem.add(null);
    _state(PlaybackPhase.idle);
    // Issue pause immediately so account changes do not wait for network I/O.
    unawaited(_player.stop().catchError((Object _) {}));
    await save;
    await _run(() async {
      if (_title == null) await _discardSource();
    });
  }

  void _publish() {
    final handler = _system;
    if (handler == null) return;
    final current = _current;
    final visible = current != null && _phase != PlaybackPhase.unavailable;
    if (visible && handler.mediaItem.valueOrNull?.id != current.id) {
      handler.mediaItem.add(
        system.MediaItem(
          id: current.id,
          title: current.title,
          album: _title!.title,
          duration: duration,
          playable: true,
        ),
      );
    }
    handler.playbackState.add(
      system.PlaybackState(
        controls: visible
            ? [
                system.MediaControl.skipToPrevious,
                _wantPlay
                    ? system.MediaControl.pause
                    : system.MediaControl.play,
                system.MediaControl.skipToNext,
                system.MediaControl.stop,
              ]
            : const [],
        androidCompactActionIndices: visible ? const [0, 1, 2] : const [],
        systemActions: visible ? const {system.MediaAction.seek} : const {},
        processingState: switch (_phase) {
          PlaybackPhase.idle ||
          PlaybackPhase.unavailable => system.AudioProcessingState.idle,
          PlaybackPhase.loading => system.AudioProcessingState.loading,
          PlaybackPhase.buffering ||
          PlaybackPhase.reconnecting ||
          PlaybackPhase.seeking => system.AudioProcessingState.buffering,
          PlaybackPhase.completed => system.AudioProcessingState.completed,
          PlaybackPhase.error => system.AudioProcessingState.error,
          _ => system.AudioProcessingState.ready,
        },
        playing: visible && _wantPlay,
        updatePosition: position,
        bufferedPosition: _player.bufferedPosition,
        speed: _speed,
        queueIndex: current == null ? null : _order[_index],
        repeatMode: switch (_repeat) {
          RepeatAudio.off => system.AudioServiceRepeatMode.none,
          RepeatAudio.track => system.AudioServiceRepeatMode.one,
          RepeatAudio.queue => system.AudioServiceRepeatMode.all,
        },
        shuffleMode: _shuffle
            ? system.AudioServiceShuffleMode.all
            : system.AudioServiceShuffleMode.none,
      ),
    );
  }

  @override
  void dispose() {
    _disposed = true;
    ++_epoch;
    _member.removeListener(_accountChanged);
    _stopTimers();
    for (final listener in _listeners) {
      unawaited(listener.cancel());
    }
    _system?.mediaItem.add(null);
    _system?.playbackState.add(system.PlaybackState());
    _deviceClient?.close(force: true);
    _progress.dispose();
    unawaited(_player.dispose());
    super.dispose();
  }
}

class _SystemPlayback extends system.BaseAudioHandler {
  _SystemPlayback(this.owner);
  final AudioPlayback owner;
  @override
  Future<void> play() => owner.resume();
  @override
  Future<void> pause() => owner.pause();
  @override
  Future<void> stop() => owner.close();
  @override
  Future<void> seek(Duration position) => owner.seek(position);
  @override
  Future<void> skipToNext() => owner.skip(1);
  @override
  Future<void> skipToPrevious() => owner.skip(-1);
  @override
  Future<void> onTaskRemoved() => owner.close();
}
