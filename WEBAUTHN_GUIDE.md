# パスキー実装と検証

登録と認証は SimpleWebAuthn を使います。サーバーは正確な Origin、RP ID、ユーザー確認と存在確認、公開鍵と署名、必要な署名カウンターを検証します。許可アルゴリズムは ES256 と RS256 です。チャレンジはハッシュで管理し、本人・権限・用途・セッションと結び付け、90秒以内に一度だけ処理します。

- ローカルの RP ID は `localhost`、Origin は `http://localhost:8790` です。
- 重要な変更は変更内容を正規化して照合し、60秒以内に使い切る追加認証を要求します。
- Chromium の仮想認証器でブラウザー登録・署名、発行クッキー、追加認証を検証します。Windows Hello、実物のセキュリティキー、同期パスキーの相互運用は DEV-17 の端末検証です。
- 運営向け公開アドレスには HTTPS を使います。RP ID 選定後のアドレス変更は既存パスキーの再登録に影響します。

[W3C WebAuthn](https://www.w3.org/TR/webauthn-3/) · [SimpleWebAuthn](https://simplewebauthn.dev/docs/packages/server)
