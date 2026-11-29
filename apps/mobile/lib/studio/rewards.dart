import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../community/discovery.dart' show discoveryId;
import '../membership/controller.dart';
import '../membership/gateway.dart';
import '../membership/rewards.dart';
import '../navigation/navigation_app.dart';
import '../network/api_client.dart';
import '../photos/processing.dart';
import '../ui/design.dart';
import '../ui/feedback.dart';
import 'screens.dart' show jstDay, jstTime, utcFromJst;

const _base = '/v1/official/rewards';

class RewardStudio extends StatefulWidget {
  const RewardStudio(this.navigation, {super.key});
  final NavigationController navigation;

  @override
  State<RewardStudio> createState() => _RewardStudioState();
}

class _RewardStudioState extends State<RewardStudio> {
  late final member = widget.navigation.realMembership!;
  late final owner = member.memberId;
  late Future<Json> future = member.community(_base);

  void reload() => setState(() => future = member.community(_base));

  Future<void> edit(Json capability, [Json? original]) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => _RewardEditor(member, capability, original),
      ),
    );
    if (mounted && member.memberId == owner) reload();
  }

  Future<bool> confirm(String title, String text) async =>
      await showDialog<bool>(
        context: context,
        builder: (dialog) => AlertDialog(
          title: Text(title),
          content: Text(text),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialog, false),
              child: const Text('戻る'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(dialog, true),
              child: const Text('確認する'),
            ),
          ],
        ),
      ) ==
      true;

  Future<void> change(Json row, String action) async {
    int? changedAt;
    Json? estimate;
    try {
      if (action == 'release') {
        estimate = await member.community('$_base/${row['id']}');
      } else if (action == 'reschedule') {
        final now = DateTime.now().millisecondsSinceEpoch;
        final next = jstTime(now).add(const Duration(days: 1));
        final date = await showDatePicker(
          context: context,
          firstDate: next,
          lastDate: next.add(const Duration(days: 179)),
        );
        if (date == null || !mounted) return;
        changedAt = utcFromJst(date.year, date.month, date.day, 0, 0);
      }
    } on MembershipFailure catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.message)));
      }
      return;
    }
    if (!mounted || member.memberId != owner) return;
    final rule = row['rule'];
    final delivery = rule == 'manual' || rule == 'individual'
        ? '個別に指定した会員に配布します。'
        : '条件を満たす会員へ重複を防ぎながら順次配布します。';
    final title = switch (action) {
      'release' => '配布を設定しますか？',
      'stop' => '新しい配布を止めますか？',
      'reschedule' => '配布予定を変更しますか？',
      _ => '公開を取り消しますか？',
    };
    final text = switch (action) {
      'release' =>
        '${row['title']}\n${jstDay(row['publishAt'] as int)}（日本時間）\n$delivery\n${estimate?['candidateCount'] == null ? '対象は設定した条件に従います。' : '候補 ${estimate!['candidateCount']} 人${estimate['capped'] == true ? '以上' : ''}・書き込み目安 ${estimate['writeEstimate']} 行'}\n一度に処理できる数に上限があります。',
      'stop' => 'すでに受け取った会員は引き続き閲覧できます。',
      'reschedule' => '${jstDay(changedAt!)}（日本時間）から配布します。',
      _ => 'すでに配布した内容も表示されなくなります。',
    };
    if (!await confirm(title, text) || !mounted || member.memberId != owner) {
      return;
    }
    try {
      await member.community(
        '$_base/${row['id']}',
        method: 'PATCH',
        body: {'action': action, 'publishAt': ?changedAt},
        headers: {
          'If-Match': '"${row['version']}"',
          'Idempotency-Key': discoveryId(),
        },
      );
      if (mounted) reload();
    } on MembershipFailure catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.message)));
      }
    }
  }

  Future<void> issue(Json row) async {
    var recipient = '';
    final target = await showDialog<String>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('会員を指定して配布'),
        content: TextField(
          autocorrect: false,
          onChanged: (text) => recipient = text.trim(),
          decoration: const InputDecoration(labelText: '承認済みの配布先ID'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('戻る'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, recipient),
            child: const Text('配布する'),
          ),
        ],
      ),
    );
    if (target == null || !mounted || owner != member.memberId) return;
    try {
      final result = await member.community(
        '$_base/${row['id']}/issue',
        method: 'POST',
        body: {'memberId': target},
        headers: {'Idempotency-Key': discoveryId()},
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              result['issued'] == true ? '配布しました。' : '新しい配布はありませんでした。',
            ),
          ),
        );
      }
    } on MembershipFailure catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.message)));
      }
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: member,
    builder: (_, _) {
      if (member.memberId != owner) {
        return const StateNotice(ViewState.forbidden);
      }
      return FutureBuilder<Json>(
        future: future,
        builder: (_, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const StateNotice(ViewState.loading);
          }
          if (snapshot.data case final Json data) {
            final caps = (data['capabilities'] as List).whereType<Json>();
            final items = (data['items'] as List).whereType<Json>();
            return ListView(
              padding: const EdgeInsets.all(Space.edge),
              children: [
                for (final cap in caps)
                  OutlinedButton.icon(
                    onPressed: () => edit(cap),
                    icon: const Icon(Icons.add),
                    label: Text(
                      '${cap['category'] == 'badge' ? 'バッジ' : 'メッセージカード'}を作成　${cap['name']}',
                    ),
                  ),
                const Text('下書き・予約一覧・配布履歴', style: TypeStyles.heading),
                if (items.isEmpty) const Text('まだ登録がありません。'),
                for (final row in items)
                  ListTile(
                    leading: Icon(rewardIcons[row['icon']]),
                    title: Text(row['title'] as String),
                    subtitle: Text(switch (row['state']) {
                      'draft' => '下書き',
                      'withdrawn' => '公開終了',
                      _ when row['stopped'] == 1 => '新規配布停止',
                      _ =>
                        '${jstDay(row['publishAt'] as int)}　${(row['publishAt'] as int) > DateTime.now().millisecondsSinceEpoch ? '配布予定' : '公開中'}',
                    }),
                    trailing: PopupMenuButton<String>(
                      onSelected: (value) {
                        if (value == 'edit') {
                          edit(row, row);
                        } else if (value == 'issue') {
                          issue(row);
                        } else {
                          change(row, value);
                        }
                      },
                      itemBuilder: (_) => [
                        if (row['state'] == 'draft') ...const [
                          PopupMenuItem(value: 'edit', child: Text('編集')),
                          PopupMenuItem(value: 'release', child: Text('配布設定')),
                        ],
                        if (row['state'] == 'released') ...[
                          if (row['stopped'] != 1) ...[
                            if ((row['publishAt'] as int) >
                                DateTime.now().millisecondsSinceEpoch)
                              const PopupMenuItem(
                                value: 'reschedule',
                                child: Text('配布日を変更'),
                              ),
                            if ([
                              'manual',
                              'individual',
                              'special',
                            ].contains(row['rule']))
                              const PopupMenuItem(
                                value: 'issue',
                                child: Text('会員を指定して配布'),
                              ),
                            const PopupMenuItem(
                              value: 'stop',
                              child: Text('新しい配布を止める'),
                            ),
                          ],
                          const PopupMenuItem(
                            value: 'withdraw',
                            child: Text('公開を取り消す'),
                          ),
                        ],
                      ],
                    ),
                  ),
              ],
            );
          }
          final error = snapshot.error;
          return ListView(
            padding: const EdgeInsets.all(Space.edge),
            children: [
              Text(error is MembershipFailure ? error.message : '読み込めませんでした。'),
              OutlinedButton(onPressed: reload, child: const Text('再読み込み')),
            ],
          );
        },
      );
    },
  );
}

class _RewardEditor extends StatefulWidget {
  const _RewardEditor(this.member, this.capability, this.original);
  final MembershipController member;
  final Json capability;
  final Json? original;

  @override
  State<_RewardEditor> createState() => _RewardEditorState();
}

class _RewardEditorState extends State<_RewardEditor> {
  late final owner = widget.member.memberId;
  late final badge = widget.capability['category'] == 'badge';
  late final title = TextEditingController(
    text: widget.original?['title'] as String?,
  );
  late final message = TextEditingController(
    text: widget.original?['message'] as String?,
  );
  late final threshold = TextEditingController(
    text: '${widget.original?['threshold'] ?? 30}',
  );
  late String icon = widget.original?['icon'] as String? ?? 'sun';
  late String rule = widget.original?['rule'] as String? ?? 'welcome';
  late int scheduledAt = widget.original?['publishAt'] as int? ?? 0;
  late int? expiresAt = widget.original?['expiresAt'] as int?;
  late String? mediaId = widget.original?['mediaId'] as String?;
  late bool wearable = widget.original?['wearable'] != 0;
  late bool personalize = widget.original?['personalize'] == 1;
  bool busy = false;
  String? error;
  final requestKey = discoveryId();
  TransferCancel? transfer;
  ProcessedPhoto? artwork;

  Future<void> run(Future<void> Function() action) async {
    if (busy || owner != widget.member.memberId) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } on MembershipFailure catch (failure) {
      if (mounted) setState(() => error = failure.message);
    } on Object {
      if (mounted) setState(() => error = '保存できませんでした。内容を確認してください。');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> pick() => run(() async {
    final file = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      requestFullMetadata: false,
    );
    if (file == null) return;
    final image = await processPicked(file);
    if (mounted && owner == widget.member.memberId) {
      setState(() {
        artwork = image;
        mediaId = null;
      });
    }
  });

  Future<void> save() => run(() async {
    final name = title.text.trim(), body = message.text.trim();
    if (name.isEmpty || !badge && body.isEmpty) {
      throw const FormatException('Missing text');
    }
    final active = widget.member;
    if (artwork case final photo? when mediaId == null) {
      final id = discoveryId(), cancel = TransferCancel();
      transfer = cancel;
      const publications = '/v1/official/publications';
      await active.community(
        publications,
        method: 'POST',
        body: {
          'id': id,
          'identityId': widget.capability['identityId'],
          'kind': 'gallery',
        },
        headers: {'Idempotency-Key': discoveryId()},
      );
      Future<String> upload(
        List<int> bytes,
        String hash,
        String use, [
        String? variant,
      ]) async {
        final path = '$publications/$id/uploads';
        final info = await active.community(
          path,
          method: 'POST',
          headers: {'Idempotency-Key': discoveryId()},
          body: {
            'purpose': use,
            'bytes': bytes.length,
            'sha256': hash,
            'variantId': ?variant,
          },
        );
        final media = info['id'] as String;
        await active.studioUpload(
          '$path/$media/body',
          'image/jpeg',
          bytes.length,
          Stream.value(bytes),
          cancel,
          (_) {},
        );
        await active.community(
          '$path/$media/complete',
          method: 'POST',
          body: {},
        );
        return media;
      }

      final root = await upload(photo.full, photo.hash, 'gallery');
      await upload(photo.thumb, photo.thumbHash, 'thumbnail', root);
      mediaId = root;
    }
    if (!mounted || owner != active.memberId) return;
    final prior = widget.original;
    final bodyData = {
      'category': badge ? 'badge' : 'card',
      'identityId': widget.capability['identityId'],
      'title': name,
      'message': body,
      'icon': icon,
      'rule': rule,
      'threshold': rule == 'days' || rule == 'years'
          ? int.parse(threshold.text)
          : 0,
      'mediaId': mediaId,
      'publishAt': scheduledAt,
      'expiresAt': expiresAt,
      'wearable': wearable,
      'personalize': personalize,
    };
    await active.community(
      prior == null ? _base : '$_base/${prior['id']}',
      method: prior == null ? 'POST' : 'PATCH',
      headers: {
        'Idempotency-Key': requestKey,
        if (prior != null) 'If-Match': '"${prior['version']}"',
      },
      body: {if (prior != null) 'action': 'edit', ...bodyData},
    );
    if (mounted) Navigator.pop(context);
  });

  Future<void> date({required bool expiry}) async {
    final today = jstTime(DateTime.now().millisecondsSinceEpoch);
    final selected = await showDatePicker(
      context: context,
      firstDate: today,
      lastDate: today.add(const Duration(days: 180)),
    );
    if (selected == null || !mounted) return;
    final at = utcFromJst(
      selected.year,
      selected.month,
      selected.day + (expiry ? 1 : 0),
      0,
      0,
    );
    setState(() {
      if (expiry) {
        expiresAt = at;
      } else {
        scheduledAt = at;
      }
    });
  }

  @override
  void dispose() {
    transfer?.cancel();
    title.dispose();
    message.dispose();
    threshold.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final rules = badge
        ? ['welcome', 'days', 'years', 'special', 'manual']
        : ['welcome', 'birthday', 'anniversary', 'special', 'individual'];
    return Scaffold(
      appBar: AppBar(title: Text(badge ? 'バッジを作成' : 'メッセージカードを作成')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(Space.edge),
          children: [
            if (error != null) Semantics(liveRegion: true, child: Text(error!)),
            if (busy) const LinearProgressIndicator(),
            TextField(
              controller: title,
              enabled: !busy,
              maxLength: 100,
              decoration: const InputDecoration(labelText: '名前・タイトル'),
            ),
            TextField(
              controller: message,
              enabled: !busy,
              maxLines: 4,
              maxLength: 600,
              decoration: InputDecoration(labelText: badge ? '説明' : 'メッセージ'),
            ),
            DropdownButton<String>(
              value: rule,
              isExpanded: true,
              items: [
                for (final item in rules)
                  DropdownMenuItem(
                    value: item,
                    child: Text(rewardLabels[item]!),
                  ),
              ],
              onChanged: busy ? null : (value) => setState(() => rule = value!),
            ),
            if (rule == 'days' || rule == 'years')
              TextField(
                controller: threshold,
                enabled: !busy,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: rule == 'days' ? '経過日数' : '周年',
                ),
              ),
            DropdownButton<String>(
              value: icon,
              items: [
                for (final item in rewardIcons.entries)
                  DropdownMenuItem(value: item.key, child: Icon(item.value)),
              ],
              onChanged: busy ? null : (value) => setState(() => icon = value!),
            ),
            Wrap(
              children: [
                TextButton(
                  onPressed: busy ? null : pick,
                  child: Text(mediaId == null ? '画像を選ぶ' : '登録済みの画像を変更'),
                ),
                TextButton(
                  onPressed: busy ? null : () => date(expiry: false),
                  child: Text(
                    scheduledAt == 0 ? '配布日を選ぶ（日本時間）' : jstDay(scheduledAt),
                  ),
                ),
                TextButton(
                  onPressed: busy ? null : () => date(expiry: true),
                  child: Text(
                    expiresAt == null
                        ? '公開期限を設定'
                        : '${jstDay(expiresAt! - 1)} まで',
                  ),
                ),
              ],
            ),
            if (badge)
              SwitchListTile(
                value: wearable,
                onChanged: busy
                    ? null
                    : (value) => setState(() => wearable = value),
                title: const Text('公開バッジとして表示・装着する'),
              )
            else
              SwitchListTile(
                value: personalize,
                onChanged: busy
                    ? null
                    : (value) => setState(() => personalize = value),
                title: const Text('宛名にニックネームを表示する'),
              ),
            const Text('プレビュー', style: TypeStyles.heading),
            if (artwork case final photo?)
              AspectRatio(
                aspectRatio: badge ? 1 : 1.6,
                child: Image.memory(photo.thumb, fit: BoxFit.contain),
              )
            else
              Icon(rewardIcons[icon], size: 64),
            ValueListenableBuilder(
              valueListenable: title,
              builder: (_, value, _) => Text(value.text),
            ),
            ValueListenableBuilder(
              valueListenable: message,
              builder: (_, value, _) => Text(value.text),
            ),
            FilledButton(
              onPressed: busy ? null : save,
              child: const Text('下書きを保存'),
            ),
          ],
        ),
      ),
    );
  }
}
