import {
  BlockNotFoundError,
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  getAbiItem,
  http,
  isAddress,
  isAddressEqual,
  isHash,
  parseEventLogs,
  TransactionReceiptNotFoundError,
  type Address,
  type Chain,
  type Hex,
  type Log,
  type PublicClient,
} from 'viem';
import { BaseClient } from '../core/client.ts';
import { ValidationError } from '../errors/validationError.ts';
import type {
  BalanceParams,
  FindPaymentParams,
  FindPaymentResult,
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
  confirmations?: number | 'safe' | 'finalized';
};

export type EvmTransaction = { to: Address; data: Hex; value: bigint };

const transfer = getAbiItem({ abi: erc20Abi, name: 'Transfer' });
const blockRange = 500n;

type Payment = ReturnType<typeof validatePayment>;
type ConfirmedHead = { number: bigint; hash?: Hex };
type TransferVerification =
  | Exclude<VerificationResult, { status: 'verified' }>
  | {
      status: 'verified';
      blockNumber: bigint;
      blockHash: Hex;
      transfers: Log<bigint, number, boolean, typeof transfer, true>[];
    };

function matchesTransfer(
  { recipient, units }: Payment,
  { from, to, value }: { from: Address; to: Address; value: bigint },
) {
  return isAddressEqual(to, recipient) && !isAddressEqual(from, recipient) && value === units;
}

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

  async verifyPayment(params: VerificationParams): Promise<VerificationResult> {
    const payment = validatePayment(params);
    const { txId } = params;
    if (!isHash(txId)) {
      throw new ValidationError('INVALID_TX_ID', 'Expected a transaction hash');
    }
    const result = await this.verifyTransfers(payment, txId);
    if (result.status !== 'verified') return result;
    const match = result.transfers[0];
    if (!match) return { status: 'failed', reason: 'No matching transfer' };
    if (match.logIndex == null) throw new Error('Missing transfer log index');
    return { status: 'verified', eventIndex: match.logIndex };
  }

  async findPayment(params: FindPaymentParams): Promise<FindPaymentResult | null> {
    const payment = validatePayment(params);
    const { fromBlock, toBlock } = params;
    if (
      typeof fromBlock !== 'bigint' ||
      fromBlock < 0n ||
      (toBlock !== undefined && (typeof toBlock !== 'bigint' || toBlock < 0n))
    ) {
      throw new ValidationError('INVALID_BLOCK_NUMBER', 'Expected a non-negative bigint');
    }
    if (toBlock !== undefined && fromBlock > toBlock) {
      throw new ValidationError('INVALID_BLOCK_RANGE', 'fromBlock must not exceed toBlock');
    }

    if ((await this.rpc.getChainId()) !== this.rpc.chain?.id) {
      throw new Error('Chain ID mismatch in RPC response');
    }
    const head = await this.getConfirmedHead();
    if (typeof this.confirmations !== 'number' && (!head.hash || !isHash(head.hash))) {
      throw new Error('Invalid block in RPC response');
    }
    const end = toBlock !== undefined && toBlock < head.number ? toBlock : head.number;
    for (let start = fromBlock; start <= end; start += blockRange) {
      const last = start + blockRange - 1n;
      const stop = last < end ? last : end;
      const logs = await this.rpc.getLogs({
        address: payment.contract,
        event: transfer,
        args: { to: payment.recipient },
        fromBlock: start,
        toBlock: stop,
      });
      let previousTx: Hex | undefined;
      let result: TransferVerification | undefined;
      logs.sort((a, b) =>
        a.blockNumber === b.blockNumber
          ? a.logIndex - b.logIndex
          : a.blockNumber < b.blockNumber
            ? -1
            : 1,
      );
      for (const log of logs) {
        if (log.removed) continue;
        const { blockNumber, blockHash, transactionHash: txId, logIndex: eventIndex, args } = log;
        if (
          typeof blockNumber !== 'bigint' ||
          blockNumber < start ||
          blockNumber > stop ||
          !isHash(blockHash) ||
          !isHash(txId) ||
          !Number.isSafeInteger(eventIndex) ||
          eventIndex < 0 ||
          !isAddress(log.address) ||
          !args.from ||
          !args.to ||
          typeof args.value !== 'bigint'
        ) {
          throw new Error('Invalid transfer log in RPC response');
        }
        const { from, to, value } = args;
        if (
          !isAddressEqual(log.address, payment.contract) ||
          !matchesTransfer(payment, { from, to, value })
        ) {
          continue;
        }

        if (!result || previousTx !== txId) {
          result = await this.verifyTransfers(payment, txId, head);
          previousTx = txId;
        }
        if (
          result.status !== 'verified' ||
          result.blockNumber !== blockNumber ||
          result.blockHash.toLowerCase() !== blockHash.toLowerCase()
        ) {
          continue;
        }
        if (
          result.transfers.some(
            (item) =>
              item.logIndex === eventIndex &&
              isAddressEqual(item.args.from, from) &&
              (item.blockNumber == null || item.blockNumber === blockNumber) &&
              (item.blockHash == null ||
                item.blockHash.toLowerCase() === blockHash.toLowerCase()) &&
              (item.transactionHash == null ||
                item.transactionHash.toLowerCase() === txId.toLowerCase()),
          )
        ) {
          return { txId, eventIndex, blockNumber, from };
        }
      }
    }
    return null;
  }

  private async getConfirmedHead(): Promise<ConfirmedHead> {
    if (typeof this.confirmations === 'number') {
      const latest = await this.rpc.getBlockNumber({ cacheTime: 0 });
      if (latest < 0n) throw new Error('Invalid block in RPC response');
      return { number: latest - BigInt(this.confirmations) + 1n };
    }
    const head = await this.rpc.getBlock({ blockTag: this.confirmations });
    if (head.number == null || head.number < 0n) throw new Error('Incomplete RPC response');
    return { number: head.number, hash: head.hash };
  }

  private async verifyTransfers(
    payment: Payment,
    txId: Hex,
    confirmedHead?: ConfirmedHead,
  ): Promise<TransferVerification> {
    let receipt;
    try {
      receipt = await this.rpc.getTransactionReceipt({ hash: txId });
    } catch (error) {
      if (error instanceof TransactionReceiptNotFoundError) return { status: 'pending' };
      throw error;
    }

    if (
      receipt.blockNumber == null ||
      receipt.blockNumber < 0n ||
      !isHash(receipt.blockHash) ||
      (receipt.status !== 'success' && receipt.status !== 'reverted')
    ) {
      throw new Error('Incomplete RPC response');
    }
    if (receipt.transactionHash?.toLowerCase() !== txId.toLowerCase()) {
      throw new Error('Transaction hash mismatch in RPC response');
    }
    const { blockNumber } = receipt;
    const head = confirmedHead ?? (await this.getConfirmedHead());
    if (head.number < blockNumber) return { status: 'pending' };
    let block: ConfirmedHead | undefined =
      head.number === blockNumber && typeof this.confirmations !== 'number' ? head : undefined;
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
      logs: receipt.logs.filter(
        (log) => !log.removed && isAddressEqual(log.address, payment.contract),
      ),
    }).filter(({ args }) => matchesTransfer(payment, args));
    if (
      confirmedHead &&
      transfers.some(
        ({ logIndex }) => logIndex == null || !Number.isSafeInteger(logIndex) || logIndex < 0,
      )
    ) {
      throw new Error('Invalid transfer log index');
    }
    return { status: 'verified', blockNumber, blockHash: receipt.blockHash, transfers };
  }
}
