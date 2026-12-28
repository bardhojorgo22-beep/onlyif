// Signing with a Stellar wallet (Varial, formerly Freighter) instead of a key kept in this browser.
// The wallet only approves things. It never sends a transaction or pays a fee:
// this browser's test account does that.
import { NETWORK } from './onlyif.js';

/** What the wallet answers with: base64 in new versions, raw bytes in old ones. */
const toBytes = (answer) => (typeof answer === 'string'
  ? Uint8Array.from(atob(answer), (c) => c.charCodeAt(0))
  : Uint8Array.from(answer?.data ?? answer));

/** Asks the wallet for its account. The result can be used wherever a Keypair signs. */
export async function connectWallet() {
  const { default: wallet } = await import('@stellar/freighter-api');
  if (!(await wallet.isConnected()).isConnected) {
    throw new Error('No wallet found. This works with the Varial extension (formerly Freighter) on a computer.');
  }
  const { address, error } = await wallet.requestAccess();
  if (error || !address) throw new Error('The wallet didn’t share an account.');
  const network = await wallet.getNetworkDetails();
  if (network.networkPassphrase !== NETWORK) throw new Error('Your wallet is on another network. Switch it to Test Net and try again.');
  return {
    publicKey: () => address,
    async approve(request) {
      const answer = await wallet.signAuthEntry(request.toXdr('base64'), { address, networkPassphrase: NETWORK });
      if (answer.error || !answer.signedAuthEntry) throw new Error('The wallet didn’t approve it.');
      if (answer.signerAddress !== address) throw new Error('Your wallet switched to another account. Connect it again.');
      return { signature: toBytes(answer.signedAuthEntry), publicKey: address };
    },
  };
}
