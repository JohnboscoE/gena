// Signs and sends transactions.

import { readFileSync } from "node:fs";
import { GnoJSONRPCProvider, GnoWallet, MsgCall, decodeTxMessages } from "@gnolang/gno-js-client";
import { TransactionEndpoint } from "@gnolang/tm2-js-client";
import { reason } from "../../lib/chain.js";

export interface Call {
  pkg: string;
  func: string;
  args: (string | number | bigint | boolean)[];
  send?: number; // ugnot
}

// Simulating needs the fee for this much gas in the account. A move uses about 340 million.
const MAX_GAS = 800_000_000n;

export class Wallet {
  private constructor(
    private readonly wallet: GnoWallet,
    readonly address: string,
  ) {}

  /** Reads the account from a file holding its mnemonic, or from the MNEMONIC variable. */
  static async open(rpc: string, env = process.env): Promise<Wallet> {
    const text = env.MNEMONIC ?? (env.MNEMONIC_FILE ? readFileSync(env.MNEMONIC_FILE, "utf8") : "");
    const words = text.trim().split(/\s+/);
    if (words.length < 12) throw new Error("set MNEMONIC_FILE or MNEMONIC");
    const wallet = await GnoWallet.fromMnemonic(words.join(" "));
    wallet.connect(await GnoJSONRPCProvider.create(rpc));
    return new Wallet(wallet, await wallet.getAddress());
  }

  /**
   * Runs the calls in one transaction. It is simulated first, so a call the
   * realm would refuse costs nothing and the fee fits the work.
   */
  async send(...calls: Call[]): Promise<{ hash: string; gas: bigint }> {
    const tx = (gas: bigint) => ({
      messages: calls.map((c) => ({
        type_url: "/vm.m_call",
        value: MsgCall.encode({
          caller: this.address,
          send: c.send ? `${c.send}ugnot` : "",
          max_deposit: "",
          pkg_path: c.pkg,
          func: c.func,
          args: c.args.map(String),
        }).finish(),
      })),
      fee: { gas_wanted: gas, gas_fee: `${gas / 1000n + 1n}ugnot` },
      memo: "",
      signatures: [],
    });
    const sign = (gas: bigint) => this.wallet.signTransaction(tx(gas), decodeTxMessages);
    try {
      const used = await this.wallet.estimateGas(await sign(MAX_GAS));
      const gas = (used * 13n) / 10n;
      const res = await this.wallet.sendTransaction(await sign(gas), TransactionEndpoint.BROADCAST_TX_COMMIT);
      return { hash: res.hash, gas: used };
    } catch (e) {
      const err = e as Error & { log?: string };
      throw new Error(reason(err.message, err.log));
    }
  }
}
