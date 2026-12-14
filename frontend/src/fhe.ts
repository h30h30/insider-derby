import { ethers } from "ethers";
import { CHIP_ADDRESS, DERBY_ADDRESS } from "./contracts";

let fheInstance: any = null;
let initPromise: Promise<any> | null = null;

interface CachedPermit {
  userAddress: string;
  publicKey: string;
  privateKey: string;
  signature: string;
  startTimestamp: number;
  durationDays: number;
}

let cachedPermit: CachedPermit | null = null;

export async function getFheInstance() {
  if (fheInstance) return fheInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const sdk: any = await import("@zama-fhe/relayer-sdk/web");
      await sdk.initSDK();
      const eth = (window as any).ethereum;
      const config = sdk.SepoliaConfig || sdk.default?.SepoliaConfig;
      const createInst = sdk.createInstance || sdk.default?.createInstance;
      fheInstance = await createInst({
        ...config,
        network: eth,
      });
      return fheInstance;
    })();
  }
  return initPromise;
}

export async function encryptBetInputs(
  userAddress: string,
  racerIdx: number,
  amountMicro: bigint
): Promise<{ racerHandle: string; amountHandle: string; inputProof: string }> {
  const instance = await getFheInstance();
  const input = instance.createEncryptedInput(DERBY_ADDRESS, userAddress);
  input.add8(racerIdx);
  input.add64(amountMicro);
  const encrypted = await input.encrypt();

  return {
    racerHandle: ethers.hexlify(encrypted.handles[0]),
    amountHandle: ethers.hexlify(encrypted.handles[1]),
    inputProof: ethers.hexlify(encrypted.inputProof),
  };
}

async function getOrCreatePermit(signer: ethers.Signer): Promise<CachedPermit> {
  const userAddress = await signer.getAddress();
  const instance = await getFheInstance();
  const contractAddresses = [CHIP_ADDRESS, DERBY_ADDRESS];

  if (
    cachedPermit &&
    cachedPermit.userAddress.toLowerCase() === userAddress.toLowerCase()
  ) {
    return cachedPermit;
  }

  const keypair = instance.generateKeypair();
  const startTimestamp = Math.floor(Date.now() / 1000);
  const durationDays = 7;

  const eip712 = instance.createEIP712(
    keypair.publicKey,
    contractAddresses,
    startTimestamp,
    durationDays
  );

  const signature = await signer.signTypedData(
    eip712.domain,
    {
      UserDecryptRequestVerification:
        eip712.types.UserDecryptRequestVerification,
    },
    eip712.message
  );

  cachedPermit = {
    userAddress,
    publicKey: keypair.publicKey,
    privateKey: keypair.privateKey,
    signature: signature.replace(/^0x/, ""),
    startTimestamp,
    durationDays,
  };

  return cachedPermit;
}

export async function userDecryptHandles(
  signer: ethers.Signer,
  pairs: { handle: string; contractAddress: string }[]
): Promise<Record<string, bigint>> {
  const zeroHandle =
    "0x0000000000000000000000000000000000000000000000000000000000000000";
  const validPairs = pairs.filter((p) => p.handle && p.handle !== zeroHandle);
  if (validPairs.length === 0) return {};

  const instance = await getFheInstance();
  const permit = await getOrCreatePermit(signer);
  const contractAddresses = [CHIP_ADDRESS, DERBY_ADDRESS];

  const rawResult = await instance.userDecrypt(
    validPairs,
    permit.privateKey,
    permit.publicKey,
    permit.signature,
    contractAddresses,
    permit.userAddress,
    permit.startTimestamp,
    permit.durationDays
  );

  const output: Record<string, bigint> = {};
  for (const p of validPairs) {
    const val = rawResult[p.handle] ?? rawResult[p.handle.toLowerCase()];
    if (val !== undefined) {
      output[p.handle] = BigInt(val);
    }
  }
  return output;
}

export async function publicDecryptRaceHandles(handles: string[]): Promise<{
  abiEncodedClearValues: string;
  decryptionProof: string;
}> {
  const instance = await getFheInstance();
  const res = await instance.publicDecrypt(handles);
  return {
    abiEncodedClearValues: ethers.hexlify(res.abiEncodedClearValues),
    decryptionProof: ethers.hexlify(res.decryptionProof),
  };
}