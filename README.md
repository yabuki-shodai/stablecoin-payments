# stablecoin-payments

**English** · [日本語](README.ja.md)

A TypeScript SDK for preparing ERC-20 transfers, checking balances, and verifying payments on EVM chains.

[Run the Next.js example](examples/nextjs/README.md) to try QR payments with JPYC or USDC. The buyer scans a QR code and sends the payment from their wallet. The app finds the transfer with viem and verifies it with the SDK.

[See the payment code](examples/nextjs/src/lib/payment.ts) for SDK initialization, amount conversion, and payment verification.

## EvmClient

| Task               | [Method](src/evm/client.ts)                  | Result                                                   |
| ------------------ | -------------------------------------------- | -------------------------------------------------------- |
| Prepare a transfer | `createPayment({ to, token, amount })`       | An unsigned transaction                                  |
| Check a balance    | `getBalance({ address, token })`             | A string in token units                                  |
| Verify a payment   | `verifyPayment({ to, token, amount, txId })` | An object with status `pending`, `verified`, or `failed` |

Pass amounts as strings in token units. For example, use `amount: '1'` for 1 USDC. For verification, pass the transaction hash as `txId`.

By default, `verifyPayment()` returns `pending` until the transaction's block is finalized. You can set `confirmations` to `'safe'` or a positive integer when creating the client.
