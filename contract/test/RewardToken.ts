import { expect } from "chai";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { parseEther } from "viem";

describe("RewardToken", async function () {
    const { viem } = await network.connect();

    const INITIAL_SUPPLY = parseEther("1000000");

    it("has correct name", async function () {
        const token = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);
        expect(await token.read.name()).to.equal("quicklybly token");
    });

    it("has correct symbol", async function () {
        const token = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);
        expect(await token.read.symbol()).to.equal("BLY");
    });

    it("has 18 decimals", async function () {
        const token = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);
        expect(await token.read.decimals()).to.equal(18);
    });

    it("mints initial supply to deployer", async function () {
        const [deployer] = await viem.getWalletClients();
        const token = await viem.deployContract("RewardToken", [INITIAL_SUPPLY]);

        const balance = await token.read.balanceOf([deployer.account.address]);
        expect(balance).to.equal(INITIAL_SUPPLY);
    });
});
