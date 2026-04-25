// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.10;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

// @title ITMO Token
// @notice Fixed supply ERC-20. Entire supply minted to deployer
// @author quicklybly
contract StakingToken is ERC20 {
    constructor(uint256 initialSupply) ERC20("ITMO Token", "ITMO") {
        _mint(msg.sender, initialSupply);
    }
}
