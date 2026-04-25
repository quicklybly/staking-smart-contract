import { expect } from "chai";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { parseEther } from "viem";

describe("StakingToken", async function () {
    const { viem } = await network.connect();

    const INITIAL_SUPPLY = parseEther("1000000");

    it("has correct name", async function () {
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
        expect(await token.read.name()).to.equal("ITMO Token");
    });

    it("has correct symbol", async function () {
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
        expect(await token.read.symbol()).to.equal("ITMO");
    });

    it("has 18 decimals", async function () {
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);
        expect(await token.read.decimals()).to.equal(18);
    });

    it("mints initial supply to deployer", async function () {
        const [deployer] = await viem.getWalletClients();
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);

        const balance = await token.read.balanceOf([deployer.account.address]);
        expect(balance).to.equal(INITIAL_SUPPLY);

        const totalSupply = await token.read.totalSupply();
        expect(totalSupply).to.equal(INITIAL_SUPPLY);
    });

    it("transfers tokens correctly", async function () {
        const [deployer, user] = await viem.getWalletClients();
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);

        const amount = parseEther("100");
        await token.write.transfer([user.account.address, amount]);

        expect(await token.read.balanceOf([user.account.address])).to.equal(amount);
        expect(await token.read.balanceOf([deployer.account.address])).to.equal(
            INITIAL_SUPPLY - amount
        );
    });

    it("supports approve and transferFrom", async function () {
        const [deployer, spender, recipient] = await viem.getWalletClients();
        const token = await viem.deployContract("StakingToken", [INITIAL_SUPPLY]);

        const amount = parseEther("100");

        await token.write.approve([spender.account.address, amount]);
        expect(
            await token.read.allowance([deployer.account.address, spender.account.address])
        ).to.equal(amount);

        const tokenAsSpender = await viem.getContractAt(
            "StakingToken",
            token.address,
            { client: { wallet: spender } }
        );

        await tokenAsSpender.write.transferFrom([
            deployer.account.address,
            recipient.account.address,
            amount,
        ]);

        expect(await token.read.balanceOf([recipient.account.address])).to.equal(amount);
    });
});
