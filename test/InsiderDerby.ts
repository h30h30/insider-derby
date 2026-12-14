import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

describe("InsiderDerby full encrypted lifecycle", function () {
  it("runs faucet -> scout -> encrypted bet -> public decrypt -> confidential payout", async function () {
    const [deployer, alice] = await ethers.getSigners();

    // 1. Deploy DerbyChip and InsiderDerby
    const ChipFactory = await ethers.getContractFactory("DerbyChip");
    const chip = await ChipFactory.deploy();
    await chip.waitForDeployment();
    const chipAddress = await chip.getAddress();

    const DerbyFactory = await ethers.getContractFactory("InsiderDerby");
    const derby = await DerbyFactory.deploy(chipAddress);
    await derby.waitForDeployment();
    const derbyAddress = await derby.getAddress();

    await (await chip.connect(deployer).setGameContract(derbyAddress)).wait();

    // 2. Alice claims 1,000 cDERBY from faucet and authorizes InsiderDerby as operator
    await (await chip.connect(alice).claimFaucet()).wait();
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    await (await chip.connect(alice).setOperator(derbyAddress, expiry)).wait();

    const startBalHandle = await chip.confidentialBalanceOf(alice.address);
    const startBal = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      startBalHandle,
      chipAddress,
      alice
    );
    expect(startBal).to.equal(1_000_000_000n); // 1,000 cDERBY

    // 3. Start Race #1
    await (await derby.connect(alice).startRace()).wait();
    const raceId = 1n;

    // 4. Alice privately scouts Racer #0 (costs 20 cDERBY)
    await (await derby.connect(alice).scoutRacer(raceId, 0)).wait();
    const report = await derby.getScoutReport(raceId, alice.address, 0);
    expect(report.exists).to.equal(true);

    const scoutedSpeed = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      report.speed,
      derbyAddress,
      alice
    );
    const scoutedStamina = await fhevm.userDecryptEuint(
      FhevmType.euint8,
      report.stamina,
      derbyAddress,
      alice
    );
    expect(scoutedSpeed).to.be.lessThan(32n);
    expect(scoutedStamina).to.be.lessThan(32n);
    console.log(`  Scouted Racer #0 -> Speed: ${scoutedSpeed}, Stamina: ${scoutedStamina}`);

    // 5. Alice places an encrypted bet: 100 cDERBY on Racer #0
    const betAmount = 100_000_000n; // 100 cDERBY
    const encryptedInput = await fhevm
      .createEncryptedInput(derbyAddress, alice.address)
      .add8(0)
      .add64(betAmount)
      .encrypt();

    await (
      await derby
        .connect(alice)
        .placeBet(
          raceId,
          encryptedInput.handles[0],
          encryptedInput.handles[1],
          encryptedInput.inputProof
        )
    ).wait();

    // 6. Lock race and generate encrypted luck
    await (await derby.connect(alice).runRace(raceId)).wait();

    // 7. Publicly decrypt all 12 stats and verify signatures on-chain
    const handles = Array.from(await derby.getRaceHandles(raceId));
    const publicResult = await fhevm.publicDecrypt(handles);

    await (
      await derby
        .connect(alice)
        .finalizeRace(
          raceId,
          publicResult.abiEncodedClearValues,
          publicResult.decryptionProof
        )
    ).wait();

    const info = await derby.getRaceInfo(raceId);
    expect(info.status).to.equal(2n); // Finalized
    expect(info.revealedSpeed[0]).to.equal(scoutedSpeed);
    expect(info.revealedStamina[0]).to.equal(scoutedStamina);
    console.log(`  Race #1 Winner: Racer #${info.winner}, Scores:`, info.revealedScore);

    // 8. Claim confidential payout and verify final balance
    await (await derby.connect(alice).claimPayout(raceId)).wait();

    const finalBalHandle = await chip.confidentialBalanceOf(alice.address);
    const finalBal = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      finalBalHandle,
      chipAddress,
      alice
    );

    // Expected: 1000 - 20 (scout) - 100 (bet) + (300 if Racer #0 won else 0)
    const expectedBal = info.winner === 0n ? 1_180_000_000n : 880_000_000n;
    expect(finalBal).to.equal(expectedBal);
    console.log(`  Alice final confidential balance: ${Number(finalBal) / 1e6} cDERBY`);
  });
});
