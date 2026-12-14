# Insider Derby

> **Disclaimer:** This project is not audited, endorsed or operated by Zama. Use at your own risk.

**Insider Derby** is a confidential onchain racing game deployed on **Ethereum Sepolia**, powered by Fully Homomorphic
Encryption (FHEVM) and **ERC-7984** confidential tokens (`cDERBY`).

Players spend encrypted chips to privately scout hidden racer attributes, submit encrypted wagers so nobody can
front-run or copy their intel, watch a live photo-finish race backed by KMS-verified randomness, settle payouts
homomorphically without exposing win/loss, and decrypt their own personal win rate and PnL analytics strictly
client-side.

---

## Live Deployment (Ethereum Sepolia)

| Component                          | Link / Address                                                                                                                  |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| **Live Web App**                   | [https://insider-derby.vercel.app/](https://insider-derby.vercel.app/)                                                          |
| **InsiderDerby Game Contract**     | [`0x5611B1621E76af2deffAC8C6187D141e7Ab029e9`](https://sepolia.etherscan.io/address/0x5611B1621E76af2deffAC8C6187D141e7Ab029e9) |
| **DerbyChip (`cDERBY`, ERC-7984)** | [`0x249f5f738A6630ac43b4990Ab41D88398e219a98`](https://sepolia.etherscan.io/address/0x249f5f738A6630ac43b4990Ab41D88398e219a98) |

---

## Why This Game Cannot Exist on a Transparent Chain

On a standard transparent blockchain, every storage slot and mempool payload is public:

1. **Hidden Racer Attributes:** Anyone could read all 4 riders' `speed` and `stamina` from storage before placing a bet
   and guarantee a win.
2. **Private Scouting:** Paying for scouting intel would expose that rider's stats to every observer for free.
3. **Anti-Copy-Betting:** Even with offchain scouting, public wagers in the mempool would leak which rider an informed
   player backed.
4. **Silent Settlement & Bankroll Privacy:** Standard ERC-20 payout transfers reveal both the player's pick and exact
   profit/loss history to everyone.

---

## Confidentiality & Fairness Architecture

| Game Stage                   | Onchain FHE Mechanism                                                                    | Privacy / Fairness Guarantee                                                                                                                                                                            |
| :--------------------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Confidential Bankroll** | `DerbyChip` (`ERC7984`)                                                                  | Balances and transfers stay encrypted (`euint64`). Includes a built-in testnet faucet (`claimFaucet()`) minting 1,000 encrypted `cDERBY`.                                                               |
| **2. Race Creation**         | `startRace()` -> `FHE.randEuint8(32)`                                                    | Generates onchain encrypted `speed` & `stamina` (0-31) for all 4 riders—completely unreadable on block explorers.                                                                                       |
| **3. Private Scouting**      | `scoutRacer()` -> `FHE.select` + `FHE.allow`                                             | Transfers 20 `cDERBY` confidentially and grants ACL decryption rights **only** to `msg.sender`. If balance is insufficient, returns masked sentinel `255` without reverting or leaking balance.         |
| **4. Encrypted Wagers**      | `placeBet()` -> `FHE.fromExternal`                                                       | Both the picked rider (`euint8`) and wager size (`euint64`) are encrypted locally with ZK input proofs. Stores the actual transferred ERC-7984 amount to prevent over-betting.                          |
| **5. Verifiable Fairness**   | `runRace()` -> `FHE.makePubliclyDecryptable` + `finalizeRace()` -> `FHE.checkSignatures` | Rolls encrypted race-day `luck` (0-31) only after bets lock, then verifies KMS threshold decryption proofs onchain so anyone can audit `score = speed + stamina + luck` (tie-breaker: highest `speed`). |
| **6. Silent 3x Settlement**  | `claimPayout()` -> `FHE.eq` + `FHE.select`                                               | Computes `won ? amount * 3 : 0` homomorphically and mints via ERC-7984. Even losing players can execute a silent 0-payout so observers cannot infer win/loss from transaction history.                  |
| **7. Private Analytics**     | `getPlayerBet()` + Client-Side `userDecrypt`                                             | Players can privately decrypt their own historical bet handles locally via EIP-712 KMS permits to view personal win rate, wager volume, and net PnL without leaking anything onchain.                   |

---

## Gameplay & UX Highlights

- **Night-Turf Cyber-Derby Arena:** Animated 60fps SVG jockeys with smooth physics driven directly by verified onchain
  stats (early sprint weighted by `speed`; final stretch decided by `stamina + luck`).
- **No-Spoiler Photo Finish:** Final stat cards, total scores, and winner highlights stay concealed until the lead rider
  crosses the finish line, followed by distinct win/loss visual and Web Audio SFX feedback.
- **Private Player Analytics (`My Stats`):** One-click client-side KMS decryption modal showing personal settled bets,
  win rate, scouting spend, and net `cDERBY` PnL.
- **Onchain Ciphertext Inspector:** Collapsible live panel displaying all 12 `euint8` race handles and the player's
  ERC-7984 balance handle as seen by public explorers.
- **Accessible Onboarding:** Built-in `How to Play` modal, race history switcher (`Race #1, #2...`), and automatic
  Sepolia RPC lag recovery.

---

## Project Structure

```text
insider-derby/
├── contracts/
│   ├── DerbyChip.sol                 # Confidential ERC-7984 token + testnet faucet
│   └── InsiderDerby.sol              # Core FHEVM race engine, scouting, betting & KMS verification
├── deploy/
│   └── 01_deploy_derby.ts            # Hardhat deployment script for Sepolia
├── test/
│   └── InsiderDerby.ts               # End-to-end encrypted lifecycle test suite
└── frontend/
    └── src/
        ├── App.tsx                   # Main arena, betting console, race physics & Sepolia sync
        ├── contracts.ts              # Deployed Sepolia addresses, ABIs & rider roster
        ├── fhe.ts                    # @zama-fhe/relayer-sdk init, ZK encryption & KMS decryption
        ├── sound.ts                  # Procedural Web Audio arcade SFX
        └── components/
            ├── JockeySprite.tsx      # Custom animated SVG rider & steed
            ├── HowToPlayModal.tsx    # Concise gameplay & FHE guide modal
            └── PrivateStatsModal.tsx # Client-side decrypted personal analytics & PnL history
```

---

## Quick Start (Local Development)

### 1. Compile & Run Encrypted Tests

```bash
npm install
npm run compile
npx hardhat test test/InsiderDerby.ts
```

### 2. Run Frontend Locally

```bash
cd frontend
npm install
npm run dev
```

### 3. Play on Sepolia

1. Connect MetaMask on **Ethereum Sepolia** (needs a small amount of Sepolia ETH for gas).
2. Click **`+ 1,000 cDERBY`** to mint confidential chips and **`Authorize Game`** once.
3. Click **`+ New Race`**, privately scout up to 2 riders (`20 cDERBY` each), and place an encrypted 3x wager.
4. Lock the race, verify the KMS decryption proof to watch the live photo finish, then settle your silent ERC-7984
   payout and inspect **`My Stats`**.

---

## Disclaimer

This project is not audited, endorsed or operated by Zama. Use at your own risk.
