# stablecoin-payments

EVMチェーン上のERC-20送金を扱うTypeScript SDKです。

**QR決済の実装は [examples/nextjs/src/lib/payment.ts](examples/nextjs/src/lib/payment.ts) から読めます。** 冒頭にSDKの初期化、QRコード用の金額変換、入金検証をまとめています。後半は外部ウォレットからの送金を自動で見つけるためのviemの処理です。

[Next.jsサンプルを起動する](examples/nextjs/README.md)

## SDKの主なメソッド

| やりたいこと     | [EvmClient](src/evm/client.ts) のメソッド    | 戻り値                                                   |
| ---------------- | -------------------------------------------- | -------------------------------------------------------- |
| 送金データを作る | `createPayment({ to, token, amount })`       | 未署名のトランザクション                                 |
| 残高を取得する   | `getBalance({ address, token })`             | トークン単位の残高を表す文字列                           |
| 入金を確かめる   | `verifyPayment({ to, token, amount, txId })` | `pending`、`verified`、`failed` のいずれかを含む検証結果 |

金額はトークン単位の文字列で渡します。たとえば1 USDCなら `amount: '1'` です。サンプルでは外部ウォレットが署名と送信を行い、アプリは検出した取引を `verifyPayment()` で確認します。
