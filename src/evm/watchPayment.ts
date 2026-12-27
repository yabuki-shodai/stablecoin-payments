import { isAddressEqual, isHash, parseAbiItem, type Hash, type PublicClient } from 'viem';
import type { PaymentParams, VerificationParams, VerificationResult } from '../types/index.ts';
import { validatePayment } from './utils/index.ts';

export type WatchedPayment = { txId: Hash; eventIndex: number; blockNumber: bigint };

export type WatchPaymentParams = PaymentParams & {
  /** First block to search, inclusive. */
  fromBlock: bigint;
  pollingInterval?: number;
  onPayment: (payment: WatchedPayment) => void | Promise<void>;
  onError: (error: unknown) => void;
};

const transfer = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
);

export function watchPayment(
  rpc: PublicClient,
  confirmations: number | 'safe' | 'finalized',
  verify: (params: VerificationParams, candidate: WatchedPayment) => Promise<VerificationResult>,
  params: WatchPaymentParams,
): () => void {
  const { fromBlock, pollingInterval = 4000, onPayment, onError } = params;
  const payment = { to: params.to, token: { ...params.token }, amount: params.amount };
  const { contract, recipient, units } = validatePayment(payment);
  if (typeof fromBlock !== 'bigint' || fromBlock < 0n) throw new RangeError('Invalid fromBlock');
  if (!Number.isInteger(pollingInterval) || pollingInterval < 1 || pollingInterval > 2147483647)
    throw new RangeError('Invalid pollingInterval');
  if (typeof onPayment !== 'function' || typeof onError !== 'function')
    throw new TypeError('Expected onPayment and onError callbacks');

  let next = fromBlock;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  function stop() {
    stopped = true;
    clearTimeout(timer);
  }

  async function scan() {
    if ((await rpc.getChainId()) !== rpc.chain?.id) throw new Error('Unexpected RPC chain');
    if (stopped) return;
    // Only advance past blocks that meet the client's confirmation policy.
    const latest =
      typeof confirmations === 'number'
        ? (await rpc.getBlockNumber({ cacheTime: 0 })) - BigInt(confirmations) + 1n
        : (await rpc.getBlock({ blockTag: confirmations })).number;
    if (latest == null) throw new Error('Missing block number');
    while (!stopped && next <= latest) {
      const end = next + 499n < latest ? next + 499n : latest;
      const logs = await rpc.getLogs({
        address: contract,
        event: transfer,
        args: { to: recipient },
        fromBlock: next,
        toBlock: end,
        strict: true,
      });
      let retryFrom: bigint | undefined;
      for (const log of logs) {
        if (stopped) return;
        if (
          log.removed ||
          !isAddressEqual(log.address, contract) ||
          !isAddressEqual(log.args.to, recipient) ||
          isAddressEqual(log.args.from, recipient) ||
          log.args.value !== units
        )
          continue;
        const { transactionHash: txId, logIndex: eventIndex, blockNumber } = log;
        if (
          !isHash(txId) ||
          eventIndex == null ||
          blockNumber == null ||
          blockNumber < next ||
          blockNumber > end
        )
          throw new Error('Invalid transfer log');
        const candidate = { txId, eventIndex, blockNumber };
        const result = await verify({ ...payment, txId }, candidate);
        if (result.status === 'verified') return candidate;
        // Re-read pending blocks so a replacement transfer after a reorg can be found.
        if (result.status === 'pending' && (retryFrom === undefined || blockNumber < retryFrom))
          retryFrom = blockNumber;
      }
      next = retryFrom ?? end + 1n;
      if (retryFrom !== undefined) return;
    }
  }

  async function poll() {
    const match = await scan().catch((error: unknown) => {
      if (!stopped) onError(error);
    });
    if (stopped) return;
    if (!match) {
      timer = setTimeout(poll, pollingInterval);
      return;
    }
    stop();
    try {
      await onPayment(match);
    } catch (error) {
      onError(error);
    }
  }
  void poll();
  return stop;
}
