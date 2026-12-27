# stablecoin-payments

**English** · [日本語](README.ja.md)

A TypeScript SDK for preparing ERC-20 transfers, checking balances, and verifying payments on EVM chains.

[Run the Next.js example](examples/nextjs/README.md) to try QR payments with JPYC or USDC. The buyer scans a QR code and sends the payment from their wallet. The app finds the transfer with viem and verifies it with the SDK.

[See the payment code](examples/nextjs/src/lib/payment.ts) for SDK initialization, amount conversion, and payment verification.

## EvmClient

| Task               | [Method](src/evm/client.ts)                              | Result                                                   |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------- |
| Prepare a transfer | `createPayment({ to, token, amount })`                   | An unsigned transaction                                  |
| Check a balance    | `getBalance({ address, token })`                         | A string in token units                                  |
| Verify a payment   | `verifyPayment({ to, token, amount, txId })`             | An object with status `pending`, `verified`, or `failed` |
| Find a payment     | `findPayment({ to, token, amount, fromBlock, toBlock })` | The first verified payment or `null`                     |

Pass amounts as strings in token units. For example, use `amount: '1'` for 1 USDC. For verification, pass the transaction hash as `txId`.

By default, `verifyPayment()` returns `pending` until the transaction's block is finalized. You can set `confirmations` to `'safe'` or a positive integer when creating the client.

## Find a payment

If you know the transaction hash, use `verifyPayment()` to check that transaction. If you don't, use `findPayment()` to search ERC-20 transfers once and verify the first match in block and log order.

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

Pass the recipient address as `to`, the token definition (including its contract address and decimals) as `token`, and the exact amount in token units as a string. Self-transfers are excluded.

Both block numbers are inclusive, non-negative `bigint` values. The search starts at `fromBlock` and stops at the earlier of `toBlock` and the latest block that meets `confirmations`. Omit `toBlock` to search up to that confirmed block. For a numeric confirmation count, the transaction's block counts as the first confirmation.

The result contains the transaction hash (`txId`), log index (`eventIndex`), block number (`blockNumber`), and sender address (`from`). The method returns `null` if there is no verified match, including when the entire range is still awaiting confirmation. Invalid input (including `fromBlock > toBlock`), a chain ID mismatch, RPC failures, and malformed responses raise errors.

Orders with the same recipient, token, and amount are indistinguishable. Repeating a search can return the same payment. Your app handles polling intervals, timeouts, order matching, and preventing double counting. Identify each payment by the combination of `chainId`, `txId`, and `eventIndex`.
