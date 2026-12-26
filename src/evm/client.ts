import {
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

export type EvmClientConfig = {
  chain: Chain;
  rpcUrl?: string;
  timeout?: number;
};

export type EvmTransaction = { to: Address; data: Hex; value: bigint };

export class EvmClient extends BaseClient<EvmTransaction> {
  private readonly rpc: PublicClient;

  constructor(config: EvmClientConfig) {
    super();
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

  async verifyPayment(params: VerificationParams): Promise<VerificationResult> {
    const { recipient, contract, units } = validatePayment(params);
    const { txId } = params;
    if (!isHash(txId)) {
      throw new ValidationError('INVALID_TX_ID', 'Expected a transaction hash');
    }

    const finalized = await this.rpc.getBlock({ blockTag: 'finalized' });
    let receipt;
    try {
      receipt = await this.rpc.getTransactionReceipt({ hash: txId });
    } catch (error) {
      if (error instanceof TransactionReceiptNotFoundError) return { status: 'pending' };
      throw error;
    }

    if (finalized.number == null || receipt.blockNumber == null || !receipt.status) {
      throw new Error('Incomplete RPC response');
    }
    if (receipt.transactionHash?.toLowerCase() !== txId.toLowerCase()) {
      throw new Error('Transaction hash mismatch in RPC response');
    }
    if (receipt.blockNumber > finalized.number) return { status: 'pending' };
    if (receipt.status === 'reverted') {
      return { status: 'failed', reason: 'Transaction reverted' };
    }

    const transfers = parseEventLogs({
      abi: erc20Abi,
      eventName: 'Transfer',
      logs: receipt.logs.filter((log) => !log.removed && isAddressEqual(log.address, contract)),
    });
    const match = transfers.find(
      ({ args }) =>
        isAddressEqual(args.to, recipient) &&
        !isAddressEqual(args.from, recipient) &&
        args.value === units,
    );
    if (!match) return { status: 'failed', reason: 'No matching transfer' };
    if (match.logIndex == null) throw new Error('Missing transfer log index');
    return { status: 'verified', eventIndex: match.logIndex };
  }
}
