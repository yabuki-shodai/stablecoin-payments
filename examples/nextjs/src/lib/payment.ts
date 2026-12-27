import {
  createPublicClient,
  http,
  isAddressEqual,
  erc20Abi,
  isAddress,
  isHash,
  parseEventLogs,
  TransactionReceiptNotFoundError,
  BlockNotFoundError,
} from 'viem';
import { EvmClient, parseAmount } from '../../../../src/index.ts';
import { chain, merchant, tokens } from './config';
import { isPaymentUsed, type Order } from './products';

// 1. SDKを初期化。デモでは1承認で画面を更新します。
const client = new EvmClient({ chain });
const requiredConfirmations = 1n;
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

// 3. SDKで候補を探し、次回の確認でアプリが取引と注文を照合します。
export async function checkPayment(order: Order, purchases: Order[]) {
  if (order.merchant !== merchant || order.chainId !== chain.id) throw new Error('Invalid order');
  const { txHash, eventIndex } = order;
  if (!txHash) return findCandidate(order, purchases);
  if (
    eventIndex === null ||
    !Number.isSafeInteger(eventIndex) ||
    eventIndex < 0 ||
    isPaymentUsed(purchases, txHash, eventIndex)
  )
    return { status: 'failed' } as const;

  await assertChain();
  try {
    const receipt = await rpc.getTransactionReceipt({ hash: txHash });
    if (
      receipt.transactionHash?.toLowerCase() !== txHash.toLowerCase() ||
      !isHash(receipt.blockHash) ||
      receipt.blockNumber == null ||
      !receipt.status
    ) {
      throw new Error('Invalid receipt');
    }
    const latest = await rpc.getBlockNumber({ cacheTime: 0 });
    if (latest - receipt.blockNumber + 1n < requiredConfirmations) return;
    const block = await rpc.getBlock({ blockNumber: receipt.blockNumber });
    if (block.number !== receipt.blockNumber || block.hash !== receipt.blockHash) return;
    if (
      receipt.status !== 'success' ||
      block.number <= BigInt(order.startBlock) ||
      !withinOrder(order, block.timestamp)
    )
      return { status: 'failed' } as const;

    const token = tokens[order.currency];
    const units = parseAmount(order.amount, token.decimals);
    const events = parseEventLogs({
      abi: erc20Abi,
      eventName: 'Transfer',
      strict: true,
      logs: receipt.logs.filter(
        (log) =>
          !log.removed &&
          log.logIndex === eventIndex &&
          log.transactionHash?.toLowerCase() === txHash.toLowerCase() &&
          log.blockHash === receipt.blockHash &&
          log.blockNumber === receipt.blockNumber &&
          isAddressEqual(log.address, token.address),
      ),
    });
    const matches = events.some(
      ({ args }) =>
        isAddressEqual(args.to, order.merchant) &&
        !isAddressEqual(args.from, order.merchant) &&
        args.value === units,
    );
    if (!matches) return { status: 'failed' } as const;
    return { ...order, status: 'paid', paidAt: Date.now() } as const;
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError || error instanceof BlockNotFoundError)
      return;
    throw error;
  }
}

async function findCandidate(order: Order, purchases: Order[]) {
  const fromBlock = BigInt(order.startBlock) + 1n;
  const head = await latestBlock();
  if (head < fromBlock) return;
  const transfers = await client.findTransfers({
    token: tokens[order.currency],
    to: order.merchant,
    amount: order.amount,
    fromBlock,
    toBlock: head,
  });
  for (const { txId, eventIndex, from, blockNumber, blockHash } of transfers) {
    if (!isHash(txId) || !isAddress(from)) throw new Error('Invalid transfer');
    if (isAddressEqual(from, order.merchant) || isPaymentUsed(purchases, txId, eventIndex))
      continue;
    const block = await rpc.getBlock({ blockNumber });
    if (block.number !== blockNumber || block.hash !== blockHash)
      throw new Error('Block changed during search');
    if (withinOrder(order, block.timestamp)) {
      return { ...order, status: 'confirming', txHash: txId, eventIndex } as const;
    }
  }
  if (Date.now() >= order.expiresAt) {
    const block = await rpc.getBlock({ blockNumber: head });
    if (Number(block.timestamp) * 1000 > order.expiresAt) return { status: 'expired' } as const;
  }
}
