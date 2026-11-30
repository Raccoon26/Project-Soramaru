import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../audio/downloads.dart';
import '../community/discovery.dart' show discoveryId;
import '../membership/controller.dart';
import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../ui/feedback.dart';
import 'inbox.dart';
import 'push.dart';

class NotificationSettings extends StatefulWidget {
  const NotificationSettings(this.member, {super.key, this.push});
  final MembershipController member;
  final MobilePush? push;
  @override
  State<NotificationSettings> createState() => _NotificationSettingsState();
}

class _NotificationSettingsState extends State<NotificationSettings> {
  late Future<Json> _preferences = _load();
  bool _busy = false;
  String? _error;

  Future<Json> _load() =>
      widget.member.community('/v1/me/notification-preferences');

  Future<void> _update(Json current, String? kind, bool value) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final muted = (current['muted'] as List).cast<String>().toSet();
    if (kind != null) {
      if (value) {
        muted.remove(kind);
      } else {
        muted.add(kind);
      }
    }
    try {
      final next = await widget.member.community(
        '/v1/me/notification-preferences',
        method: 'PUT',
        body: {
          'version': current['version'],
          'enabled': kind == null ? value : current['enabled'],
          'muted': muted.toList(),
        },
      );
      if (mounted) setState(() => _preferences = Future.value(next));
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _preferences,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return const StateNotice(ViewState.loading);
      }
      final preferences = snapshot.data;
      if (preferences == null) {
        return Center(
          child: TextButton(
            onPressed: () => setState(() => _preferences = _load()),
            child: const Text('再読み込み'),
          ),
        );
      }
      final enabled = preferences['enabled'] == true;
      final muted = (preferences['muted'] as List).cast<String>();
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('通知を受け取るには、端末の通知設定でも許可してください。アプリ内のお知らせは引き続き確認できます。'),
          SwitchListTile(
            title: const Text('プッシュ通知'),
            value: enabled,
            onChanged: _busy
                ? null
                : (value) => _update(preferences, null, value),
          ),
          if (widget.push case final push?)
            TextButton(
              onPressed: () => push.synchronize(widget.member, request: true),
              child: const Text('端末の通知を許可する'),
            ),
          TextButton(
            onPressed: () async {
              try {
                await pushPlatform.invokeMethod<void>('settings');
              } on PlatformException {
                if (mounted) setState(() => _error = '端末の設定から通知の許可を変更してください。');
              } on MissingPluginException {
                if (mounted) setState(() => _error = '端末の設定から通知の許可を変更してください。');
              }
            },
            child: const Text('端末の通知設定を開く'),
          ),
          if (_error case final error?) ...[
            Text(error),
            TextButton(
              onPressed: () => setState(() {
                _error = null;
                _preferences = _load();
              }),
              child: const Text('再読み込み'),
            ),
          ],
          for (final pair in notificationLabels.entries)
            SwitchListTile(
              title: Text(pair.value),
              value: !muted.contains(pair.key),
              onChanged: _busy
                  ? null
                  : (value) => _update(preferences, pair.key, value),
            ),
        ],
      );
    },
  );
}

class AppSettings extends StatefulWidget {
  const AppSettings(this.navigation, {super.key});
  final NavigationController navigation;
  @override
  State<AppSettings> createState() => _AppSettingsState();
}

class _AppSettingsState extends State<AppSettings> {
  String? _notice;

  @override
  Widget build(BuildContext context) {
    final n = widget.navigation;
    final audio = n.audio;
    final downloads = n.downloads;
    final cache = PaintingBinding.instance.imageCache;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (audio != null)
          ListenableBuilder(
            listenable: audio,
            builder: (context, _) => Column(
              children: [
                DropdownButtonFormField<double>(
                  isExpanded: true,
                  initialValue: audio.speed,
                  decoration: const InputDecoration(labelText: '再生速度'),
                  items: [
                    for (final speed in const [
                      0.5,
                      0.75,
                      1.0,
                      1.25,
                      1.5,
                      1.75,
                      2.0,
                    ])
                      DropdownMenuItem(value: speed, child: Text('× $speed')),
                  ],
                  onChanged: (value) {
                    if (value != null) audio.changeSpeed(value);
                  },
                ),
                SwitchListTile(
                  title: const Text('シャッフル'),
                  value: audio.shuffle,
                  onChanged: (_) => audio.changeShuffle(),
                ),
                ListTile(
                  title: const Text('繰り返し'),
                  subtitle: Text(switch (audio.repeat.name) {
                    'track' => '1曲',
                    'queue' => 'すべて',
                    _ => 'オフ',
                  }),
                  onTap: audio.changeRepeat,
                ),
              ],
            ),
          ),
        if (downloads != null && n.realMembership?.phase == MemberPhase.active)
          ListenableBuilder(
            listenable: downloads,
            builder: (context, _) => Column(
              children: [
                SwitchListTile(
                  title: const Text('Wi-Fi接続時のみダウンロード'),
                  value: downloads.wifiOnly,
                  onChanged: (value) => downloads.configure(wifi: value),
                ),
                DropdownButtonFormField<int>(
                  isExpanded: true,
                  initialValue: downloads.limit,
                  decoration: const InputDecoration(labelText: 'ダウンロード容量の上限'),
                  items: [
                    for (final cap in Downloads.limits)
                      DropdownMenuItem(
                        value: cap,
                        child: Text('${cap >> 20} MiB'),
                      ),
                  ],
                  onChanged: (value) => downloads.configure(cap: value),
                ),
                ListTile(
                  title: const Text('ダウンロードした音声'),
                  subtitle: Text('${downloads.used} バイト'),
                  onTap: () => n.open(const Destination(Screen.downloads)),
                ),
              ],
            ),
          ),
        const Text('モバイル回線でのストリーミングや写真の表示には通信量がかかります。'),
        ListTile(
          title: const Text('画像メモリーキャッシュ'),
          subtitle: Text('${cache.currentSizeBytes} バイト'),
        ),
        OutlinedButton(
          onPressed: () {
            cache.clear();
            setState(() => _notice = '画像キャッシュを消去しました。');
          },
          child: const Text('画像キャッシュを消去'),
        ),
        const Text('ダウンロード音声、下書き、最近の閲覧や検索、認証データは各機能で管理します。'),
        if (_notice case final notice?) Text(notice),
        ListTile(
          title: const Text('アプリ情報'),
          onTap: () => n.open(const Destination(Screen.version)),
        ),
        ListTile(
          title: const Text('オープンソースライセンス'),
          onTap: () => n.open(const Destination(Screen.licenses)),
        ),
      ],
    );
  }
}

const _ticketTypes = {
  'account': '会員登録・ログイン',
  'community': '投稿・コメント',
  'playback': '音声再生',
  'download': 'ダウンロード',
  'notification': '通知',
  'rewards': 'バッジ・カード',
  'moderation': '通報・利用制限',
  'privacy': '個人情報・アカウント削除',
  'other': 'その他',
};

class SupportForm extends StatefulWidget {
  const SupportForm(this.member, {super.key});
  final MembershipController member;
  @override
  State<SupportForm> createState() => _SupportFormState();
}

class _SupportFormState extends State<SupportForm> {
  final _title = TextEditingController(), _body = TextEditingController();
  String _category = 'account';
  String? _key, _notice;
  bool _sending = false;
  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_sending || _title.text.trim().isEmpty || _body.text.trim().isEmpty) {
      return;
    }
    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        scrollable: true,
        title: const Text('お問い合わせを送信しますか？'),
        content: Text(_title.text),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('戻る'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('送信'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted || _sending) return;
    setState(() => _sending = true);
    try {
      final response = await widget.member.community(
        '/v1/help/tickets',
        method: 'POST',
        headers: {'Idempotency-Key': _key ??= discoveryId()},
        body: {
          'category': _category,
          'title': _title.text.trim(),
          'body': _body.text.trim(),
        },
      );
      if (!mounted) return;
      _title.clear();
      _body.clear();
      _key = null;
      setState(() => _notice = '受け付けました。受付番号 ${response['id']}');
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => _notice = error.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(16),
    children: [
      const Text('パスワード、認証コード、住所は送信しないでください。'),
      DropdownButtonFormField<String>(
        isExpanded: true,
        itemHeight: null,
        initialValue: _category,
        decoration: const InputDecoration(labelText: '種類'),
        items: [
          for (final option in _ticketTypes.entries)
            DropdownMenuItem(value: option.key, child: Text(option.value)),
        ],
        onChanged: _sending
            ? null
            : (value) {
                _category = value!;
                _key = null;
              },
      ),
      TextField(
        controller: _title,
        enabled: !_sending,
        maxLength: 100,
        decoration: const InputDecoration(labelText: '件名'),
        onChanged: (_) => _key = null,
      ),
      TextField(
        controller: _body,
        enabled: !_sending,
        maxLength: 3000,
        minLines: 4,
        maxLines: 8,
        decoration: const InputDecoration(labelText: 'お問い合わせ内容'),
        onChanged: (_) => _key = null,
      ),
      FilledButton(
        onPressed: _sending ? null : _send,
        child: const Text('内容を確認する'),
      ),
      if (_notice case final notice?) SelectableText(notice),
    ],
  );
}

class DeleteAccount extends StatefulWidget {
  const DeleteAccount(this.member, {super.key});
  final MembershipController member;
  @override
  State<DeleteAccount> createState() => _DeleteAccountState();
}

class _DeleteAccountState extends State<DeleteAccount> {
  final _email = TextEditingController(), _password = TextEditingController();
  late final _receipt = widget.member.newDeletionReceipt();
  bool _busy = false;
  String? _notice;
  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _remove() async {
    if (_busy || _email.text.trim().isEmpty || _password.text.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        scrollable: true,
        title: const Text('アカウントを削除しますか？'),
        content: const Text('申し込み後すぐに利用できなくなります。元に戻すことはできません。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('キャンセル'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('削除を申し込む'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true || _busy) return;
    setState(() => _busy = true);
    try {
      await widget.member.deleteAccount(
        _email.text.trim(),
        _password.text,
        _receipt,
      );
      if (mounted) setState(() => _notice = '削除を受け付けました。');
    } on MembershipFailure catch (error) {
      if (mounted) setState(() => _notice = error.message);
    } finally {
      if (mounted) {
        _password.clear();
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(16),
    children: [
      const Text(
        'プロフィール、投稿、コメント、写真、保存したリスト、バッジ、カード、通知、端末セッションとこの端末のダウンロードや下書きを整理します。安全のために必要な最小限の記録を分けて保管する場合があります。',
      ),
      const SizedBox(height: 12),
      const Text('受付後の照会に必要です。次のコードを安全な場所に保存してください。'),
      SelectableText(_receipt),
      AutofillGroup(
        child: Column(
          children: [
            TextField(
              controller: _email,
              enabled: !_busy,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'メールアドレス'),
              autofillHints: const [AutofillHints.username],
            ),
            TextField(
              controller: _password,
              enabled: !_busy,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'パスワード'),
              autofillHints: const [AutofillHints.password],
            ),
          ],
        ),
      ),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: _busy ? null : _remove,
        child: const Text('本人確認して続ける'),
      ),
      if (_notice case final notice?) Text(notice),
    ],
  );
}
