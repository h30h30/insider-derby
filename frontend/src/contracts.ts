export const SEPOLIA_CHAIN_ID = 11155111;
export const SEPOLIA_CHAIN_HEX = "0xaa36a7";

export const CHIP_ADDRESS = "0x249f5f738A6630ac43b4990Ab41D88398e219a98";
export const DERBY_ADDRESS = "0x5611B1621E76af2deffAC8C6187D141e7Ab029e9";

export const CHIP_ABI = [
  "function claimFaucet() external",
  "function lastFaucetClaim(address player) external view returns (uint256)",
  "function setOperator(address operator, uint48 until) external",
  "function isOperator(address holder, address spender) external view returns (bool)",
  "function confidentialBalanceOf(address account) external view returns (bytes32)",
];

export const DERBY_ABI = [
  "function raceCount() external view returns (uint256)",
  "function scoutsUsed(uint256 raceId, address player) external view returns (uint8)",
  "function startRace() external returns (uint256 raceId)",
  "function scoutRacer(uint256 raceId, uint8 racerIdx) external",
  "function placeBet(uint256 raceId, bytes32 encRacerIdx, bytes32 encAmount, bytes calldata inputProof) external",
  "function runRace(uint256 raceId) external",
  "function finalizeRace(uint256 raceId, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external",
  "function claimPayout(uint256 raceId) external",
  "function getRaceInfo(uint256 raceId) external view returns (address creator, uint8 status, uint8 winner, uint8[4] revealedSpeed, uint8[4] revealedStamina, uint8[4] revealedLuck, uint16[4] revealedScore)",
  "function getRaceHandles(uint256 raceId) external view returns (bytes32[12] handles)",
  "function getScoutReport(uint256 raceId, address player, uint8 racerIdx) external view returns (bool exists, bytes32 speed, bytes32 stamina)",
  "function getPlayerBet(uint256 raceId, address player) external view returns (bool exists, bool claimed, bytes32 racerIdx, bytes32 amount)",
  "event RaceFinalized(uint256 indexed raceId, uint8 winner, uint8[4] speeds, uint8[4] staminas, uint8[4] lucks)",
];

export const RACERS = [
  { id: 0, name: "VOLT-01", tag: "Sprint Unit", color: "#FFD208", emoji: "⚡" },
  { id: 1, name: "CIPHER-02", tag: "Stealth Runner", color: "#FB7185", emoji: "🎯" },
  { id: 2, name: "GHOST-03", tag: "Endurance Core", color: "#34D399", emoji: "👻" },
  { id: 3, name: "NOVA-04", tag: "Turbo Prototype", color: "#38BDF8", emoji: "🔥" },
];
