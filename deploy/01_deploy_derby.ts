import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, execute } = hre.deployments;

  const chip = await deploy("DerbyChip", {
    from: deployer,
    args: [],
    log: true,
  });

  const derby = await deploy("InsiderDerby", {
    from: deployer,
    args: [chip.address],
    log: true,
  });

  await execute(
    "DerbyChip",
    { from: deployer, log: true },
    "setGameContract",
    derby.address
  );

  console.log("========================================");
  console.log("DerbyChip (ERC-7984):", chip.address);
  console.log("InsiderDerby Game:   ", derby.address);
  console.log("========================================");
};

export default func;
func.id = "deploy_insider_derby";
func.tags = ["InsiderDerby"];