import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../membership/controller.dart';
import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../ui/feedback.dart';

const notificationLabels = {
  'comment.created': '投稿にコメントが届きました',
  'reply.created': 'コメントに返信が届きました',
  'reaction.added': 'いいねが届きました',
  'official.post': '公式の投稿が公開されました',
  'official.notice': '公式からのお知らせ',
  'official.word': '今日のヒトコトが公開されました',
  'official.voice': '新しいVOICEが公開されました',
  'official.radio': '新しいRADIOが公開されました',
  'official.gallery': '新しいGALLERYが公開されました',
  'badge.awarded': 'バッジを獲得しました',
  'card.delivered': 'メッセージカードが届きました',
  'welcome_card.delivered': 'ウェルカムカードが届きました',
  'birthday_card.delivered': 'お誕生日カードが届きました',
  'anniversary_card.delivered': '入会記念カードが届きました',
  'personal.notice': 'あなたへのお知らせ',
  'service.notice': 'サービスからのお知らせ',
};

final _identifier = RegExp(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$');

Destination? notificationDestination(Json item) {
  final id = item['targetId'];
  final post = item['postId'];
  final comment = item['commentId'];
  if (id is! String || !_identifier.hasMatch(id)) return null;
  return switch (item['targetKind']) {
    'post' when comment is String && _identifier.hasMatch(comment) =>
      Destination(Screen.comments, id, comment),
    'post' => Destination(Screen.post, id),
    'comment' when post is String && _identifier.hasMatch(post) => Destination(
      Screen.comments,
      post,
      comment is String && _identifier.hasMatch(comment) ? comment : id,
    ),
    'badge' => Destination(Screen.badge, id),
    'card' => Destination(Screen.card, id),
    'gallery' => Destination(Screen.album, id),
    'notice' => Destination(Screen.notice, id),
    'word' => const Destination(Screen.today),
    'voice' || 'radio' => Destination(Screen.voiceDetail, id),
    'personal' => Destination(Screen.personal, id),
    _ => null,
  };
}

class NotificationInbox extends StatefulWidget {
  const NotificationInbox(this.navigation, {super.key, this.personal = false});
  final NavigationController navigation;
  final bool personal;

  @override
  State<NotificationInbox> createState() => _NotificationInboxState();
}

class _NotificationInboxState extends State<NotificationInbox> {
  MembershipController get member => widget.navigation.realMembership!;
  final _items = <String, Json>{};
  String? _cursor, _error;
  bool _loading = true, _marking = false;
  bool _personalOnly = false;
  int _epoch = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_load(reset: true));
  }

  Future<void> _load({bool reset = false}) async {
    if (!reset && (_loading || _cursor == null)) return;
    final epoch = ++_epoch;
    final owner = member.memberId;
    setState(() {
      _loading = true;
      _error = null;
    });
    final path = widget.personal || _personalOnly
        ? '/v1/notifications/personal'
        : '/v1/notifications';
    try {
      final response = await member.community(
        reset ? path : '$path?cursor=${Uri.encodeQueryComponent(_cursor!)}',
      );
      if (!mounted || member.memberId != owner || epoch != _epoch) return;
      setState(() {
        if (reset) _items.clear();
        for (final item in (response['items'] as List).whereType<Json>()) {
          _items[item['id'] as String] = item;
        }
        _cursor = response['nextCursor'] as String?;
      });
      if (reset) unawaited(widget.navigation.refreshUnread());
    } on MembershipFailure catch (error) {
      if (mounted && epoch == _epoch) setState(() => _error = error.message);
    } finally {
      if (mounted && epoch == _epoch) setState(() => _loading = false);
    }
  }

  Future<void> _markAll() async {
    if (_marking) return;
    setState(() => _marking = true);
    try {
      await member.community('/v1/notifications/read-all', method: 'PUT');
      if (mounted) await _load(reset: true);
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _marking = false);
    }
  }

  Future<void> _open(String id) async {
    if (_marking) return;
    setState(() => _marking = true);
    try {
      final item = await member.community('/v1/notifications/$id');
      final destination = notificationDestination(item);
      if (!mounted || destination == null) return;
      try {
        await member.community('/v1/notifications/$id/read', method: 'PUT');
        final previous = _items[id];
        if (mounted && previous != null) {
          setState(() => _items[id] = {...previous, 'read': true});
        }
      } on MembershipFailure catch (error) {
        if (error.code == 'not_found') rethrow;
        if (mounted) setState(() => _error = '既読にできませんでした。');
      }
      if (!mounted) return;
      unawaited(widget.navigation.refreshUnread());
      unawaited(widget.navigation.open(destination));
    } on MembershipFailure catch (error) {
      if (mounted) {
        setState(
          () =>
              _error = error.status == 404 ? 'この通知の内容は表示できません。' : error.message,
        );
      }
    } finally {
      if (mounted) setState(() => _marking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _items.values.toList(growable: false);
    return RefreshIndicator(
      onRefresh: () => _load(reset: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: items.length + 2,
        itemBuilder: (context, index) {
          if (index == 0) {
            return Wrap(
              children: [
                if (!widget.personal)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: FilterChip(
                      label: const Text('あなたへのお知らせ'),
                      selected: _personalOnly,
                      onSelected: _loading
                          ? null
                          : (selected) {
                              setState(() {
                                _personalOnly = selected;
                                _items.clear();
                                _cursor = null;
                              });
                              unawaited(_load(reset: true));
                            },
                    ),
                  ),
                if (!widget.personal)
                  TextButton(
                    onPressed: _marking ? null : _markAll,
                    child: const Text('すべて既読にする'),
                  ),
              ],
            );
          }
          if (index == items.length + 1) {
            if (_loading) return const StateNotice(ViewState.loading);
            if (_error case final error?) {
              return Column(
                children: [
                  Text(error),
                  TextButton(
                    onPressed: () => _load(reset: true),
                    child: const Text('再読み込み'),
                  ),
                ],
              );
            }
            if (items.isEmpty) {
              return const Padding(
                padding: EdgeInsets.all(16),
                child: Text('お知らせはありません。'),
              );
            }
            return _cursor == null
                ? const SizedBox.shrink()
                : TextButton(onPressed: _load, child: const Text('さらに表示'));
          }
          final item = items[index - 1];
          final label = notificationLabels[item['kind']] ?? 'お知らせ';
          final at = DateTime.fromMillisecondsSinceEpoch(
            item['createdAt'] as int,
            isUtc: true,
          ).add(const Duration(hours: 9));
          final date = '${at.year}/${at.month}/${at.day}';
          return ListTile(
            leading: Icon(
              item['read'] == true
                  ? Icons.notifications_none
                  : Icons.notifications_active_outlined,
            ),
            title: Text(label),
            subtitle: Text(item['read'] == true ? date : '未読 · $date'),
            onTap: _marking ? null : () => _open(item['id'] as String),
          );
        },
      ),
    );
  }
}

class PersonalNotice extends StatefulWidget {
  const PersonalNotice(this.member, this.id, {super.key});
  final MembershipController member;
  final String id;
  @override
  State<PersonalNotice> createState() => _PersonalNoticeState();
}

class _PersonalNoticeState extends State<PersonalNotice> {
  late var _future = widget.member.community(
    '/v1/notifications/personal/${widget.id}',
  );
  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _future,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return const StateNotice(ViewState.loading);
      }
      if (snapshot.data case final data?) {
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              data['title'] as String,
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            Text(data['issuer'] as String),
            const SizedBox(height: 12),
            SelectableText(data['body'] as String),
          ],
        );
      }
      return Center(
        child: TextButton(
          onPressed: () => setState(() {
            _future = widget.member.community(
              '/v1/notifications/personal/${widget.id}',
            );
          }),
          child: const Text('お知らせを表示できません。もう一度試す'),
        ),
      );
    },
  );
}
