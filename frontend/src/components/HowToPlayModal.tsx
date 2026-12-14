import React from "react";

interface Props {
  open: boolean;
  onClose: () => void;
}

export const HowToPlayModal: React.FC<Props> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>HOW TO PLAY INSIDER DERBY</h2>
            <p className="modal-sub">
              Private scouting, encrypted wagers, and verifiable FHE fairness on Sepolia
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="guide-steps">
          <div className="guide-step">
            <span className="step-num">1</span>
            <div>
              <strong>Get Encrypted Chips (ERC-7984)</strong>
              <p>
                Click <em>Claim 1,000 cDERBY</em> to mint confidential testnet chips,
                then click <em>Authorize Game</em> once so the arena contract can
                transfer your encrypted bets.
              </p>
            </div>
          </div>

          <div className="guide-step">
            <span className="step-num">2</span>
            <div>
              <strong>Start a Race with Hidden Stats</strong>
              <p>
                Every racer gets onchain encrypted <code>Speed</code> and{" "}
                <code>Stamina</code> (0–31) generated via <code>FHE.randEuint8</code>.
                Nobody—not even block explorers—can see which rider is strongest.
              </p>
            </div>
          </div>

          <div className="guide-step">
            <span className="step-num">3</span>
            <div>
              <strong>Private Scouting (Your Eyes Only)</strong>
              <p>
                Spend <strong>20 cDERBY</strong> to scout up to 2 riders. Only your
                wallet receives ACL permission to decrypt their real Speed &amp; Stamina.
              </p>
            </div>
          </div>

          <div className="guide-step">
            <span className="step-num">4</span>
            <div>
              <strong>Place an Encrypted Bet (3x Payout)</strong>
              <p>
                Both your chosen rider (<code>euint8</code>) and bet amount (
                <code>euint64</code>) are encrypted locally before hitting the chain—so
                other players cannot copy your scouted pick!
              </p>
            </div>
          </div>

          <div className="guide-step">
            <span className="step-num">5</span>
            <div>
              <strong>Verifiable Race &amp; Silent Settlement</strong>
              <p>
                Locking the race rolls encrypted <code>Race-Day Luck</code> (0–31) and
                publishes KMS-verified stats so anyone can verify the winner (
                <code>Speed + Stamina + Luck</code>; tie-breaker: highest Speed). When
                you click <em>Claim Payout</em>, <code>FHE.select</code> credits{" "}
                <strong>3x</strong> on a win or <strong>0</strong> on a loss without
                ever revealing your pick onchain.
              </p>
            </div>
          </div>
        </div>

        <div className="modal-why">
          <strong>Why is this impossible on a transparent blockchain?</strong>
          <p>
            On a standard EVM chain, anyone could read racer stats directly from
            storage, inspect every scouted result, and copy bets from the mempool.
            FHE keeps hidden stats, private intel, wagers, and payouts encrypted
            end-to-end while still proving race fairness publicly.
          </p>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "16px" }}>
          <button className="btn-primary" onClick={onClose}>
            Got It — Back to the Track 🏁
          </button>
        </div>
      </div>
    </div>
  );
};