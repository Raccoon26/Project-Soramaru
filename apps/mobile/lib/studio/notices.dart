import 'package:material_ui/material_ui.dart';

import '../membership/gateway.dart';
import '../navigation/destinations.dart';
import '../navigation/navigation_app.dart';
import '../photos/photo_view.dart';
import '../ui/design.dart';
import 'screens.dart';

class OfficialNotices extends StatefulWidget {
  const OfficialNotices(
    this.navigation, {
    super.key,
    this.id,
    this.linksOnly = false,
  });
  final NavigationController navigation;
  final String? id;
  final bool linksOnly;
  @override
  State<OfficialNotices> createState() => _OfficialNoticesState();
}

class _OfficialNoticesState extends State<OfficialNotices> {
  late Future<Json> _data = _load();

  Future<Json> _load() => widget.navigation.realMembership!.community(
    '/v1/notices${widget.id == null ? '' : '/${widget.id}'}',
  );

  Future<void> _external(BuildContext context, String url) async {
    final approved = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('外部サイトを開きますか？'),
        content: Text(Uri.parse(url).host),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('キャンセル'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('開く'),
          ),
        ],
      ),
    );
    if (approved != true) return;
    try {
      await studioChannel.invokeMethod<void>('openLink', {'url': url});
    } on Object {
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('リンクを開けませんでした。')));
      }
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _data,
    builder: (context, result) {
      if (result.connectionState != ConnectionState.done) {
        return const Center(child: CircularProgressIndicator());
      }
      final data = result.data;
      if (data == null) {
        return Center(
          child: TextButton(
            onPressed: () => setState(() => _data = _load()),
            child: const Text('再読み込み'),
          ),
        );
      }
      final rows = widget.id == null
          ? (data['items'] as List)
                .whereType<Json>()
                .where((row) => !widget.linksOnly || row['link'] != null)
                .toList()
          : [data];
      return ListView(
        padding: const EdgeInsets.all(Space.edge),
        children: [
          if (rows.isEmpty)
            Text(widget.linksOnly ? 'ご案内できるリンクはありません。' : '公開中のお知らせはありません。'),
          for (final item in rows) ...[
            ListTile(
              title: Text(item['title'] as String),
              subtitle: Text(
                '${jstDay(item['publishedAt'] as int)}  ${item['author']}',
              ),
              onTap: widget.id != null
                  ? null
                  : () => widget.navigation.open<void>(
                      Destination(Screen.notice, item['id'] as String),
                    ),
            ),
            if (item['important'] == 1) const Text('重要なお知らせ'),
            if (item['coverId'] case final String cover
                when widget.id != null &&
                    widget.navigation.community?.hasPhotos == true)
              AspectRatio(
                aspectRatio: 1.6,
                child: RemotePhoto(
                  widget.navigation.community!,
                  PhotoPointer('notice', item['id'] as String, cover),
                  thumb: false,
                ),
              ),
            if (widget.id != null) Text(item['description'] as String),
            if (item['link'] case final String link
                when widget.id != null || widget.linksOnly)
              OutlinedButton(
                onPressed: Uri.parse(link).host.endsWith('.invalid')
                    ? null
                    : () => _external(context, link),
                child: Text(
                  Uri.parse(link).host.endsWith('.invalid')
                      ? '合成リンク（開発用）'
                      : 'チケット・グッズの案内を開く',
                ),
              ),
          ],
        ],
      );
    },
  );
}
