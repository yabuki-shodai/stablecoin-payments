# stablecoin-payments

[English](README.md) · **日本語**

EVMチェーン上でERC-20の送金データ作成、残高取得、入金検証を行うTypeScript SDKです。

[Next.jsサンプルを起動する](examples/nextjs/README.ja.md)と、JPYC・USDCのQR決済を試せます。購入者がウォレットでQRコードを読み取って送金すると、アプリがviemで送金を検出し、SDKで入金を検証します。

SDKの初期化、金額変換、入金検証は [決済の実装](examples/nextjs/src/lib/payment.ts) で確認できます。

## EvmClient

| やりたいこと     | [メソッド](src/evm/client.ts)                | 戻り値                                                                   |
| ---------------- | -------------------------------------------- | ------------------------------------------------------------------------ |
| 送金データを作る | `createPayment({ to, token, amount })`       | 未署名のトランザクション                                                 |
| 残高を取得する   | `getBalance({ address, token })`             | トークン単位の残高を表す文字列                                           |
| 入金を確かめる   | `verifyPayment({ to, token, amount, txId })` | `status` が `pending`、`verified`、`failed` のいずれかになるオブジェクト |

金額はトークン単位の文字列で渡します。たとえば1 USDCなら `amount: '1'` です。入金検証では `txId` に取引ハッシュを渡します。

既定では、取引を含むブロックが `finalized` になるまで `verifyPayment()` は `pending` を返します。クライアントの作成時に、`confirmations` として `'safe'` または正の整数を指定することもできます。
