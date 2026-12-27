# stablecoin-payments

[English](README.md) · **日本語**

EVMチェーン上でERC-20の送金データ作成、残高取得、入金検証を行うTypeScript SDKです。

[Next.jsサンプルを起動する](examples/nextjs/README.ja.md)と、JPYC・USDCのQR決済を試せます。購入者がウォレットでQRコードを読み取って送金すると、アプリがviemで送金を検出し、SDKで入金を検証します。

SDKの初期化、金額変換、入金検証は [決済の実装](examples/nextjs/src/lib/payment.ts) で確認できます。

## EvmClient

| やりたいこと       | [メソッド](src/evm/client.ts)                | 戻り値                                                                   |
| ------------------ | -------------------------------------------- | ------------------------------------------------------------------------ |
| 送金データを作る   | `createPayment({ to, token, amount })`       | 未署名のトランザクション                                                 |
| 残高を取得する     | `getBalance({ address, token })`             | トークン単位の残高を表す文字列                                           |
| 入金を確かめる     | `verifyPayment({ to, token, amount, txId })` | `status` が `pending`、`verified`、`failed` のいずれかになるオブジェクト |
| 入金を自動検知する | `watchPayment(params)`                       | 監視を停止する関数                                                       |

金額はトークン単位の文字列で渡します。たとえば1 USDCなら `amount: '1'` です。入金検証では `txId` に取引ハッシュを渡します。

既定では、取引を含むブロックが `finalized` になるまで `verifyPayment()` は `pending` を返します。クライアントの作成時に、`confirmations` として `'safe'` または正の整数を指定することもできます。

## 入金の自動検知

取引ハッシュが分からない場合は、注文時に記録した検索開始ブロック番号（`bigint`、そのブロックを含む）を渡します。

```ts
const stop = client.watchPayment({
  to: merchantAddress,
  token: usdc,
  amount: '1',
  fromBlock: orderStartBlock,
  onPayment: ({ txId, eventIndex, blockNumber }) => {
    console.log(txId, eventIndex, blockNumber);
  },
  onError: (error) => console.error(error),
});
```

宛先・トークン・金額が一致する送金を検索し、クライアントの承認条件（既定は `finalized`）とレシートを確認してから、一度だけ通知して停止します。注文のキャンセルや期限切れ、画面の破棄時には `stop()` を呼んでください。

未確認の送金があるブロックを再確認しながら、新しいブロックも検索します。ブロックの再編成で前回の検索範囲の末尾が差し替わった場合は、`fromBlock` から再検索します。監視停止後の再編成は検知しません。

既定の再確認間隔は4秒です。`pollingInterval` でミリ秒単位に変更できます。RPCエラー時は `onError` に通知し、`onError` 自体が失敗しても監視を続けます。`onPayment` 内のエラーも通知しますが、入金通知は再実行しません。

複数の監視が同じ送金を通知することがあります。同じ宛先・トークン・金額の注文が重なると、購入者を特定できません。注文との対応付けと、チェーンID・取引ハッシュ・ログ番号による二重処理の防止はアプリ側で行ってください。
