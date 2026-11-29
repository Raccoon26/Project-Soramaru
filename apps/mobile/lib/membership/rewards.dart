import 'package:material_ui/material_ui.dart';

import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../photos/photo_view.dart';
import '../ui/design.dart';
import '../ui/feedback.dart';
import 'controller.dart';
import 'gateway.dart';

const rewardIcons = {
  'sun': Icons.wb_sunny_outlined,
  'star': Icons.star_outline,
  'flower': Icons.local_florist_outlined,
  'ribbon': Icons.workspace_premium_outlined,
};

const rewardLabels = {
  'welcome': 'ウェルカム',
  'days': '入会からの日数',
  'years': '入会記念年数',
  'birthday': 'お誕生日',
  'anniversary': '入会記念',
  'special': '特別記念',
  'manual': '公式からの贈り物',
  'individual': '個別のメッセージ',
};

class AppliedRewardMark extends StatelessWidget {
  const AppliedRewardMark(this.badge, {super.key});
  final Json badge;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: badge['label'] as String,
    child: Icon(
      rewardIcons[badge['icon']] ?? Icons.workspace_premium_outlined,
      size: 18,
      color: Palette.warning,
      semanticLabel: 'バッジ ${badge['label']}',
    ),
  );
}

class MemberRewardsPage extends StatefulWidget {
  const MemberRewardsPage(this.navigation, this.screen, this.id, {super.key});
  final NavigationController navigation;
  final Screen screen;
  final String? id;

  @override
  State<MemberRewardsPage> createState() => _MemberRewardsPageState();
}

class _MemberRewardsPageState extends State<MemberRewardsPage> {
  late final _member = widget.navigation.realMembership!;
  late final _owner = _member.memberId;
  late Future<Json> data = _load();
  bool busy = false;
  String? notice;
  final extra = <Json>[];
  String? cursor;
  bool pagingStarted = false;

  String get path => switch (widget.screen) {
    Screen.membership => '/v1/me/card',
    Screen.badges => '/v1/me/badges',
    Screen.badge => '/v1/me/badges/${widget.id}',
    Screen.cards => '/v1/me/message-cards',
    _ => '/v1/me/message-cards/${widget.id}',
  };

  Future<Json> _load({bool reconcile = true}) async {
    if (reconcile &&
        (widget.screen == Screen.badges || widget.screen == Screen.cards)) {
      try {
        await _member.community('/v1/me/rewards/sync', method: 'POST');
      } on MembershipFailure catch (error) {
        if (error.status != 429 && error.status != 503) rethrow;
      }
    }
    if (widget.screen == Screen.cards) {
      final values = await Future.wait([
        _member.community(path),
        _member.community('$path/birthday-opt-in'),
      ]);
      return {...values[0], 'birthday': values[1]};
    }
    final value = await _member.community(path);
    if (widget.screen == Screen.card &&
        value['readAt'] == null &&
        mounted &&
        _member.memberId == _owner) {
      try {
        await _member.community('$path/read', method: 'PUT');
      } on MembershipFailure catch (error) {
        if (error.status != 429 && error.status != 503) rethrow;
      }
    }
    return value;
  }

  void _reload({bool reconcile = true}) {
    setState(() {
      extra.clear();
      pagingStarted = false;
      data = _load(reconcile: reconcile);
    });
  }

  Future<void> _change(String path, Json body) async {
    if (busy || _member.memberId != _owner) return;
    setState(() {
      busy = true;
      notice = null;
    });
    try {
      final api = widget.navigation.community;
      if (api == null) {
        await _member.community(path, method: 'PUT', body: body);
      } else {
        await api.write(path, 'PUT', body: body);
      }
      if (mounted) {
        _reload();
      }
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => notice = error.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _more(String next) async {
    if (busy) return;
    setState(() {
      busy = true;
      notice = null;
    });
    try {
      final page = await _member.community(
        '$path?cursor=${Uri.encodeQueryComponent(next)}',
      );
      if (mounted && _member.memberId == _owner) {
        setState(() {
          extra.addAll((page['items'] as List).whereType<Json>());
          cursor = page['nextCursor'] as String?;
          pagingStarted = true;
        });
      }
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => notice = error.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget _art(Json item, String kind, {bool thumbnail = false}) {
    final api = widget.navigation.community;
    final icon = rewardIcons[item['icon']] ?? Icons.mail_outline;
    if (api?.hasPhotos == true && item['mediaId'] is String) {
      return RemotePhoto(
        api!,
        PhotoPointer(kind, item['id'] as String, item['mediaId'] as String),
        thumb: thumbnail,
        fit: BoxFit.cover,
      );
    }
    return Icon(icon, size: thumbnail ? 32 : 70, color: Palette.secondary);
  }

  Widget _memberCard(Json info) {
    final api = widget.navigation.community;
    final avatar = info['avatarMediaId'];
    final mark = info['appliedBadge'] as Json?;
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: Card(
          elevation: 0,
          color: Palette.warm,
          child: Padding(
            padding: const EdgeInsets.all(Space.edge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('ぐーもるそらまる', style: TypeStyles.heading),
                if (info['status'] == 'active') const Text('会員'),
                const SizedBox(height: Space.edge),
                Wrap(
                  spacing: Space.edge,
                  runSpacing: Space.gap,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (avatar is String &&
                        _owner != null &&
                        api?.hasPhotos == true)
                      SizedBox.square(
                        dimension: 72,
                        child: ClipOval(
                          child: RemotePhoto(
                            api!,
                            PhotoPointer('profile', _owner, avatar),
                            fit: BoxFit.cover,
                          ),
                        ),
                      )
                    else
                      const Icon(Icons.account_circle_outlined, size: 68),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          info['nickname'] as String,
                          style: TypeStyles.heading,
                        ),
                        Text('会員番号　${info['memberNumber']}'),
                        Text('入会日　${info['joinedDay']}'),
                        Text('入会から ${info['elapsedDays']}日'),
                      ],
                    ),
                  ],
                ),
                if (mark != null)
                  ListTile(
                    leading: Icon(rewardIcons[mark['icon']]),
                    title: Text(mark['label'] as String),
                  ),
                const Text('会員情報の表示用です。入場や本人確認には使えません。'),
              ],
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _content(Json value) {
    switch (widget.screen) {
      case Screen.membership:
        return [_memberCard(value)];
      case Screen.badges:
        final badges = (value['items'] as List).whereType<Json>().toList();
        return [
          if (badges.isEmpty) const Text('現在表示できるバッジはありません。'),
          if (badges.isNotEmpty)
            LayoutBuilder(
              builder: (context, constraints) {
                final scale = MediaQuery.textScalerOf(context).scale(1);
                final columns = constraints.maxWidth >= 330 && scale < 1.8
                    ? 3
                    : 2;
                final width =
                    (constraints.maxWidth - Space.gap * (columns - 1)) /
                    columns;
                return Wrap(
                  spacing: Space.gap,
                  runSpacing: Space.gap,
                  children: [
                    for (final badge in badges)
                      SizedBox(
                        width: width,
                        child: OutlinedButton(
                          onPressed: () async {
                            await widget.navigation.open<void>(
                              Destination(Screen.badge, badge['id'] as String),
                            );
                            if (mounted) _reload(reconcile: false);
                          },
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(
                              horizontal: Space.xs,
                              vertical: Space.gap,
                            ),
                          ),
                          child: Column(
                            children: [
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  color: badge['awardedAt'] == null
                                      ? Palette.divider
                                      : Palette.warm,
                                  shape: BoxShape.circle,
                                ),
                                child: SizedBox.square(
                                  dimension: 54,
                                  child: ClipOval(
                                    child: _art(
                                      badge,
                                      'badge',
                                      thumbnail: true,
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(height: Space.sm),
                              Text(
                                badge['label'] as String,
                                textAlign: TextAlign.center,
                              ),
                              Text(
                                badge['applied'] == 1
                                    ? '装着中'
                                    : badge['awardedAt'] == null
                                    ? '未獲得'
                                    : '獲得済み',
                                style: TypeStyles.caption,
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
        ];
      case Screen.badge:
        return [
          Center(
            child: SizedBox.square(dimension: 124, child: _art(value, 'badge')),
          ),
          Text(value['label'] as String, style: TypeStyles.heading),
          Text(value['description'] as String),
          Text(rewardLabels[value['rule']] ?? '入会特典'),
          if (value['awardedAt'] == null)
            const Text('未獲得')
          else if (value['wearable'] == 1)
            FilledButton(
              onPressed: busy
                  ? null
                  : () => _change('/v1/me/badges/applied', {
                      'badgeId': value['applied'] == 1 ? null : value['id'],
                    }),
              child: Text(value['applied'] == 1 ? 'バッジを外す' : 'バッジを装着する'),
            ),
        ];
      case Screen.cards:
        final rows = [...(value['items'] as List).whereType<Json>(), ...extra];
        final consent = value['birthday'] as Json;
        final next = pagingStarted ? cursor : value['nextCursor'] as String?;
        return [
          SwitchListTile(
            title: const Text('お誕生日カードを受け取る'),
            subtitle: Text(
              consent['available'] == true
                  ? '登録した月日をカードのお届けだけに使います。'
                  : 'プロフィール編集で誕生日の月日を登録できます。',
            ),
            value: consent['enabled'] == true,
            onChanged: busy || consent['available'] != true
                ? null
                : (enabled) =>
                      _change('$path/birthday-opt-in', {'enabled': enabled}),
          ),
          if (rows.isEmpty) const Text('届いたカードはまだありません。'),
          for (final row in rows)
            ListTile(
              leading: SizedBox.square(
                dimension: 44,
                child: _art(row, 'card', thumbnail: true),
              ),
              title: Text(row['title'] as String),
              subtitle: Text(
                '${row['day']}　${rewardLabels[row['kind']] ?? ''}${row['readAt'] == null ? '　未読' : ''}',
              ),
              onTap: () async {
                await widget.navigation.open<void>(
                  Destination(Screen.card, row['id'] as String),
                );
                if (mounted) _reload(reconcile: false);
              },
            ),
          if (next != null)
            OutlinedButton(
              onPressed: busy ? null : () => _more(next),
              child: const Text('次のカードを表示'),
            ),
        ];
      default:
        return [
          AspectRatio(
            aspectRatio: 1.6,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(Space.radius),
              child: ColoredBox(
                color: Palette.warm,
                child: _art(value, 'card'),
              ),
            ),
          ),
          const SizedBox(height: Space.gap),
          Text(value['title'] as String, style: TypeStyles.heading),
          Text(value['day'] as String),
          if (value['recipientName'] case final String name) Text('$name さんへ'),
          if (value['years'] case final int years) Text('入会 $years周年'),
          Text(value['body'] as String),
        ];
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: _member,
    builder: (_, _) {
      if (_member.memberId != _owner || _member.phase != MemberPhase.active) {
        return const StateNotice(ViewState.forbidden);
      }
      return FutureBuilder<Json>(
        future: data,
        builder: (_, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const StateNotice(ViewState.loading);
          }
          final value = snapshot.data;
          if (value == null) {
            final error = snapshot.error;
            return ListView(
              padding: const EdgeInsets.all(Space.edge),
              children: [
                Text(
                  error is MembershipFailure ? error.message : '読み込めませんでした。',
                ),
                OutlinedButton(onPressed: _reload, child: const Text('再読み込み')),
              ],
            );
          }
          return ListView(
            padding: const EdgeInsets.all(Space.edge),
            children: [
              if (notice != null)
                Semantics(liveRegion: true, child: Text(notice!)),
              if (busy) const LinearProgressIndicator(),
              ..._content(value),
            ],
          );
        },
      );
    },
  );
}

class MembershipTenure extends StatelessWidget {
  const MembershipTenure(this.navigation, {super.key});
  final NavigationController navigation;

  @override
  Widget build(BuildContext context) {
    final community = navigation.community;
    if (community == null) return const SizedBox.shrink();
    return ListenableBuilder(
      listenable: community,
      builder: (_, _) => FutureBuilder(
        future: community.read('/v1/me/card'),
        builder: (_, snapshot) {
          if (snapshot.data case final value?) {
            return Wrap(
              spacing: Space.gap,
              runSpacing: Space.xs,
              children: [
                Text('入会日　${value['joinedDay']}'),
                Text('入会から ${value['elapsedDays']}日'),
                if (value['appliedBadge'] case final Json badge)
                  Chip(
                    avatar: Icon(rewardIcons[badge['icon']]),
                    label: Text(badge['label'] as String),
                  ),
              ],
            );
          }
          return const SizedBox.shrink();
        },
      ),
    );
  }
}
