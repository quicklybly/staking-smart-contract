import { network } from "hardhat";
import { formatEther } from "viem";
import * as fs from "node:fs";
import * as path from "node:path";

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatDuration(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}m ${s}s`;
}

function section(title: string) {
    console.log("\n═══════════════════════════════════════");
    console.log(title);
    console.log("═══════════════════════════════════════");
}

async function send(
    publicClient: any,
    label: string,
    txPromise: Promise<`0x${string}`>
): Promise<void> {
    const hash = await txPromise;
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
        throw new Error(
            `Transaction reverted (${label}): ${hash}\n` +
            `  gasUsed=${receipt.gasUsed}, gasLimit likely insufficient`
        );
    }
    await sleep(500);
}

async function main() {
    const networkName = process.argv.includes("--network")
        ? process.argv[process.argv.indexOf("--network") + 1]
        : "hardhat";

    // Load deployment
    const deploymentPath = path.join(process.cwd(), "deployments", `${networkName}.json`);
    if (!fs.existsSync(deploymentPath)) {
        console.error(`❌ Deployment not found: ${deploymentPath}`);
        console.error(`Run: pnpm hardhat run scripts/deploy.ts --network ${networkName}`);
        process.exit(1);
    }
    const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf-8"));

    const { viem } = await network.connect();
    const publicClient = await viem.getPublicClient();
    const [deployer, user1, user2] = await viem.getWalletClients();

    if (!user1 || !user2) {
        console.error("❌ Need at least 2 test users. Check KURTOSIS_USER1_KEY and KURTOSIS_USER2_KEY in .env");
        process.exit(1);
    }

    const stakingToken = await viem.getContractAt("StakingToken", deployment.stakingToken);
    const rewardToken = await viem.getContractAt("RewardToken", deployment.rewardToken);
    const staking = await viem.getContractAt("Staking", deployment.staking);

    const lockDuration = await staking.read.lockDuration();
    const rewardsDuration = await staking.read.rewardsDuration();
    const rewardRate = await staking.read.rewardRate();

    section("Demo scenario: ITMO staking → BLY rewards");
    console.log(`Network:          ${networkName}`);
    console.log(`Staking contract: ${deployment.staking}`);
    console.log(`Lock duration:    ${formatDuration(Number(lockDuration))}`);
    console.log(`Rewards duration: ${formatDuration(Number(rewardsDuration))}`);
    console.log(`Reward rate:      ${formatEther(rewardRate)} BLY/second`);
    console.log(`Deployer:         ${deployer.account.address}`);
    console.log(`User1:            ${user1.account.address}`);
    console.log(`User2:            ${user2.account.address}`);

    async function printBalances(label: string) {
        section(`Balances: ${label}`);
        const users = [
            ["User1", user1.account.address],
            ["User2", user2.account.address],
        ] as const;

        for (const [name, addr] of users) {
            const itmo = await stakingToken.read.balanceOf([addr]);
            const bly = await rewardToken.read.balanceOf([addr]);
            const staked = await staking.read.balances([addr]);
            const earned = await staking.read.earned([addr]);
            const unlockIn = await staking.read.timeUntilUnlock([addr]);

            console.log(`${name}:`);
            console.log(`  ITMO wallet:   ${formatEther(itmo)}`);
            console.log(`  BLY wallet:    ${formatEther(bly)}`);
            console.log(`  Staked:        ${formatEther(staked)}`);
            console.log(`  Earned:        ${formatEther(earned)}`);
            console.log(`  Unlock in:     ${formatDuration(Number(unlockIn))}`);
        }
    }

    // Check users have ITMO
    const user1Balance = await stakingToken.read.balanceOf([user1.account.address]);
    const user2Balance = await stakingToken.read.balanceOf([user2.account.address]);
    if (user1Balance === 0n || user2Balance === 0n) {
        console.error("\n❌ Users don't have ITMO tokens. Re-run deploy script to airdrop.");
        process.exit(1);
    }

    await printBalances("initial");

    // ─── Step 1: Both users stake ───
    section("Step 1: User1 stakes 1000 ITMO, User2 stakes 3000 ITMO");

    const stake1 = 1000n * 10n ** 18n;
    const stake2 = 3000n * 10n ** 18n;

    const tokenAsUser1 = await viem.getContractAt(
        "StakingToken",
        stakingToken.address,
        { client: { wallet: user1 } }
    );
    const tokenAsUser2 = await viem.getContractAt(
        "StakingToken",
        stakingToken.address,
        { client: { wallet: user2 } }
    );
    const stakingAsUser1 = await viem.getContractAt(
        "Staking",
        staking.address,
        { client: { wallet: user1 } }
    );
    const stakingAsUser2 = await viem.getContractAt(
        "Staking",
        staking.address,
        { client: { wallet: user2 } }
    );

    console.log("User1 approving and staking...");
    await send(
        publicClient,
        "user1 approve",
        tokenAsUser1.write.approve([staking.address, stake1], { gas: 100_000n })
    );
    await send(
        publicClient,
        "user1 stake",
        stakingAsUser1.write.stake([stake1], { gas: 300_000n })
    );

    console.log("User2 approving and staking...");
    await send(
        publicClient,
        "user2 approve",
        tokenAsUser2.write.approve([staking.address, stake2], { gas: 100_000n })
    );
    await send(
        publicClient,
        "user2 stake",
        stakingAsUser2.write.stake([stake2], { gas: 300_000n })
    );

    await printBalances("after stake");

    // ─── Step 2: Try to claim during lock ───
    section("Step 2: User1 tries claimReward during lock (must fail)");

    try {
        await send(
            publicClient,
            "user1 early claim",
            stakingAsUser1.write.claimReward({ gas: 300_000n })
        );
        console.log("❌ Unexpected success!");
    } catch (error: any) {
        const msg = error.shortMessage || error.message || String(error);
        console.log(`✅ Reverted as expected: ${msg.split("\n")[0]}`);
    }

    // ─── Step 3: Wait for lock to expire for BOTH users ───
    // User2 стейкал последним — ждём его unlock
    const user2Unlock = await staking.read.unlockTime([user2.account.address]);
    const block = await publicClient.getBlock();
    const waitSec = Math.max(
        Number(user2Unlock - block.timestamp) + 5,
        Number(lockDuration) + 5
    );

    section(`Step 3: Waiting ${formatDuration(waitSec)} for lock to expire...`);

    const startTime = Date.now();
    const endTime = startTime + waitSec * 1000;
    while (Date.now() < endTime) {
        const remaining = Math.ceil((endTime - Date.now()) / 1000);
        process.stdout.write(`\r  remaining: ${formatDuration(remaining)}    `);
        await sleep(1000);
    }
    console.log("\n  ✅ Lock expired");

    await printBalances("after lock expires");

    // ─── Step 4: User2 emergency withdraw ───
    section("Step 4: User2 does emergencyWithdraw (forfeits rewards)");

    const u2RwdBefore = await rewardToken.read.balanceOf([user2.account.address]);
    const u2ItmoBefore = await stakingToken.read.balanceOf([user2.account.address]);
    const u2Staked = await staking.read.balances([user2.account.address]);
    const u2EarnedBefore = await staking.read.earned([user2.account.address]);

    console.log(`  Before: staked=${formatEther(u2Staked)}, earned=${formatEther(u2EarnedBefore)}`);

    await send(
        publicClient,
        "user2 emergencyWithdraw",
        stakingAsUser2.write.emergencyWithdraw({ gas: 200_000n })
    );

    const u2RwdAfter = await rewardToken.read.balanceOf([user2.account.address]);
    const u2ItmoAfter = await stakingToken.read.balanceOf([user2.account.address]);

    console.log(`  ITMO returned:  ${formatEther(u2ItmoAfter - u2ItmoBefore)}`);
    console.log(`  BLY received:   ${formatEther(u2RwdAfter - u2RwdBefore)} (should be 0)`);

    // ─── Step 5: User1 claims rewards ───
    section("Step 5: User1 calls claimReward");

    const u1RwdBefore = await rewardToken.read.balanceOf([user1.account.address]);
    const u1EarnedBefore = await staking.read.earned([user1.account.address]);
    console.log(`  Earned before claim: ${formatEther(u1EarnedBefore)} BLY`);

    await send(
        publicClient,
        "user1 claimReward",
        stakingAsUser1.write.claimReward({ gas: 300_000n })
    );

    const u1RwdAfter = await rewardToken.read.balanceOf([user1.account.address]);
    console.log(`  BLY received:        ${formatEther(u1RwdAfter - u1RwdBefore)}`);

    // ─── Step 6: User1 withdraws stake ───
    section("Step 6: User1 withdraws stake");

    const u1ItmoBefore = await stakingToken.read.balanceOf([user1.account.address]);
    const u1Staked = await staking.read.balances([user1.account.address]);

    console.log(`  Withdrawing ${formatEther(u1Staked)} ITMO...`);

    await send(
        publicClient,
        "user1 withdraw",
        stakingAsUser1.write.withdraw([u1Staked], { gas: 300_000n })
    );

    const u1ItmoAfter = await stakingToken.read.balanceOf([user1.account.address]);
    console.log(`  ITMO returned: ${formatEther(u1ItmoAfter - u1ItmoBefore)}`);

    await printBalances("final");

    section("Summary");

    const contractItmo = await stakingToken.read.balanceOf([staking.address]);
    const contractBly = await rewardToken.read.balanceOf([staking.address]);
    const totalStaked = await staking.read.totalStaked();

    console.log(`Staking contract:`);
    console.log(`  ITMO:        ${formatEther(contractItmo)} (should be ~0)`);
    console.log(`  BLY:         ${formatEther(contractBly)}`);
    console.log(`  totalStaked: ${formatEther(totalStaked)}`);

    const u1Bly = await rewardToken.read.balanceOf([user1.account.address]);
    const u2Bly = await rewardToken.read.balanceOf([user2.account.address]);
    console.log(`\nFinal rewards received:`);
    console.log(`  User1 (claimed honestly):   ${formatEther(u1Bly)} BLY`);
    console.log(`  User2 (emergency withdraw): ${formatEther(u2Bly)} BLY`);

    console.log("\n✅ Demo complete");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
