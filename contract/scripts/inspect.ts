import { network } from "hardhat";
import * as fs from "node:fs";

async function main() {
    const txHash = "0x212c92149cd0b386151048bb0b022bb76ec115a77c131215d5d6705aadd3af6e"
    if (!txHash.startsWith("0x")) {
        console.error("Usage: pnpm hardhat run scripts/debug-tx.ts --network kurtosis -- 0x<hash>");
        process.exit(1);
    }

    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();

    const tx = await publicClient.getTransaction({ hash: txHash });
    const receipt = await publicClient.getTransactionReceipt({ hash: txHash });

    console.log("Transaction:");
    console.log(`  from:     ${tx.from}`);
    console.log(`  to:       ${tx.to}`);
    console.log(`  value:    ${tx.value}`);
    console.log(`  gasLimit: ${tx.gas}`);
    console.log(`  data:     ${tx.input}`);
    console.log(`  block:    ${receipt.blockNumber}`);
    console.log(`  status:   ${receipt.status}`);
    console.log(`  gasUsed:  ${receipt.gasUsed}`);
    console.log("");

    // Симулируем call на том же блоке, чтобы получить revert reason
    console.log("Simulating call at the same block to extract revert reason...");
    try {
        await publicClient.call({
            account: tx.from,
            to: tx.to!,
            data: tx.input,
            blockNumber: receipt.blockNumber,
        });
        console.log("❓ Call succeeded during simulation (unusual)");
    } catch (err: any) {
        console.log("Revert reason:", err.shortMessage || err.message);
        if (err.details) console.log("Details:", err.details);
        if (err.cause) console.log("Cause:", err.cause);
    }
}

main().catch(console.error);
