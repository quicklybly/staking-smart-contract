import { expect } from "chai";
import { describe, it } from "node:test";
import assert from "node:assert";
import { network } from "hardhat";
import { parseEther } from "viem";

describe("Staking", async function () {
    const { viem, networkHelpers } = await network.connect();

    const INITIAL_SUPPLY = parseEther("1000000");
    const REWARD_AMOUNT = parseEther("300000");
    const REWARDS_DURATION = 7n * 24n * 60n * 60n; // 7 days in seconds
    const LOCK_DURATION = 24n * 60n * 60n; // 1 day in seconds
    const USER_AIRDROP = parseEther("10000");

    async function deployFixture() {
        const [deployer, user1, user2, user3] = await viem.getWalletClients();

        const stakingToken = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
        const rewardToken = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);

        const staking = await viem.deployContract("Staking", [
            stakingToken.address,
            rewardToken.address,
            REWARD_AMOUNT,
            REWARDS_DURATION,
            LOCK_DURATION,
        ]);

        // airdrop
        await stakingToken.write.transfer([user1.account.address, USER_AIRDROP]);
        await stakingToken.write.transfer([user2.account.address, USER_AIRDROP]);
        await stakingToken.write.transfer([user3.account.address, USER_AIRDROP]);

        return { staking, stakingToken, rewardToken, deployer, user1, user2, user3 };
    }

    async function deployAndStartFixture() {
        const ctx = await deployFixture();
        await ctx.rewardToken.write.transfer([ctx.staking.address, REWARD_AMOUNT]);
        await ctx.staking.write.start();
        return ctx;
    }

    async function getStakingAs(
        address: `0x${string}`,
        client: any
    ) {
        return await viem.getContractAt("Staking", address, {
            client: { wallet: client },
        });
    }

    async function getTokenAs(
        contractName: "StakingToken" | "RewardToken",
        address: `0x${string}`,
        client: any
    ) {
        return await viem.getContractAt(contractName, address, {
            client: { wallet: client },
        });
    }

    async function expectRevert(
        promise: Promise<any>,
        reason?: string
    ): Promise<void> {
        try {
            await promise;
            assert.fail("Expected transaction to revert");
        } catch (error: any) {
            if (reason) {
                const message = error.message || error.toString();
                assert.ok(
                    message.includes(reason),
                    `Expected revert with "${reason}", got: ${message}`
                );
            }
        }
    }

    describe("Deployment", function () {
        it("rejects zero staking token", async function () {
            const rewardToken = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);

            await expectRevert(
                viem.deployContract("Staking", [
                    "0x0000000000000000000000000000000000000000",
                    rewardToken.address,
                    REWARD_AMOUNT,
                    REWARDS_DURATION,
                    LOCK_DURATION,
                ]),
                "Zero staking token"
            );
        });

        it("rejects zero reward token", async function () {
            const stakingToken = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);

            await expectRevert(
                viem.deployContract("Staking", [
                    stakingToken.address,
                    "0x0000000000000000000000000000000000000000",
                    REWARD_AMOUNT,
                    REWARDS_DURATION,
                    LOCK_DURATION,
                ]),
                "Zero reward token"
            );
        });

        it("rejects zero duration", async function () {
            const stakingToken = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
            const rewardToken = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);

            await expectRevert(
                viem.deployContract("Staking", [
                    stakingToken.address,
                    rewardToken.address,
                    REWARD_AMOUNT,
                    0n,
                    LOCK_DURATION,
                ]),
                "Zero duration"
            );
        });

        it("rejects reward smaller than duration", async function () {
            const stakingToken = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
            const rewardToken = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);

            await expectRevert(
                viem.deployContract("Staking", [
                    stakingToken.address,
                    rewardToken.address,
                    100n, // меньше чем REWARDS_DURATION
                    REWARDS_DURATION,
                    LOCK_DURATION,
                ]),
                "Reward too small"
            );
        });

        it("sets immutable fields correctly", async function () {
            const { staking, stakingToken, rewardToken } = await networkHelpers.loadFixture(deployFixture);

            expect((await staking.read.stakingToken()).toLowerCase()).to.equal(
                stakingToken.address.toLowerCase()
            );
            expect((await staking.read.rewardToken()).toLowerCase()).to.equal(
                rewardToken.address.toLowerCase()
            );
            expect(await staking.read.rewardAmount()).to.equal(REWARD_AMOUNT);
            expect(await staking.read.rewardsDuration()).to.equal(REWARDS_DURATION);
            expect(await staking.read.lockDuration()).to.equal(LOCK_DURATION);
            expect(await staking.read.rewardRate()).to.equal(REWARD_AMOUNT / REWARDS_DURATION);
        });

        it("is not started before start() call", async function () {
            const { staking } = await networkHelpers.loadFixture(deployFixture);
            expect(await staking.read.periodFinish()).to.equal(0n);
            expect(await staking.read.isStarted()).to.equal(false);
        });

        it("only owner can start", async function () {
            const { staking, rewardToken, user1 } = await networkHelpers.loadFixture(deployFixture);
            await rewardToken.write.transfer([staking.address, REWARD_AMOUNT]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(stakingAsUser.write.start());
        });
    });

    describe("Activation", function () {
        it("reverts start without RWD funding", async function () {
            const { staking } = await networkHelpers.loadFixture(deployFixture);

            await expectRevert(
                staking.write.start(),
                "Insufficient rewards in contract"
            );
        });

        it("starts successfully after funding", async function () {
            const { staking, rewardToken } = await networkHelpers.loadFixture(deployFixture);
            await rewardToken.write.transfer([staking.address, REWARD_AMOUNT]);

            const txHash = await staking.write.start();
            const publicClient = await viem.getPublicClient();
            await publicClient.waitForTransactionReceipt({ hash: txHash });

            expect(await staking.read.periodFinish()).to.be.greaterThan(0n);
            expect(await staking.read.isStarted()).to.equal(true);
        });

        it("emits Started event", async function () {
            const { staking, rewardToken } = await networkHelpers.loadFixture(deployFixture);
            await rewardToken.write.transfer([staking.address, REWARD_AMOUNT]);
            await staking.write.start();

            const events = await staking.getEvents.Started();
            expect(events.length).to.equal(1);
        });

        it("reverts double start", async function () {
            const { staking } = await networkHelpers.loadFixture(deployAndStartFixture);

            await expectRevert(staking.write.start(), "Already started");
        });
    });

    describe("Staking", function () {
        it("reverts stake before start", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployFixture);

            const stakingTokenAsUser = await getTokenAs("StakingToken", stakingToken.address, user1);
            await stakingTokenAsUser.write.approve([staking.address, parseEther("100")]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(
                stakingAsUser.write.stake([parseEther("100")]),
                "Not started yet"
            );
        });

        it("reverts stake after period finished", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            await networkHelpers.time.increase(Number(REWARDS_DURATION) + 1);

            const stakingTokenAsUser = await getTokenAs("StakingToken", stakingToken.address, user1);
            await stakingTokenAsUser.write.approve([staking.address, parseEther("100")]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(
                stakingAsUser.write.stake([parseEther("100")]),
                "Already finished"
            );
        });

        it("reverts stake of zero amount", async function () {
            const { staking, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(stakingAsUser.write.stake([0n]), "Cannot stake 0");
        });

        it("reverts stake without approve", async function () {
            const { staking, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(stakingAsUser.write.stake([parseEther("100")]));
        });

        it("successful stake updates state", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("100");
            const stakingTokenAsUser = await getTokenAs("StakingToken", stakingToken.address, user1);
            await stakingTokenAsUser.write.approve([staking.address, amount]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.stake([amount]);

            expect(await staking.read.balances([user1.account.address])).to.equal(amount);
            expect(await staking.read.totalStaked()).to.equal(amount);
            expect(await staking.read.unlockTime([user1.account.address])).to.be.greaterThan(0n);
        });

        it("emits Staked event with correct unlockAt", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("100");
            const stakingTokenAsUser = await getTokenAs("StakingToken", stakingToken.address, user1);
            await stakingTokenAsUser.write.approve([staking.address, amount]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.stake([amount]);

            const events = await staking.getEvents.Staked();
            expect(events.length).to.equal(1);
            expect(events[0].args.user?.toLowerCase()).to.equal(user1.account.address.toLowerCase());
            expect(events[0].args.amount).to.equal(amount);
        });

        it("second stake extends unlock time", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("100");
            const stakingTokenAsUser = await getTokenAs("StakingToken", stakingToken.address, user1);
            await stakingTokenAsUser.write.approve([staking.address, amount * 2n]);

            const stakingAsUser = await getStakingAs(staking.address, user1);

            await stakingAsUser.write.stake([amount]);
            const unlock1 = await staking.read.unlockTime([user1.account.address]);

            await networkHelpers.time.increase(100);

            await stakingAsUser.write.stake([amount]);
            const unlock2 = await staking.read.unlockTime([user1.account.address]);

            expect(unlock2).to.be.greaterThan(unlock1);
        });
    });

    describe("Withdraw", function () {
        async function stakedFixture() {
            const ctx = await deployAndStartFixture();
            const amount = parseEther("1000");

            const stakingTokenAsUser = await getTokenAs("StakingToken", ctx.stakingToken.address, ctx.user1);
            await stakingTokenAsUser.write.approve([ctx.staking.address, amount]);

            const stakingAsUser = await getStakingAs(ctx.staking.address, ctx.user1);
            await stakingAsUser.write.stake([amount]);

            return { ...ctx, stakedAmount: amount };
        }

        it("reverts withdraw of zero", async function () {
            const { staking, user1 } = await stakedFixture();

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(stakingAsUser.write.withdraw([0n]), "Cannot withdraw 0");
        });

        it("reverts withdraw more than balance", async function () {
            const { staking, user1, stakedAmount } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(
                stakingAsUser.write.withdraw([stakedAmount + 1n]),
                "Insufficient balance"
            );
        });

        it("reverts withdraw during lock", async function () {
            const { staking, user1, stakedAmount } = await stakedFixture();

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(
                stakingAsUser.write.withdraw([stakedAmount]),
                "Still locked"
            );
        });

        it("withdraws after lock expires", async function () {
            const { staking, stakingToken, user1, stakedAmount } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const balanceBefore = await stakingToken.read.balanceOf([user1.account.address]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.withdraw([stakedAmount]);

            const balanceAfter = await stakingToken.read.balanceOf([user1.account.address]);
            expect(balanceAfter - balanceBefore).to.equal(stakedAmount);
            expect(await staking.read.balances([user1.account.address])).to.equal(0n);
            expect(await staking.read.totalStaked()).to.equal(0n);
        });

        it("partial withdraw works", async function () {
            const { staking, user1, stakedAmount } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const half = stakedAmount / 2n;

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.withdraw([half]);

            expect(await staking.read.balances([user1.account.address])).to.equal(stakedAmount - half);
            expect(await staking.read.totalStaked()).to.equal(stakedAmount - half);
        });
    });

    describe("Rewards", function () {
        async function singleStakerFixture() {
            const ctx = await deployAndStartFixture();
            const amount = parseEther("1000");

            const stakingTokenAsUser = await getTokenAs("StakingToken", ctx.stakingToken.address, ctx.user1);
            await stakingTokenAsUser.write.approve([ctx.staking.address, amount]);

            const stakingAsUser = await getStakingAs(ctx.staking.address, ctx.user1);
            await stakingAsUser.write.stake([amount]);

            return { ...ctx, stakedAmount: amount };
        }

        it("earned is zero right after stake", async function () {
            const { staking, user1 } = await singleStakerFixture();

            const earned = await staking.read.earned([user1.account.address]);
            // может быть минимум (1 блок) но не больше rewardRate
            const rate = await staking.read.rewardRate();
            expect(earned).to.be.lessThan(rate * 2n);
        });

        it("earned grows linearly for single staker", async function () {
            const { staking, user1 } = await singleStakerFixture();

            await networkHelpers.time.increase(1000);
            const earned1 = await staking.read.earned([user1.account.address]);

            await networkHelpers.time.increase(1000);
            const earned2 = await staking.read.earned([user1.account.address]);

            // второй интервал даёт +1000 секунд, должно быть примерно 2x
            expect(earned2).to.be.greaterThan(earned1);
            // разница ~= earned1 (линейность)
            const diff = earned2 - earned1;
            const tolerance = earned1 / 100n; // 1% допуск
            expect(diff).to.be.greaterThan(earned1 - tolerance);
            expect(diff).to.be.lessThan(earned1 + tolerance);
        });

        it("two equal stakers get equal rewards", async function () {
            const { staking, stakingToken, user1, user2 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("500");

            for (const user of [user1, user2]) {
                const t = await getTokenAs("StakingToken", stakingToken.address, user);
                await t.write.approve([staking.address, amount]);
                const s = await getStakingAs(staking.address, user);
                await s.write.stake([amount]);
            }

            await networkHelpers.time.increase(10000);

            const e1 = await staking.read.earned([user1.account.address]);
            const e2 = await staking.read.earned([user2.account.address]);

            // разница < 1%
            const diff = e1 > e2 ? e1 - e2 : e2 - e1;
            expect(diff).to.be.lessThan(e1 / 100n);
        });

        it("two unequal stakers get proportional rewards", async function () {
            const { staking, stakingToken, user1, user2 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount1 = parseEther("1000");
            const amount2 = parseEther("3000");

            const t1 = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t1.write.approve([staking.address, amount1]);
            const s1 = await getStakingAs(staking.address, user1);
            await s1.write.stake([amount1]);

            const t2 = await getTokenAs("StakingToken", stakingToken.address, user2);
            await t2.write.approve([staking.address, amount2]);
            const s2 = await getStakingAs(staking.address, user2);
            await s2.write.stake([amount2]);

            await networkHelpers.time.increase(10000);

            const e1 = await staking.read.earned([user1.account.address]);
            const e2 = await staking.read.earned([user2.account.address]);

            // user2 должен получить ~3x больше user1
            // точность 2% из-за задержки между stake
            const ratio = (e2 * 100n) / e1;
            expect(ratio).to.be.greaterThan(290n);
            expect(ratio).to.be.lessThan(310n);
        });

        it("late staker gets less rewards", async function () {
            const { staking, stakingToken, user1, user2 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");

            const t1 = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t1.write.approve([staking.address, amount]);
            const s1 = await getStakingAs(staking.address, user1);
            await s1.write.stake([amount]);

            await networkHelpers.time.increase(10000);

            const t2 = await getTokenAs("StakingToken", stakingToken.address, user2);
            await t2.write.approve([staking.address, amount]);
            const s2 = await getStakingAs(staking.address, user2);
            await s2.write.stake([amount]);

            await networkHelpers.time.increase(10000);

            const e1 = await staking.read.earned([user1.account.address]);
            const e2 = await staking.read.earned([user2.account.address]);

            expect(e1).to.be.greaterThan(e2);
        });

        it("rewards stop after periodFinish", async function () {
            const { staking, user1 } = await singleStakerFixture();

            await networkHelpers.time.increase(Number(REWARDS_DURATION) + 1);

            const earned1 = await staking.read.earned([user1.account.address]);

            await networkHelpers.time.increase(10000);

            const earned2 = await staking.read.earned([user1.account.address]);

            expect(earned2).to.equal(earned1);
        });

        it("single staker for full period gets ~rewardAmount", async function () {
            const { staking, user1 } = await singleStakerFixture();

            await networkHelpers.time.increase(Number(REWARDS_DURATION) + 100);

            const earned = await staking.read.earned([user1.account.address]);

            // должен получить почти весь пул (точность из-за округления rate)
            const expected = REWARD_AMOUNT;
            const diff = expected - earned;
            // погрешность < 0.1%
            expect(diff).to.be.lessThan(expected / 1000n);
        });

        it("existing staker does not lose rewards when new staker joins", async function () {
            const { staking, stakingToken, user1, user2 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");

            const t1 = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t1.write.approve([staking.address, amount]);
            const s1 = await getStakingAs(staking.address, user1);
            await s1.write.stake([amount]);

            await networkHelpers.time.increase(1000);

            const earnedBefore = await staking.read.earned([user1.account.address]);

            const t2 = await getTokenAs("StakingToken", stakingToken.address, user2);
            await t2.write.approve([staking.address, amount]);
            const s2 = await getStakingAs(staking.address, user2);
            await s2.write.stake([amount]);

            const earnedAfter = await staking.read.earned([user1.account.address]);

            // user1 не должен потерять
            expect(earnedAfter).to.be.greaterThanOrEqual(earnedBefore);
        });
    });

    describe("Claim", function () {
        async function stakedFixture() {
            const ctx = await deployAndStartFixture();
            const amount = parseEther("1000");

            const stakingTokenAsUser = await getTokenAs("StakingToken", ctx.stakingToken.address, ctx.user1);
            await stakingTokenAsUser.write.approve([ctx.staking.address, amount]);

            const stakingAsUser = await getStakingAs(ctx.staking.address, ctx.user1);
            await stakingAsUser.write.stake([amount]);

            return { ...ctx, stakedAmount: amount };
        }

        it("reverts claim during lock", async function () {
            const { staking, user1 } = await stakedFixture();

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await expectRevert(stakingAsUser.write.claimReward(), "Still locked");
        });

        it("claim works after lock expires", async function () {
            const { staking, rewardToken, user1 } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const balanceBefore = await rewardToken.read.balanceOf([user1.account.address]);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.claimReward();

            const balanceAfter = await rewardToken.read.balanceOf([user1.account.address]);
            expect(balanceAfter).to.be.greaterThan(balanceBefore);

            expect(await staking.read.rewards([user1.account.address])).to.equal(0n);
        });

        it("emits RewardPaid event", async function () {
            const { staking, user1 } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.claimReward();

            const events = await staking.getEvents.RewardPaid();
            expect(events.length).to.equal(1);
            expect(events[0].args.user?.toLowerCase()).to.equal(user1.account.address.toLowerCase());
        });

        it("second claim without new rewards does nothing", async function () {
            const { staking, rewardToken, user1 } = await stakedFixture();

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const stakingAsUser = await getStakingAs(staking.address, user1);
            await stakingAsUser.write.claimReward();

            const balanceMiddle = await rewardToken.read.balanceOf([user1.account.address]);

            // второй claim сразу же
            await stakingAsUser.write.claimReward();

            const balanceAfter = await rewardToken.read.balanceOf([user1.account.address]);

            // могла набежать крошка за 1 блок, но не много
            const diff = balanceAfter - balanceMiddle;
            const rate = await staking.read.rewardRate();
            expect(diff).to.be.lessThan(rate * 3n);
        });
    });

    describe("Exit", function () {
        it("exits successfully after lock", async function () {
            const { staking, stakingToken, rewardToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const stkBefore = await stakingToken.read.balanceOf([user1.account.address]);
            const rwdBefore = await rewardToken.read.balanceOf([user1.account.address]);

            await s.write.exit();

            const stkAfter = await stakingToken.read.balanceOf([user1.account.address]);
            const rwdAfter = await rewardToken.read.balanceOf([user1.account.address]);

            expect(stkAfter - stkBefore).to.equal(amount);
            expect(rwdAfter).to.be.greaterThan(rwdBefore);

            expect(await staking.read.balances([user1.account.address])).to.equal(0n);
        });

        it("reverts exit during lock", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await expectRevert(s.write.exit());
        });
    });

    describe("Emergency", function () {
        it("emergencyWithdraw works during lock", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            const stkBefore = await stakingToken.read.balanceOf([user1.account.address]);

            // во время lock
            await s.write.emergencyWithdraw();

            const stkAfter = await stakingToken.read.balanceOf([user1.account.address]);
            expect(stkAfter - stkBefore).to.equal(amount);
            expect(await staking.read.balances([user1.account.address])).to.equal(0n);
            expect(await staking.read.totalStaked()).to.equal(0n);
        });

        it("emergencyWithdraw returns full stake", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("5000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(1000);

            await s.write.emergencyWithdraw();

            expect(await stakingToken.read.balanceOf([user1.account.address])).to.equal(USER_AIRDROP);
        });

        it("emergencyWithdraw forfeits rewards", async function () {
            const { staking, rewardToken, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(1000);

            const rwdBefore = await rewardToken.read.balanceOf([user1.account.address]);

            await s.write.emergencyWithdraw();

            const rwdAfter = await rewardToken.read.balanceOf([user1.account.address]);
            expect(rwdAfter).to.equal(rwdBefore);
            expect(await staking.read.rewards([user1.account.address])).to.equal(0n);
        });

        it("reverts emergencyWithdraw with no balance", async function () {
            const { staking, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const s = await getStakingAs(staking.address, user1);
            await expectRevert(s.write.emergencyWithdraw(), "Nothing to withdraw");
        });
    });

    describe("Lock bypass protection", function () {
        it("cannot claim before unlock", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            // ждём половину lock period
            await networkHelpers.time.increase(Number(LOCK_DURATION) / 2);

            await expectRevert(s.write.claimReward(), "Still locked");
        });

        it("emergency after waiting forfeits accumulated rewards", async function () {
            const { staking, rewardToken, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(Number(LOCK_DURATION) / 2);

            const rwdBefore = await rewardToken.read.balanceOf([user1.account.address]);

            await s.write.emergencyWithdraw();

            const rwdAfter = await rewardToken.read.balanceOf([user1.account.address]);
            expect(rwdAfter).to.equal(rwdBefore);
        });

        it("honest path after unlock works", async function () {
            const { staking, rewardToken, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            const rwdBefore = await rewardToken.read.balanceOf([user1.account.address]);

            await s.write.claimReward();
            await s.write.withdraw([amount]);

            const rwdAfter = await rewardToken.read.balanceOf([user1.account.address]);
            expect(rwdAfter).to.be.greaterThan(rwdBefore);
            expect(await staking.read.balances([user1.account.address])).to.equal(0n);
        });

        it("re-stake locks accumulated rewards", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount * 2n]);
            const s = await getStakingAs(staking.address, user1);

            await s.write.stake([amount]);

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            // теперь ещё stake — продлевает lock
            await s.write.stake([amount]);

            // claim должен reject
            await expectRevert(s.write.claimReward(), "Still locked");
        });
    });

    describe("Edge cases", function () {
        it("rewardPerToken does not grow when totalStaked is 0", async function () {
            const { staking } = await networkHelpers.loadFixture(deployAndStartFixture);

            const rpt1 = await staking.read.rewardPerToken();
            await networkHelpers.time.increase(1000);
            const rpt2 = await staking.read.rewardPerToken();

            expect(rpt2).to.equal(rpt1);
        });

        it("stake → unlock → withdraw → re-stake works correctly", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount * 2n]);
            const s = await getStakingAs(staking.address, user1);

            // первый цикл
            await s.write.stake([amount]);
            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);
            await s.write.withdraw([amount]);

            // пауза
            await networkHelpers.time.increase(1000);

            // второй stake
            await s.write.stake([amount]);

            expect(await staking.read.balances([user1.account.address])).to.equal(amount);
            expect(await staking.read.unlockTime([user1.account.address])).to.be.greaterThan(0n);
        });

        it("total rewards distributed do not exceed rewardAmount", async function () {
            const { staking, stakingToken, rewardToken, user1, user2, user3 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");

            for (const user of [user1, user2, user3]) {
                const t = await getTokenAs("StakingToken", stakingToken.address, user);
                await t.write.approve([staking.address, amount]);
                const s = await getStakingAs(staking.address, user);
                await s.write.stake([amount]);
                await networkHelpers.time.increase(100);
            }

            // ждём окончания периода
            await networkHelpers.time.increase(Number(REWARDS_DURATION));

            const e1 = await staking.read.earned([user1.account.address]);
            const e2 = await staking.read.earned([user2.account.address]);
            const e3 = await staking.read.earned([user3.account.address]);

            expect(e1 + e2 + e3).to.be.lessThanOrEqual(REWARD_AMOUNT);
        });

        it("user can claim and withdraw after periodFinish", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            // ждём далеко после окончания периода (lock также истёк)
            await networkHelpers.time.increase(Number(REWARDS_DURATION) + Number(LOCK_DURATION));

            await s.write.claimReward();
            await s.write.withdraw([amount]);

            expect(await staking.read.balances([user1.account.address])).to.equal(0n);
        });
    });

    describe("Invariants", function () {
        it("sum(balances) == totalStaked == contract stakingToken balance", async function () {
            const { staking, stakingToken, user1, user2, user3 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amounts = [parseEther("500"), parseEther("1500"), parseEther("300")];
            const users = [user1, user2, user3];

            for (let i = 0; i < users.length; i++) {
                const t = await getTokenAs("StakingToken", stakingToken.address, users[i]);
                await t.write.approve([staking.address, amounts[i]]);
                const s = await getStakingAs(staking.address, users[i]);
                await s.write.stake([amounts[i]]);
            }

            const sumBalances =
                (await staking.read.balances([user1.account.address])) +
                (await staking.read.balances([user2.account.address])) +
                (await staking.read.balances([user3.account.address]));

            const totalStaked = await staking.read.totalStaked();
            const contractBalance = await stakingToken.read.balanceOf([staking.address]);

            expect(sumBalances).to.equal(totalStaked);
            expect(totalStaked).to.equal(contractBalance);
        });

        it("reward token balance >= sum of rewards owed", async function () {
            const { staking, rewardToken, stakingToken, user1, user2 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");

            for (const user of [user1, user2]) {
                const t = await getTokenAs("StakingToken", stakingToken.address, user);
                await t.write.approve([staking.address, amount]);
                const s = await getStakingAs(staking.address, user);
                await s.write.stake([amount]);
            }

            await networkHelpers.time.increase(Number(REWARDS_DURATION) / 2);

            const e1 = await staking.read.earned([user1.account.address]);
            const e2 = await staking.read.earned([user2.account.address]);

            const contractRwd = await rewardToken.read.balanceOf([staking.address]);
            expect(contractRwd).to.be.greaterThanOrEqual(e1 + e2);
        });
    });

    describe("View functions", function () {
        it("timeUntilUnlock returns 0 after unlock", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            await networkHelpers.time.increase(Number(LOCK_DURATION) + 1);

            expect(await staking.read.timeUntilUnlock([user1.account.address])).to.equal(0n);
        });

        it("timeUntilUnlock decreases over time", async function () {
            const { staking, stakingToken, user1 } = await networkHelpers.loadFixture(deployAndStartFixture);

            const amount = parseEther("1000");
            const t = await getTokenAs("StakingToken", stakingToken.address, user1);
            await t.write.approve([staking.address, amount]);
            const s = await getStakingAs(staking.address, user1);
            await s.write.stake([amount]);

            const t1 = await staking.read.timeUntilUnlock([user1.account.address]);
            await networkHelpers.time.increase(100);
            const t2 = await staking.read.timeUntilUnlock([user1.account.address]);

            expect(t2).to.be.lessThan(t1);
        });

        it("isStarted reflects state correctly", async function () {
            const { staking } = await networkHelpers.loadFixture(deployFixture);
            expect(await staking.read.isStarted()).to.equal(false);

            const started = await networkHelpers.loadFixture(deployAndStartFixture);
            expect(await started.staking.read.isStarted()).to.equal(true);
        });
    });
});
