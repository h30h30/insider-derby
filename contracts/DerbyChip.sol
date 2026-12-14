// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { FHE, euint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";
import { ERC7984 } from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title DerbyChip (cDERBY)
/// @notice Confidential ERC-7984 betting chip for Insider Derby.
/// @dev Disclaimer: This project is not audited, endorsed or operated by Zama. Use at your own risk.
contract DerbyChip is ZamaEthereumConfig, ERC7984 {
    address public owner;
    address public gameContract;

    // 1,000 cDERBY (ERC-7984 default decimals = 6)
    uint64 public constant FAUCET_AMOUNT = 1_000 * 1_000_000;
    uint256 public constant FAUCET_COOLDOWN = 60 seconds;

    mapping(address => uint256) public lastFaucetClaim;

    event GameContractUpdated(address indexed gameContract);
    event FaucetClaimed(address indexed player);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyGame() {
        require(msg.sender == gameContract, "Only game contract");
        _;
    }

    constructor() ERC7984("Derby Chip", "cDERBY", "") {
        owner = msg.sender;
    }

    function setGameContract(address _gameContract) external onlyOwner {
        require(_gameContract != address(0), "Zero address");
        gameContract = _gameContract;
        emit GameContractUpdated(_gameContract);
    }

    /// @notice Testnet faucet so players and judges can mint 1,000 encrypted cDERBY.
    function claimFaucet() external {
        require(
            block.timestamp >= lastFaucetClaim[msg.sender] + FAUCET_COOLDOWN,
            "Wait 60s before next claim"
        );
        lastFaucetClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, FHE.asEuint64(FAUCET_AMOUNT));
        emit FaucetClaimed(msg.sender);
    }

    /// @notice Mints encrypted race winnings directly to the player without revealing win/loss or amount.
    function mintReward(address to, euint64 amount) external onlyGame {
        _mint(to, amount);
    }
}
