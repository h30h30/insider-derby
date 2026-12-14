import React, { useState } from "react";
import { ethers } from "ethers";
import { DERBY_ABI, DERBY_ADDRESS, RACERS } from "../contracts";
import { userDecryptHandles } from "../fhe";

interface Props {
  open: boolean;
  onClose: () => void;
  account: string;
  raceCount: number;
}

interface HistoryRow {
  raceId: number;
  status: number;
  winner: number;
  scouts: number;
  betExists: boolean;
  claimed: boolean;
  pick?: number;
  wager?: number;
  payout?: number;
  outcome: "WIN" | "LOSS" | "OPEN" | "NO_BET";
}

export const PrivateStatsModal: React.FC<Props> = ({
  open,
  onClose,
  account,
  raceCount,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<HistoryRow[] | null>(null);

  if (!open) return null;

  async function handleDecryptAnalytics() {
    if (!account) return;
    setLoading(true);
    setError("");
    try {
      const eth = (window as any).ethereum;
      const provider = new ethers.BrowserProvider(eth);
      const signer = await provider.getSigner();
      const derby = new ethers.Contract(DERBY_ADDRESS, DERBY_ABI, signer);

      const total = Math.max(raceCount, Number(await derby.raceCount()));
      const rawItems: {
        raceId: number;
        status: number;
        winner: number;
        scouts: number;
        betExists: boolean;
        claimed: boolean;
        racerHandle: string;
        amountHandle: string;
      }[] = [];

      const pairsToDecrypt: { handle: string; contractAddress: string }[] = [];

      for (let id = 1; id <= total; id++) {
        const [infoRaw, betRaw, usedRaw] = await Promise.all([
          derby.getRaceInfo(id),
          derby.getPlayerBet(id, account),
          derby.scoutsUsed(id, account),
        ]);
        const betExists = Boolean(betRaw[0]);
        const racerHandle = betRaw[2];
        const amountHandle = betRaw[3];

        if (betExists) {
          pairsToDecrypt.push({ handle: racerHandle, contractAddress: DERBY_ADDRESS });
          pairsToDecrypt.push({ handle: amountHandle, contractAddress: DERBY_ADDRESS });
        }

        rawItems.push({
          raceId: id,
          status: Number(infoRaw[1]),
          winner: Number(infoRaw[2]),
          scouts: Number(usedRaw),
          betExists,
          claimed: Boolean(betRaw[1]),
          racerHandle,
          amountHandle,
        });
      }

      const decrypted =
        pairsToDecrypt.length > 0
          ? await userDecryptHandles(signer, pairsToDecrypt)
          : {};

      const computed: HistoryRow[] = rawItems
        .map((item) => {
          if (!item.betExists) {
            return {
              raceId: item.raceId,
              status: item.status,
              winner: item.winner,
              scouts: item.scouts,
              betExists: false,
              claimed: false,
              outcome: "NO_BET" as const,
            };
          }

          const pick = Number(decrypted[item.racerHandle] ?? 0n);
          const wager = Number(decrypted[item.amountHandle] ?? 0n) / 1e6;

          if (item.status < 2) {
            return {
              raceId: item.raceId,
              status: item.status,
              winner: item.winner,
              scouts: item.scouts,
              betExists: true,
              claimed: item.claimed,
              pick,
              wager,
              outcome: "OPEN" as const,
            };
          }

          const won = pick === item.winner;
          return {
            raceId: item.raceId,
            status: item.status,
            winner: item.winner,
            scouts: item.scouts,
            betExists: true,
            claimed: item.claimed,
            pick,
            wager,
            payout: won ? wager * 3 : 0,
            outcome: won ? ("WIN" as const) : ("LOSS" as const),
          };
        })
        .reverse();

      setRows(computed);
    } catch (err: any) {
      setError(err?.shortMessage || err?.message || "Failed to decrypt private stats.");
    } finally {
      setLoading(false);
    }
  }

  const settledBets = (rows || []).filter(
    (r) => r.outcome === "WIN" || r.outcome === "LOSS"
  );
  const wins = settledBets.filter((r) => r.outcome === "WIN").length;
  const winRate =
    settledBets.length > 0 ? Math.round((wins / settledBets.length) * 100) : 0;
  const totalWagered = (rows || []).reduce((acc, r) => acc + (r.wager || 0), 0);
  const totalPayout = settledBets.reduce((acc, r) => acc + (r.payout || 0), 0);
  const totalScoutFees = (rows || []).reduce((acc, r) => acc + r.scouts * 20, 0);
  const netPnl = totalPayout - settledBets.reduce((acc, r) => acc + (r.wager || 0), 0) - totalScoutFees;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: "740px" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>📊 PRIVATE PLAYER ANALYTICS</h2>
            <p className="modal-sub">
              Decrypted client-side for your wallet only via FHE ACL — invisible to block explorers &amp; other players
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="modal-why" style={{ marginTop: 0, marginBottom: "14px" }}>
          <strong>Zero-Leak Privacy Guarantee:</strong>
          <p>
            Every bet&apos;s rider pick and amount stays encrypted on Sepolia. Clicking below
            uses your private EIP-712 KMS permit to decrypt <em>your own</em> encrypted bet
            handles locally in this browser—nothing is published onchain.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "14px", flexWrap: "wrap" }}>
          <span className="pill">
            Wallet: {account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Not Connected"} • {raceCount} Total Races
          </span>
          <button
            className="btn-gold"
            onClick={handleDecryptAnalytics}
            disabled={!account || loading}
          >
            {loading ? "⏳ Decrypting via KMS..." : rows ? "↻ Refresh Private Stats" : "🔓 Decrypt My Private Stats"}
          </button>
        </div>

        {error && (
          <div className="ticker-bar busy" style={{ position: "static", marginBottom: "12px" }}>
            <span>⚠️ {error}</span>
          </div>
        )}

        {rows && (
          <>
            <div className="stats-kpi-grid">
              <div className="kpi-card">
                <div className="vault-label">Settled Bets</div>
                <div className="kpi-val">{settledBets.length}</div>
              </div>
              <div className="kpi-card">
                <div className="vault-label">Private Win Rate</div>
                <div className="kpi-val" style={{ color: "#ffd208" }}>
                  {winRate}% ({wins}/{settledBets.length})
                </div>
              </div>
              <div className="kpi-card">
                <div className="vault-label">Total Wagered</div>
                <div className="kpi-val">{totalWagered.toLocaleString()} cDERBY</div>
              </div>
              <div className="kpi-card">
                <div className="vault-label">Private Net PnL (incl. Scouts)</div>
                <div
                  className="kpi-val"
                  style={{ color: netPnl >= 0 ? "#34d399" : "#fb7185" }}
                >
                  {netPnl >= 0 ? "+" : ""}
                  {netPnl.toLocaleString()} cDERBY
                </div>
              </div>
            </div>

            <div className="stats-table-wrap">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>Race</th>
                    <th>Your Private Pick</th>
                    <th>Official Winner</th>
                    <th>Wager</th>
                    <th>Scouts</th>
                    <th>Private Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", color: "var(--muted)" }}>
                        No races played yet.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.raceId}>
                        <td>#{r.raceId}</td>
                        <td>
                          {r.betExists && r.pick !== undefined ? (
                            <span style={{ color: RACERS[r.pick]?.color, fontWeight: 700 }}>
                              {RACERS[r.pick]?.name ?? `#${r.pick + 1}`}
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted)" }}>—</span>
                          )}
                        </td>
                        <td>
                          {r.status === 2 ? (
                            <span style={{ color: RACERS[r.winner]?.color, fontWeight: 700 }}>
                              {RACERS[r.winner]?.name}
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted)" }}>In Progress</span>
                          )}
                        </td>
                        <td>{r.wager ? `${r.wager} cDERBY` : "—"}</td>
                        <td>{r.scouts > 0 ? `${r.scouts} (-${r.scouts * 20})` : "0"}</td>
                        <td>
                          {r.outcome === "WIN" && (
                            <span className="badge scouted">
                              🏆 WIN (+{(r.payout || 0).toLocaleString()})
                            </span>
                          )}
                          {r.outcome === "LOSS" && (
                            <span className="badge loss-badge">LOSS (Hidden)</span>
                          )}
                          {r.outcome === "OPEN" && (
                            <span className="badge verified">PENDING</span>
                          )}
                          {r.outcome === "NO_BET" && (
                            <span className="badge locked">SPECTATED</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};