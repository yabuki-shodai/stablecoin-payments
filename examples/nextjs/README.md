# QR payments with JPYC and USDC in Next.js

**English** · [日本語](README.ja.md) · [SDK overview](../../README.md)

This example uses the SDK to verify payments for digital art. Buyers scan a QR code with their wallet. They don't need to connect a wallet to the app or enter a transaction hash.

## Run the example

From the repository root, install the dependencies for the SDK and the app.

```sh
npm ci
npm ci --prefix examples/nextjs
```

Create `examples/nextjs/.env.local` and replace the placeholder with your public receiving address. The app needs no private key.

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xYOUR_PUBLIC_ADDRESS
```

The [network configuration](src/lib/config.ts) defaults to Sepolia (`11155111`). **Ethereum mainnet (`1`) uses real funds.** After changing these settings, restart the development server or rebuild the production app.

```sh
npm run dev --prefix examples/nextjs
```

## Try a payment

On Sepolia, get test [JPYC](https://faucet.jpyc.co.jp/) or [USDC](https://faucet.circle.com/) and some [ETH for gas](https://www.alchemy.com/faucets/ethereum-sepolia).

1. Open the [gallery](http://localhost:3000), select an artwork, and choose **100 JPYC** or **1 USDC** to display the QR code.
2. Scan the code with a wallet that supports ERC-20 payment requests. Check the network, recipient, and amount, then send the payment within 15 minutes.
3. Once the app verifies the payment, **Purchases** opens. Select the artwork to view it at full size.

The app keeps checking for payment while the page is open, even if you close the dialog. It resumes checking when you reload the page.

## How it works

Start with [lib/payment.ts](src/lib/payment.ts) for the SDK calls and [components/payment.tsx](src/components/payment.tsx) for the payment dialog and polling.

| Code                                       | What it does                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| [Initialization](src/lib/payment.ts#L7)    | Creates an `EvmClient` with the selected chain and confirmation count.                                            |
| [createPaymentUri](src/lib/payment.ts#L14) | Uses `parseAmount()` to convert the amount to the token's smallest unit and builds a payment URI for the QR code. |
| [findPayment](src/lib/payment.ts#L71)      | Uses viem to look for matching `Transfer` events after the order starts.                                          |
| [checkPayment](src/lib/payment.ts#L21)     | Passes the transaction hash to `verifyPayment()` to check the recipient, token, and amount.                       |

The wallet doesn't return a transaction hash to the app. The app saves the hash when it detects a transfer and calls the SDK on the next check. It retries while the status is `pending`. Once the status is `verified`, the app checks the event and order time window before recording the purchase.

## Demo limitations

- The app stores the [active order and purchase history](src/components/history.tsx) in the current browser. Other browsers don't share this data.
- If two buyers send the same amount of the same token to the same address at overlapping times, the app can't tell who paid for which order. Do not rely on this check alone to identify buyers or fulfill orders in production.
- The demo records a purchase after one confirmation. A chain reorganization can change the result. The SDK defaults to `finalized`.
