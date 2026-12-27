import {
  BlockNotFoundError,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  http,
  isAddressEqual,
  isHash,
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
} from '../types/index.ts';
import { formatAmount } from '../utils/formatAmount.ts';
import { validateAddress, validatePayment, validateToken } from './utils/index.ts';
import { watchPayment, type WatchedPayment, type WatchPaymentParams } from './watchPayment.ts';

export type EvmClientConfig = {
  chain: Chain;
  rpcUrl?: string;
  timeout?: number;
  confirmations?: number | 'safe' | 'finalized';
};

export type EvmTransaction = { to: Address; data: Hex; value: bigint };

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
    return watchPayment(
      this.rpc,
      this.confirmations,
      (input, candidate) => this.verifyTransfer(input, candidate),
      params,
    );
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
