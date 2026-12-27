import {
  BlockNotFoundError,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  getAbiItem,
  http,
  isAddressEqual,
  isHash,
  parseEventLogs,
  TransactionReceiptNotFoundError,
  type Address,
  type Chain,
  type Hex,
  type Hash,
  type PublicClient,
} from 'viem';
import { BaseClient } from '../core/client.ts';
import { ValidationError } from '../errors/validationError.ts';
import type {
  BalanceParams,
  PaymentParams,
  VerificationParams,
  VerificationResult,
  WatchedPayment,
  WatchPaymentParams,
} from '../types/index.ts';
import { formatAmount } from '../utils/formatAmount.ts';
import { validateAddress, validatePayment, validateToken } from './utils/index.ts';

export type EvmClientConfig = {
  chain: Chain;
  rpcUrl?: string;
  timeout?: number;
  confirmations?: number | 'safe' | 'finalized';
};

export type EvmTransaction = { to: Address; data: Hex; value: bigint };

type PaymentWatch = {
  target: ReturnType<typeof validatePayment>;
  fromBlock: bigint;
  last?: { number: bigint; hash: Hash; pending: Set<bigint> };
  stopped: boolean;
};

const transfer = getAbiItem({ abi: erc20Abi, name: 'Transfer' });

export class EvmClient extends BaseClient<EvmTransaction> {
  private readonly rpc: PublicClient;

  private readonly confirmations: NonNullable<EvmClientConfig['confirmations']>;

  constructor(config: EvmClientConfig) {
    super();
    const { confirmations = 'finalized' } = config;
    if (
      confirmations !== 'safe' &&
      confirmations !== 'finalized' &&
      (!Number.isSafeInteger(confirmations) || confirmations < 1)
    ) {
      throw new ValidationError(
        'INVALID_CONFIRMATIONS',
        'Expected a positive safe integer, safe or finalized',
      );
    }
    this.confirmations = confirmations;
    this.rpc = createPublicClient({
      chain: config.chain,
      transport: http(config.rpcUrl, { timeout: config.timeout ?? 30_000 }),
    });
  }

  async createPayment(params: PaymentParams): Promise<EvmTransaction> {
    const { recipient, contract, units } = validatePayment(params);
    return {
      to: contract,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [recipient, units],
      }),
      value: 0n,
    };
  }

  async getBalance({ address, token }: BalanceParams): Promise<string> {
    const owner = validateAddress(address);
    const contract = validateToken(token);
    const balance = await this.rpc.readContract({
      address: contract,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [owner],
    });
    return formatAmount(balance, token.decimals);
  }

  watchPayment(params: WatchPaymentParams): () => void {
    const { fromBlock, pollingInterval = 4000, onPayment, onError } = params;
    const target = validatePayment(params);
    if (typeof fromBlock !== 'bigint' || fromBlock < 0n) throw new RangeError('Invalid fromBlock');
    if (!Number.isInteger(pollingInterval) || pollingInterval < 1 || pollingInterval > 2147483647)
      throw new RangeError('Invalid pollingInterval');
    if (typeof onPayment !== 'function' || typeof onError !== 'function')
      throw new TypeError('Expected onPayment and onError callbacks');

    const watch: PaymentWatch = { target, fromBlock, stopped: false };
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      watch.stopped = true;
      clearTimeout(timer);
    }

    async function report(error: unknown) {
      try {
        await onError(error);
      } catch {
        // Handler failures must not stop polling or trigger another notification.
      }
    }

    const poll = async () => {
      const match = await this.findPayment(watch).catch((error: unknown) => {
        if (!watch.stopped) void report(error);
      });
      if (watch.stopped) return;
      if (!match) {
        timer = setTimeout(poll, pollingInterval);
        return;
      }
      stop();
      try {
        await onPayment(match);
      } catch (error) {
        void report(error);
      }
    };
    void poll();
    return stop;
  }

  private async getConfirmedHead() {
    if (typeof this.confirmations === 'number') {
      const latest = await this.rpc.getBlockNumber({ cacheTime: 0 });
      return { number: latest - BigInt(this.confirmations) + 1n, hash: undefined };
    }
    const head = await this.rpc.getBlock({ blockTag: this.confirmations });
    if (head.number == null) throw new Error('Missing block number');
    return { number: head.number, hash: head.hash };
  }

  private async findPayment(watch: PaymentWatch): Promise<WatchedPayment | undefined> {
    if ((await this.rpc.getChainId()) !== this.rpc.chain?.id)
      throw new Error('Unexpected RPC chain');
    if (watch.stopped) return;
    const head = await this.getConfirmedHead();
    if (watch.stopped || head.number < watch.fromBlock) return;
    const tip = head.hash ? head : await this.rpc.getBlock({ blockNumber: head.number });
    if (tip.number !== head.number || !tip.hash || !isHash(tip.hash))
      throw new Error('Invalid block in RPC response');

    // A changed ancestor invalidates even ranges that contained no matching logs.
    let last = watch.last;
    if (last) {
      const previous =
        last.number < tip.number ? await this.rpc.getBlock({ blockNumber: last.number }) : tip;
      if (previous.number !== last.number || previous.hash !== last.hash) last = undefined;
    }

    // Only commit the new cursor and retries after every RPC call succeeds.
    const pending = new Set<bigint>();
    for (const number of last?.pending ?? []) {
      if (watch.stopped) return;
      const match = await this.searchRange(watch, number, number, pending);
      if (match) return match;
    }
    let next = last ? last.number + 1n : watch.fromBlock;
    while (!watch.stopped && next <= tip.number) {
      const end = next + 499n < tip.number ? next + 499n : tip.number;
      const match = await this.searchRange(watch, next, end, pending);
      if (match) return match;
      next = end + 1n;
    }
    watch.last = { number: tip.number, hash: tip.hash, pending };
  }

  private async searchRange(
    watch: PaymentWatch,
    fromBlock: bigint,
    toBlock: bigint,
    pending: Set<bigint>,
  ) {
    const { contract, recipient, units } = watch.target;
    const logs = await this.rpc.getLogs({
      address: contract,
      event: transfer,
      args: { to: recipient },
      fromBlock,
      toBlock,
      strict: true,
    });
    for (const log of logs) {
      if (watch.stopped) return;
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
        !Number.isSafeInteger(eventIndex) ||
        eventIndex < 0 ||
        blockNumber == null ||
        blockNumber < fromBlock ||
        blockNumber > toBlock
      )
        throw new Error('Invalid transfer log');
      const candidate = { txId, eventIndex, blockNumber };
      const result = await this.verifyTransfer(watch.target, txId, candidate);
      if (result.status === 'verified') return candidate;
      if (result.status === 'pending') pending.add(blockNumber);
    }
  }

  async verifyPayment(params: VerificationParams): Promise<VerificationResult> {
    return this.verifyTransfer(validatePayment(params), params.txId);
  }

  private async verifyTransfer(
    { recipient, contract, units }: ReturnType<typeof validatePayment>,
    txId: string,
    candidate?: WatchedPayment,
  ): Promise<VerificationResult> {
    if (!isHash(txId)) {
      throw new ValidationError('INVALID_TX_ID', 'Expected a transaction hash');
    }

    let receipt;
    try {
      receipt = await this.rpc.getTransactionReceipt({ hash: txId });
    } catch (error) {
      if (error instanceof TransactionReceiptNotFoundError) return { status: 'pending' };
      throw error;
    }

    if (receipt.blockNumber == null || !isHash(receipt.blockHash) || !receipt.status) {
      throw new Error('Incomplete RPC response');
    }
    if (receipt.transactionHash?.toLowerCase() !== txId.toLowerCase()) {
      throw new Error('Transaction hash mismatch in RPC response');
    }
    const { blockNumber } = receipt;
    if (candidate && candidate.blockNumber !== blockNumber) return { status: 'pending' };
    const head = await this.getConfirmedHead();
    if (head.number < blockNumber) return { status: 'pending' };
    let block = head.number === blockNumber && head.hash !== undefined ? head : undefined;
    if (!block) {
      try {
        block = await this.rpc.getBlock({ blockNumber });
      } catch (error) {
        if (error instanceof BlockNotFoundError) return { status: 'pending' };
        throw error;
      }
    }
    if (block.number !== blockNumber || !block.hash || !isHash(block.hash))
      throw new Error('Invalid block in RPC response');
    if (block.hash.toLowerCase() !== receipt.blockHash.toLowerCase()) return { status: 'pending' };

    if (receipt.status === 'reverted') {
      return { status: 'failed', reason: 'Transaction reverted' };
    }

    const transfers = parseEventLogs({
      abi: erc20Abi,
      eventName: 'Transfer',
      logs: receipt.logs.filter((log) => !log.removed && isAddressEqual(log.address, contract)),
    });
    const match = transfers.find(
      ({ args, logIndex }) =>
        (!candidate || candidate.eventIndex === logIndex) &&
        isAddressEqual(args.to, recipient) &&
        !isAddressEqual(args.from, recipient) &&
        args.value === units,
    );
    if (!match) return { status: 'failed', reason: 'No matching transfer' };
    if (match.logIndex == null) throw new Error('Missing transfer log index');
    return { status: 'verified', eventIndex: match.logIndex };
  }
}
