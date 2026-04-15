import hre from "hardhat";
import * as console from "node:console";

const { provider } = await hre.network.connect();

const accounts = await provider.request({method: "eth_accounts"}) as string[]
const from = accounts[0]
const to = "0x0000000000000000000000000000000000000000"

console.log("From: ", from)
console.log("To: ", to)

const balanceBefore = await provider.request({
    method: "eth_getBalance",
    params: [from, "latest"]
})
console.log("Balance before: ", parseInt(balanceBefore as string, 16) / 1e18, "ETH")

const value = "0x" + (1n * 10n ** 18n).toString(16) // 1ETH => 1^18 wei

const txHash = await provider.request({
    method: "eth_sendTransaction",
    params: [
        {
          from: from,
          to: to,
          value: value,
        },
    ]
})

console.log("TxHash: ", txHash)
console.log("Waiting confirmation")

let receipt = null
while (receipt == null) {
    receipt = await provider.request({
        method: "eth_getTransactionReceipt",
        params: [txHash]
    })

    if (receipt == null) {
        // wait
        await new Promise((r) => setTimeout(r, 2000))
    }
}

console.log("Status: ", receipt.status === "0x1" ? "OK" : "FAIL")
console.log("Block: ", parseInt(receipt.blockNumber, 16))

const balanceAfter = await provider.request({
    method: "eth_getBalance",
    params: [from, "latest"]
})
console.log("Balance after: ", parseInt(balanceAfter as string, 16) / 1e18, "ETH")
