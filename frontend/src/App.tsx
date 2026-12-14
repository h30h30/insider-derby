import { useEffect, useState } from "react";
import { ethers } from "ethers";
import {
  CHIP_ABI,
  CHIP_ADDRESS,
  DERBY_ABI,
  DERBY_ADDRESS,
  RACERS,
  SEPOLIA_CHAIN_HEX,
  SEPOLIA_CHAIN_ID,
} from "./contracts";
import {
  encryptBetInputs,
  getFheInstance,
  publicDecryptRaceHandles,
  userDecryptHandles,
} from "./fhe";
import { JockeySprite } from "./components/JockeySprite";
import { HowToPlayModal } from "./components/HowToPlayModal";
import { PrivateStatsModal } from "./components/PrivateStatsModal";
import { sfx } from "./sound";

interface RaceInfo {
  creator: string;
  status: number; // 0 = Open, 1 = Locked, 2 = Finalized
  winner: number;
  revealedSpeed: number[];
  revealedStamina: number[];
  revealedLuck: number[];
  revealedScore: number[];
}

interface ScoutData {
  exists: boolean;
  speedHandle: string;
  staminaHandle: string;
  speed?: number;
  stamina?: number;
}

const CONFETTI_COLORS = ["#FFD208", "#FEF08A", "#FFFFFF", "#34D399", "#FB7185", "#38BDF8"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sendWithRpcRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    const msg = String(err?.shortMessage || err?.message || "");
    const isStaleRpc =
      msg.includes("Race does not exist") ||
      msg.includes("Race not locked") ||
      msg.includes("Race not finalized");
    if (isStaleRpc) {
      await sleep(2200);
      return await fn();
    }
    throw err;
  }
}

function getLocalPickKey(account: string, raceId: number) {
  return `insider_derby_pick_${DERBY_ADDRESS.toLowerCase()}_${account.toLowerCase()}_${raceId}`;
}

function saveLocalPick(account: string, raceId: number, pick: number, amount: number) {
  try {
    sessionStorage.setItem(getLocalPickKey(account, raceId), JSON.stringify({ pick, amount }));
  } catch {
    // ignore storage limits
  }
}

function readLocalPick(account: string, raceId: number): { pick: number; amount: number } | null {
  try {
    const raw = sessionStorage.getItem(getLocalPickKey(account, raceId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function computeFinalPositions(info: RaceInfo): number[] {
  const ranked = [0, 1, 2, 3].sort((a, b) => {
    if (info.revealedScore[b] !== info.revealedScore[a]) {
      return info.revealedScore[b] - info.revealedScore[a];
    }
    if (info.revealedSpeed[b] !== info.revealedSpeed[a]) {
      return info.revealedSpeed[b] - info.revealedSpeed[a];
    }
    return a - b;
  });

  const maxScore = info.revealedScore[ranked[0]] || 1;
  const minScore = info.revealedScore[ranked[3]] ?? 0;
  const span = Math.max(maxScore - minScore, 1);

  const positions = [0, 0, 0, 0];
  ranked.forEach((racerIdx, place) => {
    if (place === 0) {
      positions[racerIdx] = 100;
    } else {
      const ratio = (info.revealedScore[racerIdx] - minScore) / span;
      const scoreBased = 64 + ratio * 28;
      const maxAllowed = 93 - (place - 1) * 4.5;
      positions[racerIdx] = Math.min(maxAllowed, Math.max(58, Math.round(scoreBased * 10) / 10));
    }
  });
  return positions;
}

export default function App() {
  const [account, setAccount] = useState<string>("");
  const [chainId, setChainId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>(
    "Connect your Sepolia wallet to enter the Confidential Racing Arena."
  );

  // Modals & UI toggles
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [statsOpen, setStatsOpen] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [showConfetti, setShowConfetti] = useState<boolean>(false);
  const [raceOutcome, setRaceOutcome] = useState<"win" | "loss" | "neutral" | null>(null);
  const [commentary, setCommentary] = useState<string>("READY AT STARTING GATES");

  // Bankroll state
  const [balanceHandle, setBalanceHandle] = useState<string>("");
  const [clearBalance, setClearBalance] = useState<string | null>(null);
  const [operatorActive, setOperatorActive] = useState<boolean>(false);

  // Race state
  const [raceCount, setRaceCount] = useState<number>(0);
  const [raceId, setRaceId] = useState<number>(0);
  const [raceInfo, setRaceInfo] = useState<RaceInfo | null>(null);
  const [raceHandles, setRaceHandles] = useState<string[]>([]);
  const [scoutsUsed, setScoutsUsed] = useState<number>(0);
  const [scoutReports, setScoutReports] = useState<Record<number, ScoutData>>({});

  // Bet state
  const [selectedRacer, setSelectedRacer] = useState<number>(0);
  const [betAmount, setBetAmount] = useState<string>("50");
  const [playerBet, setPlayerBet] = useState<{
    exists: boolean;
    claimed: boolean;
    racerHandle: string;
    amountHandle: string;
    localPick?: number;
    localAmount?: number;
  } | null>(null);

  const [trackProgress, setTrackProgress] = useState<number[]>([0, 0, 0, 0]);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    sfx.enabled = next;
    if (next) sfx.click();
  }

  async function getSignerAndContracts() {
    const eth = (window as any).ethereum;
    if (!eth) throw new Error("MetaMask or Web3 wallet not detected.");
    const provider = new ethers.BrowserProvider(eth);
    const signer = await provider.getSigner();
    const chip = new ethers.Contract(CHIP_ADDRESS, CHIP_ABI, signer);
    const derby = new ethers.Contract(DERBY_ADDRESS, DERBY_ABI, signer);
    return { provider, signer, chip, derby };
  }

  async function waitUntilSynced(checkFn: () => Promise<boolean>, retries = 6) {
    for (let i = 0; i < retries; i++) {
      try {
        if (await checkFn()) return true;
      } catch {
        // retry on transient RPC error
      }
      await sleep(1400);
    }
    return false;
  }

  async function connectWallet() {
    sfx.click();
    try {
      setBusy("Connecting wallet...");
      const eth = (window as any).ethereum;
      if (!eth) {
        setStatusMsg("Please install MetaMask to connect.");
        return;
      }
      await eth.request({ method: "eth_requestAccounts" });
      const provider = new ethers.BrowserProvider(eth);
      const net = await provider.getNetwork();
      const cid = Number(net.chainId);
      setChainId(cid);

      if (cid !== SEPOLIA_CHAIN_ID) {
        await switchToSepolia();
      }

      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      setAccount(addr);
      setStatusMsg("Initializing FHE WASM & Sepolia relayer...");
      await getFheInstance();
      setStatusMsg("Connected to Sepolia — FHE Relayer online!");
      sfx.scoutScan();
    } catch (err: any) {
      setStatusMsg(`Connection failed: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function switchToSepolia() {
    const eth = (window as any).ethereum;
    if (!eth) return;
    try {
      await eth.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: SEPOLIA_CHAIN_HEX }],
      });
      setChainId(SEPOLIA_CHAIN_ID);
    } catch {
      setStatusMsg("Please switch MetaMask to Ethereum Sepolia manually.");
    }
  }

  async function refreshAll(targetRaceId?: number) {
    if (!account) return;
    try {
      const { chip, derby } = await getSignerAndContracts();
      const [balH, isOp, totalRaces] = await Promise.all([
        chip.confidentialBalanceOf(account),
        chip.isOperator(account, DERBY_ADDRESS),
        derby.raceCount(),
      ]);

      setBalanceHandle(balH);
      setOperatorActive(Boolean(isOp));
      const countNum = Number(totalRaces);
      setRaceCount(countNum);

      const activeId = targetRaceId ?? (raceId > 0 ? raceId : countNum);
      if (activeId > 0) {
        setRaceId(activeId);
        await loadRaceData(activeId, derby, account, targetRaceId !== undefined);
      }
    } catch (err: any) {
      console.error(err);
    }
  }

  async function loadRaceData(
    id: number,
    derby: ethers.Contract,
    playerAddr: string,
    switchingRace = false
  ) {
    const [infoRaw, handlesRaw, usedRaw, betRaw] = await Promise.all([
      derby.getRaceInfo(id),
      derby.getRaceHandles(id),
      derby.scoutsUsed(id, playerAddr),
      derby.getPlayerBet(id, playerAddr),
    ]);

    const info: RaceInfo = {
      creator: infoRaw[0],
      status: Number(infoRaw[1]),
      winner: Number(infoRaw[2]),
      revealedSpeed: Array.from(infoRaw[3]).map(Number),
      revealedStamina: Array.from(infoRaw[4]).map(Number),
      revealedLuck: Array.from(infoRaw[5]).map(Number),
      revealedScore: Array.from(infoRaw[6]).map(Number),
    };
    setRaceInfo(info);
    setRaceHandles(Array.from(handlesRaw));
    setScoutsUsed(Number(usedRaw));

    const reports: Record<number, ScoutData> = {};
    for (let i = 0; i < 4; i++) {
      const rep = await derby.getScoutReport(id, playerAddr, i);
      const prev = switchingRace ? undefined : scoutReports[i];
      reports[i] = {
        exists: Boolean(rep[0]),
        speedHandle: rep[1],
        staminaHandle: rep[2],
        speed: prev?.speed,
        stamina: prev?.stamina,
      };
    }
    setScoutReports(reports);

    const onchainBetExists = Boolean(betRaw[0]);
    const onchainBetClaimed = Boolean(betRaw[1]);
    const saved = readLocalPick(playerAddr, id);

    setPlayerBet((prev) => {
      if (!switchingRace && prev?.exists && !onchainBetExists) {
        return prev;
      }
      return {
        exists: onchainBetExists,
        claimed: onchainBetClaimed || (!switchingRace && Boolean(prev?.claimed)),
        racerHandle: betRaw[2],
        amountHandle: betRaw[3],
        localPick: saved?.pick ?? (!switchingRace ? prev?.localPick : undefined),
        localAmount: saved?.amount ?? (!switchingRace ? prev?.localAmount : undefined),
      };
    });

    if (info.status === 2) {
      setTrackProgress(computeFinalPositions(info));
      if (onchainBetExists && saved) {
        if (saved.pick === info.winner) {
          setRaceOutcome("win");
          setCommentary(
            `🎉 YOU WON! ${RACERS[info.winner].name} WON (${info.revealedScore[info.winner]} PTS) — +${saved.amount * 3} cDERBY!`
          );
        } else {
          setRaceOutcome("loss");
          setCommentary(
            `💔 ${RACERS[info.winner].name} WON (${info.revealedScore[info.winner]} PTS) — YOUR PICK STAYED PRIVATE`
          );
        }
      } else {
        setRaceOutcome("neutral");
        setCommentary(
          `🏆 OFFICIAL WINNER: ${RACERS[info.winner].name} (${info.revealedScore[info.winner]} PTS)`
        );
      }
    } else if (info.status === 1) {
      setRaceOutcome(null);
      setTrackProgress([8, 8, 8, 8]);
      setCommentary("BETS LOCKED — READY FOR KMS VERIFICATION");
    } else {
      setRaceOutcome(null);
      setTrackProgress([0, 0, 0, 0]);
      setCommentary("GATES OPEN — SCOUT RIDERS & PLACE ENCRYPTED BETS");
    }
  }

  useEffect(() => {
    if (account && chainId === SEPOLIA_CHAIN_ID) {
      refreshAll();
    }
  }, [account, chainId]);

  async function handleSwitchRace(nextId: number) {
    if (nextId < 1 || nextId > raceCount || !!busy || isAnimating) return;
    sfx.click();
    setShowConfetti(false);
    setRaceOutcome(null);
    setScoutReports({});
    setRaceId(nextId);
    await refreshAll(nextId);
  }

  async function handleClaimFaucet() {
    sfx.click();
    try {
      setBusy("Minting 1,000 cDERBY...");
      setStatusMsg("Sending confidential ERC-7984 faucet tx on Sepolia...");
      const { chip } = await getSignerAndContracts();
      const prevHandle = balanceHandle;
      const tx = await chip.claimFaucet();
      await tx.wait();
      await waitUntilSynced(async () => (await chip.confidentialBalanceOf(account)) !== prevHandle);
      setClearBalance(null);
      await refreshAll();
      sfx.betPlaced();
      setStatusMsg("Minted 1,000 encrypted cDERBY! Click 'Decrypt' to view privately.");
    } catch (err: any) {
      setStatusMsg(`Faucet error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleAuthorizeOperator() {
    sfx.click();
    try {
      setBusy("Authorizing arena...");
      setStatusMsg("Approving InsiderDerby as ERC-7984 operator...");
      const { chip } = await getSignerAndContracts();
      const until = Math.floor(Date.now() / 1000) + 86400 * 7;
      const tx = await chip.setOperator(DERBY_ADDRESS, until);
      await tx.wait();
      await waitUntilSynced(async () => Boolean(await chip.isOperator(account, DERBY_ADDRESS)));
      await refreshAll();
      sfx.scoutScan();
      setStatusMsg("Arena authorized to handle confidential cDERBY bets!");
    } catch (err: any) {
      setStatusMsg(`Operator error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleDecryptBalance() {
    sfx.click();
    try {
      setBusy("Decrypting balance...");
      setStatusMsg("Decrypting your private ERC-7984 balance via KMS...");
      const { signer, chip } = await getSignerAndContracts();
      const balH = await chip.confidentialBalanceOf(account);
      setBalanceHandle(balH);
      const res = await userDecryptHandles(signer, [
        { handle: balH, contractAddress: CHIP_ADDRESS },
      ]);
      const val = res[balH] ?? 0n;
      setClearBalance((Number(val) / 1e6).toLocaleString());
      sfx.scoutScan();
      setStatusMsg("Private balance decrypted client-side!");
    } catch (err: any) {
      setStatusMsg(`Decrypt error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleStartRace() {
    sfx.click();
    try {
      setBusy("Creating encrypted race...");
      setShowConfetti(false);
      setRaceOutcome(null);
      setStatusMsg("Generating onchain encrypted Speed & Stamina via FHE.randEuint8...");
      const { derby } = await getSignerAndContracts();
      const prevCount = raceCount;
      const tx = await derby.startRace();
      await tx.wait();
      await waitUntilSynced(async () => Number(await derby.raceCount()) > prevCount);
      const nextId = Number(await derby.raceCount());
      setScoutReports({});
      setPlayerBet(null);
      await refreshAll(nextId);
      sfx.raceHorn();
      setStatusMsg(`Race #${nextId} live! All 4 jockeys have hidden stats on Sepolia.`);
    } catch (err: any) {
      setStatusMsg(`Start race error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleScoutRacer(idx: number) {
    sfx.click();
    if (!operatorActive) {
      setStatusMsg("Click 'Authorize Game' first so the 20 cDERBY scout fee can transfer.");
      return;
    }
    try {
      setBusy(`Scouting ${RACERS[idx].name}...`);
      setStatusMsg(`Unlocking private ACL permission for ${RACERS[idx].name} (20 cDERBY)...`);
      const { signer, derby } = await getSignerAndContracts();
      const tx = await sendWithRpcRetry(() => derby.scoutRacer(raceId, idx));
      await tx.wait();

      await waitUntilSynced(async () => {
        const rep = await derby.getScoutReport(raceId, account, idx);
        return Boolean(rep[0]);
      });
      await refreshAll(raceId);

      const rep = await derby.getScoutReport(raceId, account, idx);
      setStatusMsg("Decrypting scout intel for your wallet only...");
      const dec = await userDecryptHandles(signer, [
        { handle: rep[1], contractAddress: DERBY_ADDRESS },
        { handle: rep[2], contractAddress: DERBY_ADDRESS },
      ]);

      const spd = Number(dec[rep[1]] ?? 255n);
      const sta = Number(dec[rep[2]] ?? 255n);

      setScoutReports((prev) => ({
        ...prev,
        [idx]: {
          exists: true,
          speedHandle: rep[1],
          staminaHandle: rep[2],
          speed: spd,
          stamina: sta,
        },
      }));
      setClearBalance(null);
      sfx.scoutScan();

      if (spd === 255) {
        setStatusMsg("Scout returned masked sentinel (255): insufficient cDERBY! Claim faucet first.");
      } else {
        setStatusMsg(
          `Private Scout Unlocked! ${RACERS[idx].name} -> Speed ${spd}/31, Stamina ${sta}/31 (only you can see this).`
        );
      }
    } catch (err: any) {
      setStatusMsg(`Scout error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleDecryptExistingScout(idx: number) {
    sfx.click();
    try {
      setBusy(`Decrypting ${RACERS[idx].name}...`);
      const { signer, derby } = await getSignerAndContracts();
      const rep = await derby.getScoutReport(raceId, account, idx);
      const dec = await userDecryptHandles(signer, [
        { handle: rep[1], contractAddress: DERBY_ADDRESS },
        { handle: rep[2], contractAddress: DERBY_ADDRESS },
      ]);
      setScoutReports((prev) => ({
        ...prev,
        [idx]: {
          exists: true,
          speedHandle: rep[1],
          staminaHandle: rep[2],
          speed: Number(dec[rep[1]] ?? 255n),
          stamina: Number(dec[rep[2]] ?? 255n),
        },
      }));
      sfx.scoutScan();
      setStatusMsg(`Scout report for ${RACERS[idx].name} decrypted!`);
    } catch (err: any) {
      setStatusMsg(`Decrypt scout error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handlePlaceBet() {
    sfx.click();
    if (!operatorActive) {
      setStatusMsg("Click 'Authorize Game' first before placing a confidential bet.");
      return;
    }
    const numericAmt = Number(betAmount);
    if (!numericAmt || numericAmt <= 0) {
      setStatusMsg("Enter a valid cDERBY bet amount.");
      return;
    }
    try {
      setBusy("Encrypting bet & ZK proof...");
      setStatusMsg("Encrypting rider pick (euint8) & wager (euint64) locally...");
      const amountMicro = BigInt(Math.floor(numericAmt * 1_000_000));
      const { racerHandle, amountHandle, inputProof } = await encryptBetInputs(
        account,
        selectedRacer,
        amountMicro
      );

      setBusy("Submitting encrypted wager...");
      setStatusMsg("Sending confidential bet transaction to Sepolia...");
      const { derby } = await getSignerAndContracts();
      const tx = await sendWithRpcRetry(() =>
        derby.placeBet(raceId, racerHandle, amountHandle, inputProof)
      );
      await tx.wait();

      saveLocalPick(account, raceId, selectedRacer, numericAmt);
      setPlayerBet({
        exists: true,
        claimed: false,
        racerHandle,
        amountHandle,
        localPick: selectedRacer,
        localAmount: numericAmt,
      });

      await waitUntilSynced(async () => {
        const b = await derby.getPlayerBet(raceId, account);
        return Boolean(b[0]);
      });
      setClearBalance(null);
      await refreshAll(raceId);
      sfx.betPlaced();
      setStatusMsg(
        `Confidential bet locked! Pick & amount hidden onchain (${racerHandle.slice(0, 10)}...).`
      );
    } catch (err: any) {
      setStatusMsg(`Bet error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  async function handleRunRace() {
    sfx.click();
    try {
      setBusy("Locking race & rolling luck...");
      setStatusMsg("Locking wagers, rolling encrypted Race-Day Luck, and opening KMS decrypt...");
      const { derby } = await getSignerAndContracts();
      const tx = await sendWithRpcRetry(() => derby.runRace(raceId));
      await tx.wait();

      await waitUntilSynced(async () => {
        const infoRaw = await derby.getRaceInfo(raceId);
        return Number(infoRaw[1]) >= 1;
      });
      await refreshAll(raceId);
      sfx.raceHorn();
      setStatusMsg("Race locked! Click 'Reveal & Run Photo Finish' to verify KMS proof and race.");
    } catch (err: any) {
      setStatusMsg(`Run race error: ${err?.shortMessage || err?.message}`);
    } finally {
      setBusy("");
    }
  }

  function playRaceAnimation(
    info: RaceInfo,
    knownPick?: number,
    knownAmount?: number
  ) {
    setIsAnimating(true);
    setShowConfetti(false);
    setRaceOutcome(null);
    setTrackProgress([1, 1, 1, 1]);
    setCommentary("AND THEY'RE OFF! EARLY SPRINT PHASE!");
    setStatusMsg(`🏁 Race #${raceId} is LIVE on the track! Watch the photo finish...`);
    sfx.raceHorn();

    const finals = computeFinalPositions(info);
    const fastestEarly = info.revealedSpeed.indexOf(Math.max(...info.revealedSpeed));
    const durationMs = 3900;
    const startTime = performance.now();
    let lastTick = 0;
    let phaseAnnounced = 0;

    const midTargets = [0, 1, 2, 3].map((i) => {
      const speedNorm = (info.revealedSpeed[i] + 6) / 37;
      return Math.min(finals[i] - 14, Math.max(24, finals[i] * (0.38 + speedNorm * 0.22)));
    });

    function stepFrame(now: number) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);

      if (elapsed - lastTick > 260 && t < 0.96) {
        lastTick = elapsed;
        sfx.gallopTick();
      }

      if (t > 0.28 && phaseAnnounced < 1) {
        phaseAnnounced = 1;
        setCommentary(`${RACERS[fastestEarly].name} SURGES AHEAD ON RAW SPEED!`);
      } else if (t > 0.62 && phaseAnnounced < 2) {
        phaseAnnounced = 2;
        setCommentary("FINAL STRETCH — STAMINA & RACE-DAY LUCK KICKING IN!");
      }

      const nextPositions = [0, 1, 2, 3].map((i) => {
        if (t >= 1) return finals[i];
        const u = t;
        const p0 = 1;
        const p1 = midTargets[i];
        const p2 = finals[i];
        const pos = (1 - u) * (1 - u) * p0 + 2 * (1 - u) * u * p1 + u * u * p2;
        return Math.min(finals[i], Math.max(1, pos));
      });

      setTrackProgress(nextPositions);

      if (t < 1) {
        requestAnimationFrame(stepFrame);
      } else {
        setIsAnimating(false);
        const winnerName = RACERS[info.winner].name;
        const winnerPts = info.revealedScore[info.winner];

        if (knownPick !== undefined) {
          if (knownPick === info.winner) {
            setRaceOutcome("win");
            setShowConfetti(true);
            sfx.fanfare();
            const prizeText = knownAmount ? ` (+${(knownAmount * 3).toLocaleString()} cDERBY)` : "";
            setCommentary(`🎉 YOU WON! ${winnerName} TAKES IT WITH ${winnerPts} PTS!${prizeText}`);
            setStatusMsg(
              `🎉 Victory! Your hidden pick ${winnerName} won Race #${raceId}! Click 'Claim Confidential Payout' to mint your 3x reward.`
            );
          } else {
            setRaceOutcome("loss");
            setShowConfetti(false);
            sfx.lossTone();
            setCommentary(`💔 ${winnerName} WINS (${winnerPts} PTS) — YOUR PICK STAYED PRIVATE`);
            setStatusMsg(
              `${winnerName} won Race #${raceId} (${winnerPts} pts). Your losing pick stayed completely private — you can still click 'Claim' to execute a silent 0-payout.`
            );
          }
        } else {
          setRaceOutcome("neutral");
          setShowConfetti(false);
          sfx.finishChime();
          setCommentary(`🏆 PHOTO FINISH! ${winnerName} WINS WITH ${winnerPts} PTS!`);
          setStatusMsg(`Verified onchain! ${winnerName} won Race #${raceId} with ${winnerPts} pts.`);
        }
      }
    }

    requestAnimationFrame(stepFrame);
  }

  async function handleFinalizeRace() {
    sfx.click();
    try {
      setBusy("Fetching KMS threshold proof...");
      setStatusMsg("Requesting verifiable public decryption proof from Zama Relayer...");
      const { derby } = await getSignerAndContracts();
      const handles = Array.from(await derby.getRaceHandles(raceId)) as string[];
      const { abiEncodedClearValues, decryptionProof } =
        await publicDecryptRaceHandles(handles);

      setBusy("Verifying signatures onchain...");
      setStatusMsg("Verifying KMS signatures on Sepolia via FHE.checkSignatures...");
      const tx = await derby.finalizeRace(
        raceId,
        abiEncodedClearValues,
        decryptionProof
      );
      const receipt = await tx.wait();

      let updatedInfo: RaceInfo | null = null;
      if (receipt && receipt.logs) {
        for (const log of receipt.logs) {
          try {
            const parsed = derby.interface.parseLog(log);
            if (parsed && parsed.name === "RaceFinalized") {
              const speeds = Array.from(parsed.args.speeds).map(Number);
              const staminas = Array.from(parsed.args.staminas).map(Number);
              const lucks = Array.from(parsed.args.lucks).map(Number);
              const scores = [0, 1, 2, 3].map((i) => speeds[i] + staminas[i] + lucks[i]);
              updatedInfo = {
                creator: raceInfo?.creator || account,
                status: 2,
                winner: Number(parsed.args.winner),
                revealedSpeed: speeds,
                revealedStamina: staminas,
                revealedLuck: lucks,
                revealedScore: scores,
              };
              break;
            }
          } catch {
            // ignore non-matching logs
          }
        }
      }

      if (!updatedInfo) {
        await waitUntilSynced(async () => {
          const raw = await derby.getRaceInfo(raceId);
          return Number(raw[1]) === 2;
        });
        const updatedRaw = await derby.getRaceInfo(raceId);
        updatedInfo = {
          creator: updatedRaw[0],
          status: Number(updatedRaw[1]),
          winner: Number(updatedRaw[2]),
          revealedSpeed: Array.from(updatedRaw[3]).map(Number),
          revealedStamina: Array.from(updatedRaw[4]).map(Number),
          revealedLuck: Array.from(updatedRaw[5]).map(Number),
          revealedScore: Array.from(updatedRaw[6]).map(Number),
        };
      }

      const saved = readLocalPick(account, raceId);
      const latestBet = await derby.getPlayerBet(raceId, account);
      const hasBet = Boolean(latestBet[0]) || Boolean(playerBet?.exists);
      const knownPick = hasBet ? (saved?.pick ?? playerBet?.localPick) : undefined;
      const knownAmount = hasBet ? (saved?.amount ?? playerBet?.localAmount) : undefined;

      if (Boolean(latestBet[0])) {
        setPlayerBet({
          exists: true,
          claimed: Boolean(latestBet[1]),
          racerHandle: latestBet[2],
          amountHandle: latestBet[3],
          localPick: knownPick,
          localAmount: knownAmount,
        });
      }

      // IMPORTANT: Start animation BEFORE revealing winner cards so nothing is spoiled!
      setRaceInfo(updatedInfo);
      playRaceAnimation(updatedInfo, knownPick, knownAmount);
    } catch (err: any) {
      setStatusMsg(`Finalize error: ${err?.shortMessage || err?.message}`);
      await refreshAll(raceId);
    } finally {
      setBusy("");
    }
  }

  async function handleClaimPayout() {
    sfx.click();
    try {
      setBusy("Settling confidential payout...");
      setStatusMsg("Computing homomorphic FHE.select payout via ERC-7984...");
      const { derby } = await getSignerAndContracts();
      const tx = await sendWithRpcRetry(() => derby.claimPayout(raceId));
      await tx.wait();

      await waitUntilSynced(async () => {
        const b = await derby.getPlayerBet(raceId, account);
        return Boolean(b[1]);
      });
      setClearBalance(null);
      await refreshAll(raceId);
      sfx.scoutScan();
      setStatusMsg(
        "Confidential payout settled! Neither your pick nor win/loss leaked onchain. Click 'Decrypt' in Vault."
      );
    } catch (err: any) {
      setStatusMsg(`Claim error: ${err?.shortMessage || err?.message}`);
      await refreshAll(raceId);
    } finally {
      setBusy("");
    }
  }

  // Only reveal final stats, scores, and winner badge AFTER the track animation finishes!
  const resultsVisible = raceInfo?.status === 2 && !isAnimating;

  const phase = !raceInfo
    ? 0
    : raceInfo.status === 0
    ? 1
    : raceInfo.status === 1 || isAnimating
    ? 2
    : playerBet?.exists && !playerBet.claimed
    ? 3
    : 4;

  return (
    <div className="app">
      {/* COMPACT HEADER HUD */}
      <header className="hud-header">
        <div className="brand-wrap">
          <div className="brand-emblem">
            <JockeySprite color="#09090b" secondary="#09090b" size={34} />
          </div>
          <div>
            <h1 className="brand-title">INSIDER DERBY</h1>
            <p className="brand-sub">
              Confidential Night-Turf Arena • Private Scouting &amp; Encrypted ERC-7984 Bets
            </p>
          </div>
        </div>

        <div className="hud-actions">
          <button
            className="btn-help"
            onClick={() => {
              sfx.click();
              setHelpOpen(true);
            }}
          >
            ❓ How to Play
          </button>

          <button
            className="btn-ghost"
            onClick={() => {
              sfx.click();
              setStatsOpen(true);
            }}
            disabled={!account}
            title="Decrypt your private win rate & PnL locally"
          >
            📊 My Stats
          </button>

          <button
            className="icon-btn"
            onClick={toggleSound}
            title={soundOn ? "Mute SFX" : "Enable SFX"}
          >
            {soundOn ? "🔊" : "🔇"}
          </button>

          {account && (
            <button
              className="icon-btn"
              onClick={() => {
                sfx.click();
                refreshAll();
              }}
              disabled={!!busy || isAnimating}
              title="Refresh Sepolia State"
            >
              ↻
            </button>
          )}

          <a
            className="pill"
            href={`https://sepolia.etherscan.io/address/${DERBY_ADDRESS}`}
            target="_blank"
            rel="noreferrer"
          >
            Contract ↗
          </a>

          {account ? (
            <>
              <span className={`pill ${chainId === SEPOLIA_CHAIN_ID ? "live" : ""}`}>
                <span className="dot-live" />
                {chainId === SEPOLIA_CHAIN_ID ? "Sepolia" : "Wrong Net"}
              </span>
              <span className="pill">
                {account.slice(0, 6)}...{account.slice(-4)}
              </span>
            </>
          ) : (
            <button className="btn-primary" onClick={connectWallet} disabled={!!busy}>
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      {/* STICKY LIVE STATUS TICKER */}
      <div className={`ticker-bar ${busy ? "busy" : ""}`}>
        <span>{busy ? `⏳ ${busy}` : `⚡ ${statusMsg}`}</span>
        {account && chainId !== SEPOLIA_CHAIN_ID && (
          <button className="btn-gold" onClick={switchToSepolia}>
            Switch to Sepolia
          </button>
        )}
      </div>

      {/* 4-STEP COMPACT PROGRESS */}
      <div className="stepper">
        <div className={`step-pill ${phase === 0 ? "active" : "done"}`}>
          <span>1.</span> Start Encrypted Race
        </div>
        <div className={`step-pill ${phase === 1 ? "active" : phase > 1 ? "done" : ""}`}>
          <span>2.</span> Scout &amp; Encrypted Bet
        </div>
        <div className={`step-pill ${phase === 2 ? "active" : phase > 2 ? "done" : ""}`}>
          <span>3.</span> KMS Verify &amp; Race
        </div>
        <div className={`step-pill ${phase === 3 ? "active" : phase >= 4 ? "done" : ""}`}>
          <span>4.</span> Silent 3x Payout
        </div>
      </div>

      {/* SLIM BANKROLL BAR */}
      <section className="panel" style={{ padding: "10px 14px" }}>
        <div className="bankroll-strip">
          <div className="vault-inline">
            <div className="vault-box">
              <div className="vault-label">ERC-7984 Ciphertext Handle</div>
              <div className="mono">
                {balanceHandle
                  ? `${balanceHandle.slice(0, 18)}...${balanceHandle.slice(-8)}`
                  : "Connect wallet"}
              </div>
            </div>

            <div className="vault-box">
              <div className="vault-label">Private Decrypted Chips</div>
              <div className="vault-balance">
                {clearBalance !== null ? `${clearBalance} cDERBY` : "🔒 Encrypted"}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: "7px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              className="btn-emerald"
              onClick={handleClaimFaucet}
              disabled={!account || !!busy || isAnimating}
            >
              + 1,000 cDERBY
            </button>
            <button
              className="btn-ghost"
              onClick={handleAuthorizeOperator}
              disabled={!account || !!busy || operatorActive}
            >
              {operatorActive ? "Approved ✓" : "Authorize Game"}
            </button>
            <button
              className="btn-ghost"
              onClick={handleDecryptBalance}
              disabled={!account || !!busy}
            >
              👁️ Decrypt
            </button>
          </div>
        </div>
      </section>

      {/* MAIN STADIUM ARENA */}
      <section className="panel">
        <div className="panel-head">
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h2 className="panel-title">
              🏟️ Night-Turf Arena {raceId > 0 ? `• Race #${raceId}` : ""}
            </h2>
            {raceCount > 1 && (
              <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                <button
                  className="icon-btn"
                  disabled={raceId <= 1 || !!busy || isAnimating}
                  onClick={() => handleSwitchRace(raceId - 1)}
                >
                  ◀
                </button>
                <span className="pill" style={{ padding: "3px 9px" }}>
                  {raceId} / {raceCount}
                </span>
                <button
                  className="icon-btn"
                  disabled={raceId >= raceCount || !!busy || isAnimating}
                  onClick={() => handleSwitchRace(raceId + 1)}
                >
                  ▶
                </button>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: "7px", alignItems: "center", flexWrap: "wrap" }}>
            {raceInfo && (
              <span
                className={`badge ${
                  isAnimating
                    ? "verified"
                    : raceInfo.status === 0
                    ? "scouted"
                    : raceInfo.status === 1
                    ? "verified"
                    : "champion"
                }`}
              >
                {isAnimating
                  ? "🏁 LIVE RACE IN PROGRESS..."
                  : raceInfo.status === 0
                  ? "OPEN FOR SCOUTING & BETS"
                  : raceInfo.status === 1
                  ? "LOCKED — READY TO VERIFY"
                  : `🏆 WINNER: ${RACERS[raceInfo.winner].name}`}
              </span>
            )}
            <button
              className="btn-primary"
              onClick={handleStartRace}
              disabled={!account || !!busy || isAnimating}
            >
              + New Race
            </button>
          </div>
        </div>

        {/* LIVE STADIUM TRACK */}
        {raceInfo && (
          <div
            className={`stadium-track ${
              resultsVisible && raceOutcome === "win"
                ? "outcome-win"
                : resultsVisible && raceOutcome === "loss"
                ? "outcome-loss"
                : ""
            }`}
          >
            {showConfetti && resultsVisible && raceOutcome === "win" && (
              <div className="confetti-layer">
                {Array.from({ length: 28 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="confetti-piece"
                    style={{
                      left: `${(idx * 3.5 + 2) % 98}%`,
                      background: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
                      animationDelay: `${(idx % 6) * 0.11}s`,
                    }}
                  />
                ))}
              </div>
            )}

            <div className="track-topbar">
              <span>START GATE</span>
              <span
                className={`commentary-badge ${
                  resultsVisible && raceOutcome === "win"
                    ? "win-banner"
                    : resultsVisible && raceOutcome === "loss"
                    ? "loss-banner"
                    : ""
                }`}
              >
                {commentary}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                {resultsVisible && (
                  <button
                    className="icon-btn"
                    style={{ padding: "2px 8px", fontSize: "0.7rem" }}
                    onClick={() =>
                      playRaceAnimation(
                        raceInfo,
                        playerBet?.exists ? playerBet.localPick : undefined,
                        playerBet?.exists ? playerBet.localAmount : undefined
                      )
                    }
                    disabled={isAnimating}
                  >
                    ▶ Replay
                  </button>
                )}
                <span>FINISH 🏁</span>
              </div>
            </div>

            <div className="lanes-wrapper">
              <div className="distance-line" style={{ left: "34%" }} />
              <div className="distance-line" style={{ left: "58%" }} />
              <div className="distance-line" style={{ left: "80%" }} />
              <div className="finish-checker" />

              {RACERS.map((r, i) => {
                const safeLeft = 6 + trackProgress[i] * 0.84;
                return (
                  <div className="track-lane" key={r.id}>
                    <div className="lane-tag" style={{ color: r.color }}>
                      <span className="lane-num" style={{ background: r.color }}>
                        0{r.id + 1}
                      </span>
                      <span>{r.name}</span>
                    </div>

                    <div className="lane-runway">
                      <div className="runner-entity" style={{ left: `${safeLeft}%` }}>
                        {isAnimating && (
                          <div
                            className="runner-glow"
                            style={{
                              width: `${18 + (trackProgress[i] % 16)}px`,
                              background: r.color,
                            }}
                          />
                        )}
                        <JockeySprite
                          color={r.color}
                          running={isAnimating}
                          size={42}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* INTEGRATED ACTION / BET / CLAIM CONSOLE */}
        {raceInfo && (
          <div className="arena-action-bar">
            {isAnimating ? (
              <span className="pill live">
                <span className="dot-live" />
                Photo Finish in progress — official verified stats unlock at the finish line!
              </span>
            ) : raceInfo.status === 0 ? (
              <>
                {!playerBet?.exists ? (
                  <div className="bet-inputs">
                    <select
                      value={selectedRacer}
                      onChange={(e) => {
                        sfx.click();
                        setSelectedRacer(Number(e.target.value));
                      }}
                    >
                      {RACERS.map((r) => (
                        <option key={r.id} value={r.id}>
                          Pick #{r.id + 1} {r.name}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={1000}
                      style={{ width: "84px" }}
                      value={betAmount}
                      onChange={(e) => setBetAmount(e.target.value)}
                    />

                    <div className="chip-presets">
                      {["25", "50", "100", "250"].map((val) => (
                        <button
                          key={val}
                          className={`chip-btn ${betAmount === val ? "active" : ""}`}
                          onClick={() => {
                            sfx.click();
                            setBetAmount(val);
                          }}
                        >
                          {val}
                        </button>
                      ))}
                    </div>

                    <button
                      className="btn-emerald"
                      onClick={handlePlaceBet}
                      disabled={!account || !!busy}
                    >
                      🔒 Bet Encrypted (3x)
                    </button>
                  </div>
                ) : (
                  <span className="pill live">
                    <span className="dot-live" />
                    Encrypted Bet Locked Onchain ✓
                  </span>
                )}

                <button
                  className="btn-gold"
                  onClick={handleRunRace}
                  disabled={!account || !!busy}
                >
                  {playerBet?.exists
                    ? "🏁 Lock Bets & Roll Luck →"
                    : "⏭️ Skip Bet & Run Race →"}
                </button>
              </>
            ) : raceInfo.status === 1 ? (
              <>
                <span className="pill">
                  All 12 encrypted stats ready — verify KMS proof to run the race!
                </span>
                <button
                  className="btn-gold"
                  onClick={handleFinalizeRace}
                  disabled={!account || !!busy}
                >
                  ✨ Reveal &amp; Run Photo Finish (KMS Proof)
                </button>
              </>
            ) : (
              <>
                {playerBet?.exists ? (
                  !playerBet.claimed ? (
                    <button
                      className={raceOutcome === "loss" ? "btn-ghost" : "btn-emerald"}
                      onClick={handleClaimPayout}
                      disabled={!account || !!busy}
                    >
                      {raceOutcome === "loss"
                        ? "🔒 Settle Silent 0-Payout (Preserve Privacy)"
                        : "💰 Claim Confidential Payout (FHE.select)"}
                    </button>
                  ) : (
                    <span className="pill live">
                      <span className="dot-live" />
                      Silent Payout Settled — Click &apos;Decrypt&apos; or &apos;My Stats&apos; above
                    </span>
                  )
                ) : (
                  <span className="pill">No wager placed on Race #{raceId}.</span>
                )}

                <button
                  className="btn-primary"
                  onClick={handleStartRace}
                  disabled={!account || !!busy}
                >
                  + Launch Next Race
                </button>
              </>
            )}
          </div>
        )}

        {/* 4 COMPACT JOCKEY CARDS (NO SPOILER WHILE ANIMATING!) */}
        <div className="racers-grid">
          {RACERS.map((r, i) => {
            const scout = scoutReports[i];
            const isFinal = resultsVisible;
            const isWinner = isFinal && raceInfo?.winner === i;
            const isSelected = selectedRacer === i && raceInfo?.status === 0;

            const knownSpeed = isFinal
              ? raceInfo!.revealedSpeed[i]
              : scout?.speed !== undefined && scout.speed !== 255
              ? scout.speed
              : null;

            const knownStamina = isFinal
              ? raceInfo!.revealedStamina[i]
              : scout?.stamina !== undefined && scout.stamina !== 255
              ? scout.stamina
              : null;

            const knownLuck = isFinal ? raceInfo!.revealedLuck[i] : null;

            return (
              <div
                key={r.id}
                className={`racer-card ${isSelected ? "selected" : ""} ${
                  isWinner ? "winner" : ""
                }`}
                onClick={() => {
                  if (raceInfo?.status === 0) {
                    sfx.click();
                    setSelectedRacer(i);
                  }
                }}
              >
                <div className="racer-card-top">
                  <div className="racer-identity">
                    <div className="racer-avatar">
                      <JockeySprite color={r.color} size={35} />
                    </div>
                    <div>
                      <div className="racer-name" style={{ color: r.color }}>
                        #{r.id + 1} {r.name}
                      </div>
                      <div className="racer-role">{r.tag}</div>
                    </div>
                  </div>

                  {isWinner ? (
                    <span className="badge champion">🏆 Win</span>
                  ) : isFinal ? (
                    <span className="badge verified">✓ Verified</span>
                  ) : isAnimating ? (
                    <span className="badge verified">🏁 Racing</span>
                  ) : scout?.exists ? (
                    <span className="badge scouted">👁️ Scouted</span>
                  ) : (
                    <span className="badge locked">🔒 Hidden</span>
                  )}
                </div>

                <div className="stat-meter">
                  <div className="stat-meter-head">
                    <span>⚡ Speed</span>
                    <strong>
                      {knownSpeed !== null ? `${knownSpeed}/31` : "🔒 euint8"}
                    </strong>
                  </div>
                  <div className="meter-track">
                    {knownSpeed !== null ? (
                      <div
                        className="meter-fill"
                        style={{
                          width: `${Math.round((knownSpeed / 31) * 100)}%`,
                          background: r.color,
                        }}
                      />
                    ) : (
                      <div className="meter-encrypted" />
                    )}
                  </div>
                </div>

                <div className="stat-meter">
                  <div className="stat-meter-head">
                    <span>🛡️ Stamina</span>
                    <strong>
                      {knownStamina !== null ? `${knownStamina}/31` : "🔒 euint8"}
                    </strong>
                  </div>
                  <div className="meter-track">
                    {knownStamina !== null ? (
                      <div
                        className="meter-fill"
                        style={{
                          width: `${Math.round((knownStamina / 31) * 100)}%`,
                          background: "#10b981",
                        }}
                      />
                    ) : (
                      <div className="meter-encrypted" />
                    )}
                  </div>
                </div>

                <div className="stat-meter">
                  <div className="stat-meter-head">
                    <span>🎲 Luck</span>
                    <strong>
                      {knownLuck !== null ? `${knownLuck}/31` : "Hidden"}
                    </strong>
                  </div>
                  <div className="meter-track">
                    {knownLuck !== null ? (
                      <div
                        className="meter-fill"
                        style={{
                          width: `${Math.round((knownLuck / 31) * 100)}%`,
                          background: "#f59e0b",
                        }}
                      />
                    ) : (
                      <div className="meter-encrypted" style={{ opacity: 0.45 }} />
                    )}
                  </div>
                </div>

                {isFinal && (
                  <div className="total-score-box">
                    <span>SCORE</span>
                    <strong style={{ color: isWinner ? "#fbbf24" : r.color }}>
                      {raceInfo!.revealedScore[i]} PTS
                    </strong>
                  </div>
                )}

                {raceInfo?.status === 0 && (
                  <div style={{ marginTop: "8px" }} onClick={(e) => e.stopPropagation()}>
                    {scout?.exists && scout.speed === undefined ? (
                      <button
                        className="btn-emerald"
                        style={{ width: "100%", padding: "6px 8px", fontSize: "0.76rem" }}
                        onClick={() => handleDecryptExistingScout(i)}
                        disabled={!!busy}
                      >
                        👁️ Decrypt Scout
                      </button>
                    ) : (
                      <button
                        className="btn-ghost"
                        style={{ width: "100%", padding: "6px 8px", fontSize: "0.76rem" }}
                        onClick={() => handleScoutRacer(i)}
                        disabled={
                          !account || !!busy || scout?.exists || scoutsUsed >= 2
                        }
                      >
                        {scout?.exists
                          ? "Scout Unlocked ✓"
                          : `🔍 Scout (20) • ${2 - scoutsUsed} left`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* COLLAPSIBLE ONCHAIN CIPHERTEXT INSPECTOR */}
      {raceHandles.length === 12 && (
        <section className="panel" style={{ padding: "10px 14px" }}>
          <div className="panel-head" style={{ marginBottom: inspectorOpen ? "10px" : 0 }}>
            <h2 className="panel-title">🔎 Onchain Ciphertext Inspector (Sepolia Handles)</h2>
            <button
              className="btn-ghost"
              style={{ padding: "5px 10px", fontSize: "0.75rem" }}
              onClick={() => {
                sfx.click();
                setInspectorOpen((v) => !v);
              }}
            >
              {inspectorOpen ? "Hide Handles ▲" : "Inspect 12 Live Handles ▼"}
            </button>
          </div>

          {inspectorOpen && (
            <div className="inspector-grid">
              {RACERS.map((r, i) => (
                <div className="handle-card" key={r.id}>
                  <div
                    style={{
                      fontFamily: "Chakra Petch, sans-serif",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      color: r.color,
                      marginBottom: "4px",
                    }}
                  >
                    #{r.id + 1} {r.name} Ciphertexts
                  </div>
                  <div className="mono">SPD: {raceHandles[i].slice(0, 22)}...</div>
                  <div className="mono">STA: {raceHandles[i + 4].slice(0, 22)}...</div>
                  <div className="mono">LCK: {raceHandles[i + 8].slice(0, 22)}...</div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <footer className="disclaimer">
        This project is not audited, endorsed or operated by Zama. Use at your own risk.
      </footer>

      <HowToPlayModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <PrivateStatsModal
        open={statsOpen}
        onClose={() => setStatsOpen(false)}
        account={account}
        raceCount={raceCount}
      />
    </div>
  );
}