# stablecoin-payments

[English](README.md) · **日本語**

EVMチェーン上でERC-20の送金データ作成、残高取得、入金検証を行うTypeScript SDKです。

[Next.jsサンプルを起動する](examples/nextjs/README.ja.md)と、JPYC・USDCのQR決済を試せます。購入者がウォレットでQRコードを読み取って送金すると、アプリがviemで送金を検出し、SDKで入金を検証します。

SDKの初期化、金額変換、入金検証は [決済の実装](examples/nextjs/src/lib/payment.ts) で確認できます。

## EvmClient

| やりたいこと     | [メソッド](src/evm/client.ts)                            | 戻り値                                                                   |
| ---------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| 送金データを作る | `createPayment({ to, token, amount })`                   | 未署名のトランザクション                                                 |
| 残高を取得する   | `getBalance({ address, token })`                         | トークン単位の残高を表す文字列                                           |
| 入金を確かめる   | `verifyPayment({ to, token, amount, txId })`             | `status` が `pending`、`verified`、`failed` のいずれかになるオブジェクト |
| 入金を探す       | `findPayment({ to, token, amount, fromBlock, toBlock })` | 最初に検証できた入金または `null`                                        |

金額はトークン単位の文字列で渡します。たとえば1 USDCなら `amount: '1'` です。入金検証では `txId` に取引ハッシュを渡します。

既定では、取引を含むブロックが `finalized` になるまで `verifyPayment()` は `pending` を返します。クライアントの作成時に、`confirmations` として `'safe'` または正の整数を指定することもできます。

## 入金を検索する

取引ハッシュが分かる場合は `verifyPayment()` でその取引を検証します。分からない場合は `findPayment()` でERC-20の送金を一度だけ検索し、ブロック番号、ログ番号の昇順で最初に検証できた入金を取得します。

```ts
const payment = await client.findPayment({
  to: merchantAddress,
  token: JPYC,
  amount: '1000',
  fromBlock: 1000000n,
  toBlock: 1001000n,
});

if (payment) {
  console.log(payment.txId, payment.eventIndex, payment.blockNumber, payment.from);
}
```

`to` に送金先アドレス、`token` にコントラクトアドレスと小数桁数を含むトークン情報、`amount` にトークン単位の金額を文字列で渡します。金額が完全に一致する送金だけが対象です。自己送金は除外します。

ブロック番号は0以上の `bigint` で指定し、検索範囲には両端を含みます。`fromBlock` から、`toBlock` と `confirmations` を満たす最新ブロックのうち、番号が小さい方まで検索します。`toBlock` を省略すると、承認条件を満たす最新ブロックまで検索します。承認数を整数で指定した場合、取引を含むブロックを1承認目として数えます。

戻り値には取引ハッシュ（`txId`）、ログ番号（`eventIndex`）、ブロック番号（`blockNumber`）、送金元アドレス（`from`）が含まれます。承認待ちで検索範囲全体が対象外の場合など、検証済みの入金が見つからないときは `null` を返します。`fromBlock > toBlock` などの不正な入力、チェーンIDの不一致、RPC障害、不正なRPC応答は例外になります。

送金先、トークン、金額が同じ注文は区別できません。同じ検索を繰り返すと、同じ入金が返ることがあります。ポーリングとその間隔、タイムアウト、注文との紐付け、二重計上の防止はアプリ側で管理してください。`chainId`、`txId`、`eventIndex` の組み合わせで入金を識別できます。
