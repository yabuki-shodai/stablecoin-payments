import {
  BlockNotFoundError,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  http,
  isAddressEqual,
  isHash,
  parseAbiItem,
  parseEventLogs,
  TransactionReceiptNotFoundError,
  type Address,
  type Chain,
  type Hex,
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

const transfer = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
);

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

    const scan = async () => {
      if ((await this.rpc.getChainId()) !== this.rpc.chain?.id)
        throw new Error('Unexpected RPC chain');
      if (stopped) return;
      // Only advance past blocks that meet the client's confirmation policy.
      const latest =
        typeof this.confirmations === 'number'
          ? (await this.rpc.getBlockNumber({ cacheTime: 0 })) - BigInt(this.confirmations) + 1n
          : (await this.rpc.getBlock({ blockTag: this.confirmations })).number;
      if (latest == null) throw new Error('Missing block number');
      while (!stopped && next <= latest) {
        const end = next + 499n < latest ? next + 499n : latest;
        const logs = await this.rpc.getLogs({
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
          const result = await this.verifyTransfer({ ...payment, txId }, candidate);
          if (result.status === 'verified') return candidate;
          // Re-read pending blocks so a replacement transfer after a reorg can be found.
          if (result.status === 'pending' && (retryFrom === undefined || blockNumber < retryFrom))
            retryFrom = blockNumber;
        }
        next = retryFrom ?? end + 1n;
        if (retryFrom !== undefined) return;
      }
    };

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

  async verifyPayment(params: VerificationParams): Promise<VerificationResult> {
    return this.verifyTransfer(params);
  }

  private async verifyTransfer(
    params: VerificationParams,
    candidate?: WatchedPayment,
  ): Promise<VerificationResult> {
    const { recipient, contract, units } = validatePayment(params);
    const { txId } = params;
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
    let block;
    if (typeof this.confirmations === 'number') {
      const latest = await this.rpc.getBlockNumber({ cacheTime: 0 });
      if (latest - blockNumber + 1n < BigInt(this.confirmations)) return { status: 'pending' };
    } else {
      const head = await this.rpc.getBlock({ blockTag: this.confirmations });
      if (head.number == null) throw new Error('Incomplete RPC response');
      if (head.number < blockNumber) return { status: 'pending' };
      if (head.number === blockNumber) block = head;
    }
    if (!block) {
      try {
        block = await this.rpc.getBlock({ blockNumber });
      } catch (error) {
        if (error instanceof BlockNotFoundError) return { status: 'pending' };
        throw error;
      }
    }
    if (block.number !== blockNumber || !isHash(block.hash))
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
