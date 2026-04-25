import { network } from "hardhat";
import { formatEther, parseEther } from "viem";
import * as fs from "node:fs";
import * as path from "node:path";

function getParams(networkName: string) {
    const isKurtosis = networkName === "kurtosis";
    const prefix = isKurtosis ? "KURTOSIS" : "HARDHAT";

    const rewardsDuration = BigInt(process.env[`${prefix}_REWARDS_DURATION`] ?? 604800);
    const lockDuration = BigInt(process.env[`${prefix}_LOCK_DURATION`] ?? 86400);
    const rewardPoolAmount = BigInt(
        process.env[`${prefix}_REWARD_POOL_AMOUNT`] ?? parseEther("300000").toString()
    );

    const initialSupplyStk = BigInt(
        process.env.INITIAL_SUPPLY_STK ?? parseEther("1000000").toString()
    );
    const initialSupplyRwd = BigInt(
        process.env.INITIAL_SUPPLY_RWD ?? parseEther("1000000").toString()
    );
    const testUserAirdrop = BigInt(
        process.env.TEST_USER_AIRDROP ?? parseEther("10000").toString()
    );

    return {
        rewardsDuration,
        lockDuration,
        rewardPoolAmount,
        initialSupplyStk,
        initialSupplyRwd,
        testUserAirdrop,
    };
}

async function main() {
    const networkName = process.argv.includes("--network")
        ? process.argv[process.argv.indexOf("--network") + 1]
        : "hardhat";

    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();
    const [deployer, ...testUsers] = await viem.getWalletClients();

    const params = getParams(networkName);

    console.log("═══════════════════════════════════════");
    console.log("Staking deployment");
    console.log("═══════════════════════════════════════");
    console.log(`Network:      ${networkName}`);
    console.log(`Chain ID:     ${await publicClient.getChainId()}`);
    console.log(`Deployer:     ${deployer.account.address}`);
    console.log(`Balance:      ${formatEther(await publicClient.getBalance({ address: deployer.account.address }))} ETH`);
    console.log("");
    console.log("Parameters:");
    console.log(`  Rewards duration: ${params.rewardsDuration}s`);
    console.log(`  Lock duration:    ${params.lockDuration}s`);
    console.log(`  Reward pool:      ${formatEther(params.rewardPoolAmount)} BLY`);
    console.log(`  STK supply:       ${formatEther(params.initialSupplyStk)} ITMO`);
    console.log(`  RWD supply:       ${formatEther(params.initialSupplyRwd)} BLY`);
    console.log("═══════════════════════════════════════\n");

    // 1. Deploy StakingToken
    console.log("[1/6] Deploying StakingToken (ITMO)...");
    const stakingToken = await viem.deployContract("StakingToken", [params.initialSupplyStk]);
    console.log(`      → ${stakingToken.address}`);

    // 2. Deploy RewardToken
    console.log("[2/6] Deploying RewardToken (BLY)...");
    const rewardToken = await viem.deployContract("RewardToken", [params.initialSupplyRwd]);
    console.log(`      → ${rewardToken.address}`);

    // 3. Deploy Staking
    console.log("[3/6] Deploying Staking...");
    const staking = await viem.deployContract("Staking", [
        stakingToken.address,
        rewardToken.address,
        params.rewardPoolAmount,
        params.rewardsDuration,
        params.lockDuration,
    ]);
    console.log(`      → ${staking.address}`);

    // 4. Fund staking with RWD
    console.log("[4/6] Funding staking with BLY...");
    const fundTx = await rewardToken.write.transfer([staking.address, params.rewardPoolAmount]);
    await publicClient.waitForTransactionReceipt({ hash: fundTx });
    console.log(`      → transferred ${formatEther(params.rewardPoolAmount)} BLY`);

    // 5. Start staking
    console.log("[5/6] Starting staking period...");
    const startTx = await staking.write.start();
    await publicClient.waitForTransactionReceipt({ hash: startTx });
    const periodFinish = await staking.read.periodFinish();
    console.log(`      → period ends at ${new Date(Number(periodFinish) * 1000).toISOString()}`);

    // 6. Airdrop STK to test users
    console.log("[6/6] Airdropping ITMO to test users...");
    const airdropRecipients = testUsers.slice(0, 3);

    if (airdropRecipients.length === 0) {
        console.log("      → no test users available (kurtosis has only 1 signer)");
    } else {
        for (const user of airdropRecipients) {
            const tx = await stakingToken.write.transfer([
                user.account.address,
                params.testUserAirdrop,
            ]);
            await publicClient.waitForTransactionReceipt({ hash: tx });
            console.log(`      → ${user.account.address}: ${formatEther(params.testUserAirdrop)} ITMO`);
        }
    }

    // ═══════════════════════════════════════════════════════
    //                      Verification
    // ═══════════════════════════════════════════════════════

    console.log("\n═══════════════════════════════════════");
    console.log("Verification");
    console.log("═══════════════════════════════════════");

    const checks: [string, boolean][] = [];

    const stakingTokenBalance = await stakingToken.read.balanceOf([staking.address]);
    checks.push(["stakingToken.balanceOf(staking) == 0", stakingTokenBalance === 0n]);

    const rewardTokenBalance = await rewardToken.read.balanceOf([staking.address]);
    checks.push([
        "rewardToken.balanceOf(staking) == rewardAmount",
        rewardTokenBalance === params.rewardPoolAmount,
    ]);

    const rewardRate = await staking.read.rewardRate();
    checks.push(["rewardRate > 0", rewardRate > 0n]);

    const block = await publicClient.getBlock();
    checks.push(["periodFinish > block.timestamp", periodFinish > block.timestamp]);

    const isStarted = await staking.read.isStarted();
    checks.push(["isStarted == true", isStarted]);

    const owner = await staking.read.owner();
    checks.push([
        "owner == deployer",
        owner.toLowerCase() === deployer.account.address.toLowerCase(),
    ]);

    let allPassed = true;
    for (const [name, passed] of checks) {
        console.log(`  ${passed ? "✅" : "❌"} ${name}`);
        if (!passed) allPassed = false;
    }

    if (!allPassed) {
        console.error("\n❌ Verification failed!");
        process.exit(1);
    }

    // ═══════════════════════════════════════════════════════
    //                     Save deployment
    // ═══════════════════════════════════════════════════════

    const chainId = await publicClient.getChainId();
    const deploymentData = {
        network: networkName,
        chainId: Number(chainId),
        stakingToken: stakingToken.address,
        rewardToken: rewardToken.address,
        staking: staking.address,
        parameters: {
            rewardsDuration: params.rewardsDuration.toString(),
            lockDuration: params.lockDuration.toString(),
            rewardPoolAmount: params.rewardPoolAmount.toString(),
            rewardRate: rewardRate.toString(),
            periodFinish: periodFinish.toString(),
        },
        deployer: deployer.account.address,
        deployedAt: new Date().toISOString(),
        blockNumber: Number(block.number),
    };

    const outDir = path.join(process.cwd(), "deployments");
    fs.mkdirSync(outDir, { recursive: true });

    const outFile = path.join(outDir, `${networkName}.json`);
    fs.writeFileSync(outFile, JSON.stringify(deploymentData, null, 2));

    console.log(`\nDeployment saved to ${outFile}`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
