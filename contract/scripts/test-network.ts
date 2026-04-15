import hre from "hardhat";
import * as console from "node:console";

const { provider } = await hre.network.connect();

const blockNumber = await provider.request({method: "eth_blockNumber"})
console.log("Block: ", blockNumber)

const chainId = await provider.request({method: "eth_chainId"})
console.log("ChainId: ", chainId)

const accounts = await provider.request({method: "eth_accounts"})
console.log(accounts)

if (accounts && (accounts as string[]).length > 0) {
    const address = (accounts as string[])[0]
    const balance = await provider.request({
        method: "eth_getBalance",
        params: [address, "latest"]
    })
    const balanceEth = parseInt(balance as string, 16) / 1e18
    console.log(`Balance of ${address}: ${balanceEth} ETH`)
}

// pnpm hardhat run scripts/test-network.ts --network kurtosis
