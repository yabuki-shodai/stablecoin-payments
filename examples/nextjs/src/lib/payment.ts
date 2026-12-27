import { createPublicClient, http, isAddressEqual, parseAbiItem, type Hash } from 'viem';
import { EvmClient, parseAmount } from '../../../../src/index.ts';
import { chain, merchant, tokens } from './config';
import { isPaymentUsed, type Order } from './products';

// 1. SDKを初期化。デモでは1承認で画面を更新します。
const client = new EvmClient({ chain, confirmations: 1 });
const rpc = createPublicClient({
  chain,
  transport: http(undefined, { retryCount: 1, timeout: 10000 }),
});

// 2. 外部ウォレットに渡すQRコード用に、金額をトークンの最小単位に変換します。
export function createPaymentUri(order: Order) {
  const token = tokens[order.currency];
  const units = parseAmount(order.amount, token.decimals);
  return `ethereum:${token.address}@${chain.id}/transfer?address=${order.merchant}&uint256=${units}`;
}

// 3. QR決済では取引ハッシュが返らないため、viemで探してからSDKで検証します。
export async function checkPayment(order: Order, purchases: Order[]) {
  if (order.merchant !== merchant || order.chainId !== chain.id) throw new Error('Invalid order');
  if (!order.txHash) return findPayment(order, purchases);

  await assertChain();
  const result = await client.verifyPayment({
    to: order.merchant,
    token: tokens[order.currency],
    amount: order.amount,
    txId: order.txHash,
  });
  if (result.status === 'pending') return;
  if (result.status === 'failed') return result;

  // SDKで確認できた入金を、この注文に紐付けます。
  const match = await matchesOrder(order, order.txHash, result.eventIndex);
  if (!match) return { status: 'failed', reason: 'Payment outside this order' } as const;
  return { ...order, status: 'paid', eventIndex: result.eventIndex, paidAt: Date.now() } as const;
}

// 以下はviemによる取引の検出と注文期間の確認です。
async function assertChain() {
  if ((await rpc.getChainId()) !== chain.id) throw new Error('Unexpected RPC chain');
}

export async function latestBlock() {
  await assertChain();
  return rpc.getBlockNumber({ cacheTime: 0 });
}

function withinOrder(order: Order, timestamp: bigint) {
  const time = Number(timestamp) * 1000;
  return time >= Math.floor(order.createdAt / 1000) * 1000 && time <= order.expiresAt;
}

async function matchesOrder(order: Order, hash: Hash, index: number) {
  const receipt = await rpc.getTransactionReceipt({ hash });
  const block = await rpc.getBlock({ blockNumber: receipt.blockNumber });
  if (block.hash !== receipt.blockHash) throw new Error('Block changed during verification');
  return (
    receipt.blockNumber > BigInt(order.startBlock) &&
    withinOrder(order, block.timestamp) &&
    (order.eventIndex === null || order.eventIndex === index)
  );
}

const transfer = parseAbiItem(
  'event Transfer(address indexed from,address indexed to,uint256 value)',
);

async function findPayment(order: Order, purchases: Order[]) {
  const token = tokens[order.currency];
  const units = parseAmount(order.amount, token.decimals);
  const head = await latestBlock();
  for (let from = BigInt(order.startBlock) + 1n; from <= head; from += 100n) {
    const to = from + 99n < head ? from + 99n : head;
    const logs = await rpc.getLogs({
      address: token.address,
      event: transfer,
      args: { to: order.merchant },
      fromBlock: from,
      toBlock: to,
      strict: true,
    });
    for (const log of logs) {
      if (
        log.removed ||
        log.args.value !== units ||
        isAddressEqual(log.args.from, order.merchant) ||
        !isAddressEqual(log.address, token.address) ||
        !isAddressEqual(log.args.to, order.merchant) ||
        log.blockNumber < from ||
        isPaymentUsed(purchases, log.transactionHash, log.logIndex)
      )
        continue;
      const block = await rpc.getBlock({ blockNumber: log.blockNumber });
      if (block.hash === log.blockHash && withinOrder(order, block.timestamp))
        return {
          ...order,
          status: 'confirming',
          txHash: log.transactionHash,
          eventIndex: log.logIndex,
        } as const;
    }
    if (Date.now() >= order.expiresAt) {
      const block = await rpc.getBlock({ blockNumber: to });
      if (Number(block.timestamp) * 1000 > order.expiresAt) return { status: 'expired' } as const;
    }
  }
}
