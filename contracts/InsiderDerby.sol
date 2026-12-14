// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {
    FHE,
    euint8,
    euint64,
    ebool,
    externalEuint8,
    externalEuint64
} from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { DerbyChip } from "./DerbyChip.sol";

/// @title InsiderDerby
/// @notice Confidential horse/bot racing with private scouting, encrypted bets, and verifiable fairness.
/// @dev Disclaimer: This project is not audited, endorsed or operated by Zama. Use at your own risk.
contract InsiderDerby is ZamaEthereumConfig {
    uint8 public constant NUM_RACERS = 4;
    uint8 public constant MAX_SCOUTS_PER_RACE = 2;
    uint64 public constant SCOUT_FEE = 20 * 1_000_000; // 20 cDERBY
    uint64 public constant PAYOUT_MULTIPLIER = 3;      // 3x payout for picking the winner
    uint8 public constant SCOUT_FAILED_SENTINEL = 255; // Returned if player lacks cDERBY for scout fee

    enum RaceStatus {
        Open,
        Locked,
        Finalized
    }

    struct Race {
        address creator;
        RaceStatus status;
        euint8[4] speed;
        euint8[4] stamina;
        euint8[4] luck;
        uint8[4] revealedSpeed;
        uint8[4] revealedStamina;
        uint8[4] revealedLuck;
        uint16[4] revealedScore;
        uint8 winner;
    }

    struct Bet {
        bool exists;
        bool claimed;
        euint8 racerIdx;
        euint64 amount;
    }

    struct ScoutReport {
        bool exists;
        euint8 speed;
        euint8 stamina;
    }

    DerbyChip public immutable chip;
    uint256 public raceCount;

    mapping(uint256 => Race) internal _races;
    mapping(uint256 => mapping(address => Bet)) internal _bets;
    mapping(uint256 => mapping(address => uint8)) public scoutsUsed;
    mapping(uint256 => mapping(address => mapping(uint8 => ScoutReport))) internal _scouts;

    event RaceStarted(uint256 indexed raceId, address indexed creator);
    event RacerScouted(uint256 indexed raceId, address indexed player, uint8 racerIdx);
    event BetPlaced(uint256 indexed raceId, address indexed player);
    event RaceLocked(uint256 indexed raceId);
    event RaceFinalized(
        uint256 indexed raceId,
        uint8 winner,
        uint8[4] speeds,
        uint8[4] staminas,
        uint8[4] lucks
    );
    event PayoutClaimed(uint256 indexed raceId, address indexed player);

    constructor(address _chip) {
        require(_chip != address(0), "Invalid chip address");
        chip = DerbyChip(_chip);
    }

    /// @notice Step 1: Create a new race with encrypted random speed & stamina (0..31) for 4 racers.
    function startRace() external returns (uint256 raceId) {
        raceId = ++raceCount;
        Race storage race = _races[raceId];
        race.creator = msg.sender;
        race.status = RaceStatus.Open;

        for (uint8 i = 0; i < NUM_RACERS; i++) {
            euint8 spd = FHE.randEuint8(32);
            euint8 sta = FHE.randEuint8(32);
            FHE.allowThis(spd);
            FHE.allowThis(sta);
            race.speed[i] = spd;
            race.stamina[i] = sta;
        }

        emit RaceStarted(raceId, msg.sender);
    }

    /// @notice Step 2 (Optional): Pay 20 cDERBY to privately unlock 1 racer's speed & stamina.
    /// @dev Only msg.sender receives ACL permission to decrypt the scouted stats.
    function scoutRacer(uint256 raceId, uint8 racerIdx) external {
        Race storage race = _races[raceId];
        require(race.creator != address(0), "Race does not exist");
        require(race.status == RaceStatus.Open, "Race not open");
        require(racerIdx < NUM_RACERS, "Invalid racer");
        require(!_scouts[raceId][msg.sender][racerIdx].exists, "Already scouted");
        require(scoutsUsed[raceId][msg.sender] < MAX_SCOUTS_PER_RACE, "Max scouts reached");

        // Charge confidential scout fee (ERC-7984 transfers 0 if balance is insufficient)
        euint64 fee = FHE.asEuint64(SCOUT_FEE);
        FHE.allowTransient(fee, address(chip));
        euint64 actualFee = chip.confidentialTransferFrom(msg.sender, address(this), fee);

        // If payment succeeded, grant real stats; otherwise mask with 255 without reverting or leaking balance
        ebool paid = FHE.eq(actualFee, fee);
        euint8 reportSpeed = FHE.select(paid, race.speed[racerIdx], FHE.asEuint8(SCOUT_FAILED_SENTINEL));
        euint8 reportStamina = FHE.select(paid, race.stamina[racerIdx], FHE.asEuint8(SCOUT_FAILED_SENTINEL));

        FHE.allowThis(reportSpeed);
        FHE.allowThis(reportStamina);
        FHE.allow(reportSpeed, msg.sender);
        FHE.allow(reportStamina, msg.sender);

        _scouts[raceId][msg.sender][racerIdx] = ScoutReport({
            exists: true,
            speed: reportSpeed,
            stamina: reportStamina
        });
        scoutsUsed[raceId][msg.sender] += 1;

        emit RacerScouted(raceId, msg.sender, racerIdx);
    }

    /// @notice Step 3: Submit an encrypted racer pick (0..3) and encrypted cDERBY bet amount.
    function placeBet(
        uint256 raceId,
        externalEuint8 encRacerIdx,
        externalEuint64 encAmount,
        bytes calldata inputProof
    ) external {
        Race storage race = _races[raceId];
        require(race.creator != address(0), "Race does not exist");
        require(race.status == RaceStatus.Open, "Race not open");
        require(!_bets[raceId][msg.sender].exists, "Bet already placed");

        euint8 racerIdx = FHE.fromExternal(encRacerIdx, inputProof);
        euint64 requestedAmount = FHE.fromExternal(encAmount, inputProof);

        // Transfer confidential bet; store ACTUAL transferred amount to prevent over-betting
        FHE.allowTransient(requestedAmount, address(chip));
        euint64 actualAmount = chip.confidentialTransferFrom(msg.sender, address(this), requestedAmount);

        FHE.allowThis(racerIdx);
        FHE.allow(racerIdx, msg.sender);
        FHE.allowThis(actualAmount);
        FHE.allow(actualAmount, msg.sender);

        _bets[raceId][msg.sender] = Bet({
            exists: true,
            claimed: false,
            racerIdx: racerIdx,
            amount: actualAmount
        });

        emit BetPlaced(raceId, msg.sender);
    }

    /// @notice Step 4: Lock bets, roll encrypted race-day luck (0..31), and mark all 12 stats publicly decryptable.
    function runRace(uint256 raceId) external {
        Race storage race = _races[raceId];
        require(race.creator != address(0), "Race does not exist");
        require(race.status == RaceStatus.Open, "Race not open");

        race.status = RaceStatus.Locked;

        for (uint8 i = 0; i < NUM_RACERS; i++) {
            euint8 lck = FHE.randEuint8(32);
            FHE.allowThis(lck);
            race.luck[i] = lck;

            FHE.makePubliclyDecryptable(race.speed[i]);
            FHE.makePubliclyDecryptable(race.stamina[i]);
            FHE.makePubliclyDecryptable(lck);
        }

        emit RaceLocked(raceId);
    }

    /// @notice Step 5: Verify KMS public decryption proof on-chain and publish verifiable race results.
    function finalizeRace(
        uint256 raceId,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        Race storage race = _races[raceId];
        require(race.status == RaceStatus.Locked, "Race not locked");

        // Exact handle order: speed[0..3], stamina[0..3], luck[0..3]
        bytes32[] memory handles = new bytes32[](12);
        for (uint8 i = 0; i < NUM_RACERS; i++) {
            handles[i] = FHE.toBytes32(race.speed[i]);
            handles[i + 4] = FHE.toBytes32(race.stamina[i]);
            handles[i + 8] = FHE.toBytes32(race.luck[i]);
        }

        // Reverts if KMS signatures do not match the on-chain ciphertexts
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        (uint8[4] memory speeds, uint8[4] memory staminas, uint8[4] memory lucks) = abi.decode(
            abiEncodedCleartexts,
            (uint8[4], uint8[4], uint8[4])
        );

        uint8 bestWinner = 0;
        uint16 bestScore = 0;

        for (uint8 i = 0; i < NUM_RACERS; i++) {
            race.revealedSpeed[i] = speeds[i];
            race.revealedStamina[i] = staminas[i];
            race.revealedLuck[i] = lucks[i];

            uint16 score = uint16(speeds[i]) + uint16(staminas[i]) + uint16(lucks[i]);
            race.revealedScore[i] = score;

            if (
                i == 0 ||
                score > bestScore ||
                (score == bestScore && speeds[i] > speeds[bestWinner])
            ) {
                bestScore = score;
                bestWinner = i;
            }
        }

        race.winner = bestWinner;
        race.status = RaceStatus.Finalized;

        emit RaceFinalized(raceId, bestWinner, speeds, staminas, lucks);
    }

    /// @notice Step 6: Privately settle payout via ERC-7984. Neither pick nor win/loss is ever revealed.
    function claimPayout(uint256 raceId) external {
        Race storage race = _races[raceId];
        require(race.status == RaceStatus.Finalized, "Race not finalized");

        Bet storage bet = _bets[raceId][msg.sender];
        require(bet.exists, "No bet placed");
        require(!bet.claimed, "Already claimed");
        bet.claimed = true;

        ebool won = FHE.eq(bet.racerIdx, FHE.asEuint8(race.winner));
        euint64 winPayout = FHE.mul(bet.amount, PAYOUT_MULTIPLIER);
        euint64 payout = FHE.select(won, winPayout, FHE.asEuint64(0));

        FHE.allowTransient(payout, address(chip));
        chip.mintReward(msg.sender, payout);

        emit PayoutClaimed(raceId, msg.sender);
    }

    // ===================== VIEW HELPERS FOR FRONTEND =====================

    function getRaceInfo(uint256 raceId)
        external
        view
        returns (
            address creator,
            RaceStatus status,
            uint8 winner,
            uint8[4] memory revealedSpeed,
            uint8[4] memory revealedStamina,
            uint8[4] memory revealedLuck,
            uint16[4] memory revealedScore
        )
    {
        Race storage r = _races[raceId];
        return (
            r.creator,
            r.status,
            r.winner,
            r.revealedSpeed,
            r.revealedStamina,
            r.revealedLuck,
            r.revealedScore
        );
    }

    /// @notice Returns the 12 ciphertext handles in the exact order required by finalizeRace.
    function getRaceHandles(uint256 raceId) external view returns (bytes32[12] memory handles) {
        Race storage r = _races[raceId];
        for (uint8 i = 0; i < NUM_RACERS; i++) {
            handles[i] = FHE.toBytes32(r.speed[i]);
            handles[i + 4] = FHE.toBytes32(r.stamina[i]);
            handles[i + 8] = FHE.toBytes32(r.luck[i]);
        }
    }

    function getScoutReport(uint256 raceId, address player, uint8 racerIdx)
        external
        view
        returns (bool exists, euint8 speed, euint8 stamina)
    {
        ScoutReport storage rep = _scouts[raceId][player][racerIdx];
        return (rep.exists, rep.speed, rep.stamina);
    }

    function getPlayerBet(uint256 raceId, address player)
        external
        view
        returns (bool exists, bool claimed, euint8 racerIdx, euint64 amount)
    {
        Bet storage b = _bets[raceId][player];
        return (b.exists, b.claimed, b.racerIdx, b.amount);
    }
}
